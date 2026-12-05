import crypto from 'node:crypto';
import { type EchoDb, buildDocAccessClause } from './db.ts';
import { sha256 } from './auth.ts';
import {
  enhancePremortemSummariesWithGemini,
  hasConfiguredGeminiKey,
  synthesizeAskEchoWithGemini,
} from './gemini.ts';
import type {
  AccessLevel,
  AssumptionEntry,
  AuthUser,
  EvidenceEntry,
  MemoryDebtItem,
  MemoryDebtReason,
  PremortemEvidence,
  PremortemReport,
  RejectedAlternative,
  SearchChunkResult,
} from './types.ts';

// Role- and user-scoped TTL cache (prevents any cross-role cache bleed)
const queryCache = new Map<string, { value: unknown; expiresAt: number }>();
const CACHE_TTL_MS = 60_000;

export function invalidateQueryCache(): void {
  queryCache.clear();
}

function getCached<T>(user: Pick<AuthUser, 'id' | 'role'>, scope: string, keyInput: string): T | null {
  const cacheKey = `${user.role}:${user.id}:${scope}:${sha256(keyInput)}`;
  const hit = queryCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;
  return null;
}

function setCached(user: Pick<AuthUser, 'id' | 'role'>, scope: string, keyInput: string, value: unknown): void {
  const cacheKey = `${user.role}:${user.id}:${scope}:${sha256(keyInput)}`;
  queryCache.set(cacheKey, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

const STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'for', 'to', 'in',
  'of', 'with', 'that', 'this', 'by', 'from', 'as', 'are', 'was', 'were', 'be',
  'it', 'we', 'our', 'can', 'if', 'not', 'but', 'have', 'has', 'had', 'what', 'why',
  'how', 'about', 'does', 'did', 'should', 'could', 'would', 'into', 'than',
]);

export function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9.\-_ ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/**
 * Role-isolated BM25 Retrieval:
 * Filters corpus by user access BEFORE computing IDF / average length / scores.
 * Guarantees zero derived leakage from Hidden Vault into Employee rankings or scores.
 */
export function retrieveRelevantChunks(
  db: EchoDb,
  user: Pick<AuthUser, 'id' | 'role'>,
  query: string,
  limit = 6
): { results: SearchChunkResult[]; includesVault: boolean } {
  const cached = getCached<{ results: SearchChunkResult[]; includesVault: boolean }>(
    user,
    'search',
    `${query}:${limit}`
  );
  if (cached) return cached;

  const access = buildDocAccessClause(user, 'd');
  const rows = db
    .prepare(`
      SELECT c.id AS chunk_id, c.content AS chunk_content, c.chunk_index,
             d.id AS document_id, d.title, d.project_name, d.doc_type, d.access_level, d.author_name, d.created_at
      FROM chunks c
      JOIN documents d ON c.document_id = d.id
      WHERE ${access.sql}
    `)
    .all(...access.params) as Array<Omit<SearchChunkResult, 'score'>>;

  const qTerms = tokenize(query);
  if (rows.length === 0 || qTerms.length === 0) {
    const empty = { results: [], includesVault: false };
    setCached(user, 'search', `${query}:${limit}`, empty);
    return empty;
  }

  const N = rows.length;
  const tokenizedDocs = rows.map((r) => tokenize(`${r.title} ${r.project_name || ''} ${r.chunk_content}`));
  const avgdl = tokenizedDocs.reduce((acc, t) => acc + t.length, 0) / N;

  // Document frequency computed strictly within the caller's permitted corpus
  const df = new Map<string, number>();
  for (const term of new Set(qTerms)) {
    let count = 0;
    for (const tokens of tokenizedDocs) {
      if (tokens.includes(term)) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored: SearchChunkResult[] = [];

  for (let i = 0; i < rows.length; i++) {
    const tokens = tokenizedDocs[i];
    const dl = tokens.length || 1;
    const tfMap = new Map<string, number>();
    for (const t of tokens) tfMap.set(t, (tfMap.get(t) || 0) + 1);

    let score = 0;
    for (const q of qTerms) {
      const tf = tfMap.get(q) || 0;
      if (tf === 0) continue;
      const nq = df.get(q) || 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgdl))));
    }
    if (score > 0) {
      scored.push({ ...rows[i], score });
    }
  }

  scored.sort((a, bScore) => bScore.score - a.score);
  const top = scored.slice(0, limit);
  const includesVault = user.role === 'BOSS' && top.some((r) => r.access_level === 'VAULT');
  const out = { results: top, includesVault };
  setCached(user, 'search', `${query}:${limit}`, out);
  return out;
}

export async function askEcho(
  db: EchoDb,
  user: Pick<AuthUser, 'id' | 'role'>,
  question: string,
  opts: { useAi?: boolean } = { useAi: true }
): Promise<{
  answer: string;
  citations: Array<{
    document_id: string;
    title: string;
    project_name: string | null;
    access_level: AccessLevel;
    quoted_passage: string;
  }>;
  includes_vault_content: boolean;
  ai_interpretation: boolean;
}> {
  const { results, includesVault } = retrieveRelevantChunks(db, user, question, 5);
  if (results.length === 0) {
    return {
      answer: 'No matching evidence was found in the organizational memory you are permitted to access.',
      citations: [],
      includes_vault_content: false,
      ai_interpretation: true,
    };
  }

  const uniqueDocs = new Map<
    string,
    {
      document_id: string;
      title: string;
      project_name: string | null;
      access_level: AccessLevel;
      quoted_passage: string;
    }
  >();

  for (const r of results) {
    if (!uniqueDocs.has(r.document_id)) {
      uniqueDocs.set(r.document_id, {
        document_id: r.document_id,
        title: r.title,
        project_name: r.project_name,
        access_level: user.role === 'BOSS' ? r.access_level : 'PUBLIC',
        quoted_passage: r.chunk_content.slice(0, 320) + (r.chunk_content.length > 320 ? '...' : ''),
      });
    }
  }

  const citations = Array.from(uniqueDocs.values());
  let answer = '';

  if (opts.useAi !== false && hasConfiguredGeminiKey()) {
    // Only permitted citations are ever sent to Gemini
    answer = await synthesizeAskEchoWithGemini({ question, citations });
  }

  if (!answer) {
    const synthesis = citations
      .map((c, idx) => `[${idx + 1}] ${c.title}: "${c.quoted_passage}"`)
      .join('\n\n');
    answer = `Based on ${citations.length} permitted source(s), here is what NeXus found:\n\n${synthesis}`;
  }

  return {
    answer,
    citations,
    includes_vault_content: user.role === 'BOSS' ? includesVault : false,
    ai_interpretation: true,
  };
}

/**
 * Decision Resurrection Detector:
 * Runs when a new document is uploaded. Checks ONLY shadows the uploader can access.
 * Inherits highest restriction level (VAULT if either newDoc or shadow is VAULT).
 */
export function detectResurrectionsForDocument(
  db: EchoDb,
  user: Pick<AuthUser, 'id' | 'role'>,
  newDoc: { id: string; title: string; content: string; access_level: AccessLevel }
): Array<{
  id: string;
  shadow_id: string;
  trigger_document_id: string;
  original_decision: string;
  rejected_option: string;
  rejection_reason: string;
  changed_assumptions: string[];
  evidence_quote: string;
  affected_project: string;
  recommendation: string;
  status: string;
  access_level: AccessLevel;
}> {
  const access = buildDocAccessClause(user, 'd');
  const shadows = db
    .prepare(`
      SELECT ds.*, d.access_level AS doc_access_level
      FROM decision_shadows ds
      JOIN documents d ON ds.document_id = d.id
      WHERE ds.document_id != ? AND ${access.sql}
    `)
    .all(newDoc.id, ...access.params) as Array<{
    id: string;
    project_name: string;
    selected_option: string;
    rejected_alternatives_json: string;
    original_assumptions_json: string;
    access_level: AccessLevel;
  }>;

  const newTokens = new Set(tokenize(newDoc.content));
  const hasResolutionCue =
    /(limit(?:ation)?s?\s+(?:removed|lifted|raised|resolved)|now\s+supports?|available\s+in|v\d+\.\d+|exceeds|eliminated|fixed|patched|multi-region|50\s*mb|100\s*mb|permanently\s+removed|standard\s+across)/i.test(
      newDoc.content
    );

  const createdAlerts = [];

  for (const s of shadows) {
    const rejected = JSON.parse(s.rejected_alternatives_json || '[]') as RejectedAlternative[];
    const assumptions = JSON.parse(s.original_assumptions_json || '[]') as AssumptionEntry[];

    for (const rej of rejected) {
      const condTokens = tokenize(`${rej.option} ${rej.rejection_reason} ${rej.reconsideration_conditions}`);
      const overlap = [...new Set(condTokens.filter((t) => newTokens.has(t)))];

      if (overlap.length >= 2 && hasResolutionCue) {
        const changedAssumptions = assumptions
          .filter((a) => tokenize(a.statement).some((t) => newTokens.has(t)))
          .map((a) => a.statement);

        if (changedAssumptions.length === 0) {
          changedAssumptions.push(rej.reconsideration_conditions);
        }

        const sentences = newDoc.content.split(/(?<=[.!?])\s+|\n+/);
        const bestSentence =
          sentences.find(
            (sent) =>
              condTokens.some((t) => sent.toLowerCase().includes(t)) &&
              /(removed|lifted|raised|supports|available|resolved|mb|region|fixed|eliminated)/i.test(sent)
          ) ||
          sentences[0] ||
          newDoc.content.slice(0, 220);

        const alertLevel: AccessLevel =
          newDoc.access_level === 'VAULT' || s.access_level === 'VAULT' ? 'VAULT' : 'PUBLIC';

        const alertId = crypto.randomUUID();
        const alert = {
          id: alertId,
          shadow_id: s.id,
          trigger_document_id: newDoc.id,
          original_decision: `${s.project_name}: ${s.selected_option}`,
          rejected_option: rej.option,
          rejection_reason: rej.rejection_reason,
          changed_assumptions: changedAssumptions,
          evidence_quote: bestSentence.trim().slice(0, 280),
          affected_project: s.project_name,
          recommendation: `Re-evaluate "${rej.option}" for ${s.project_name}; prior constraints (${overlap.slice(0, 4).join(', ')}) appear resolved in "${newDoc.title}".`,
          status: 'open',
          access_level: alertLevel,
        };

        db.prepare(`
          INSERT INTO resurrection_alerts (
            id, shadow_id, trigger_document_id, original_decision, rejected_option,
            rejection_reason, changed_assumptions_json, evidence_quote,
            affected_project, recommendation, status, access_level, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
        `).run(
          alert.id,
          alert.shadow_id,
          alert.trigger_document_id,
          alert.original_decision,
          alert.rejected_option,
          alert.rejection_reason,
          JSON.stringify(alert.changed_assumptions),
          alert.evidence_quote,
          alert.affected_project,
          alert.recommendation,
          alert.access_level,
          Date.now()
        );

        db.prepare(`
          INSERT INTO relationships (id, source_type, source_id, target_type, target_id, rel_type, reason, access_level, created_at)
          VALUES (?, 'document', ?, 'shadow', ?, 'reconsider_if', ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          newDoc.id,
          s.id,
          `Resurrection triggered for ${rej.option} based on ${newDoc.title}`,
          alertLevel,
          Date.now()
        );

        db.prepare(`
          INSERT INTO notifications (id, title, body, link_type, link_id, access_level, document_id, created_at)
          VALUES (?, ?, ?, 'resurrection', ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          `Decision Resurrection: ${rej.option}`,
          `A previously rejected option in ${s.project_name} may now be viable based on ${newDoc.title}.`,
          alert.id,
          alertLevel,
          newDoc.id,
          Date.now()
        );

        createdAlerts.push(alert);
      }
    }
  }

  return createdAlerts;
}

/**
 * Organizational Premortem (5 Review Lenses + Similarity Band with Reasons)
 */
export async function generatePremortem(
  db: EchoDb,
  user: Pick<AuthUser, 'id' | 'role'>,
  params: { title: string; proposalText: string; proposedTeams?: string[] },
  opts: { useAi?: boolean } = { useAi: true }
): Promise<PremortemReport> {
  const { title, proposalText, proposedTeams = [] } = params;
  const { results, includesVault } = retrieveRelevantChunks(db, user, `${title} ${proposalText}`, 8);

  const access = buildDocAccessClause(user, 'd');
  const shadows = db
    .prepare(`
      SELECT ds.* FROM decision_shadows ds
      JOIN documents d ON ds.document_id = d.id
      WHERE ${access.sql}
    `)
    .all(...access.params) as Array<{
    id: string;
    document_id: string;
    project_name: string;
    title: string;
    selected_option: string;
    constraints_text: string;
    expected_outcome: string;
    actual_outcome: string | null;
    outcome_variance: string | null;
    original_assumptions_json: string;
    affected_teams_json: string;
  }>;

  const accA = buildDocAccessClause(user, 'da');
  const accB = buildDocAccessClause(user, 'db_doc');
  const contradictions = db
    .prepare(`
      SELECT c.*, da.title AS title_a, db_doc.title AS title_b
      FROM contradictions c
      JOIN documents da ON c.doc_a_id = da.id
      JOIN documents db_doc ON c.doc_b_id = db_doc.id
      WHERE c.status = 'open' AND (${accA.sql}) AND (${accB.sql})
    `)
    .all(...accA.params, ...accB.params) as Array<{
    id: string;
    doc_a_id: string;
    title_a: string;
    title_b: string;
    topic: string;
    claim_a: string;
    claim_b: string;
  }>;

  const propTokens = new Set(tokenize(`${title} ${proposalText}`));

  const matchingShadows = shadows
    .map((s) => {
      const sTokens = tokenize(`${s.project_name} ${s.selected_option} ${s.constraints_text}`);
      const overlap = [...new Set(sTokens.filter((t) => propTokens.has(t)))];
      return { shadow: s, overlapCount: overlap.length, overlapTerms: overlap };
    })
    .sort((a, b) => b.overlapCount - a.overlapCount);

  const topMatch = matchingShadows[0];
  let similarityBand = 'Low: limited historical precedent in permitted records';
  if (topMatch && topMatch.overlapCount >= 4) {
    similarityBand = `High: shared architecture and constraint pattern (${topMatch.overlapTerms.slice(0, 4).join(', ')}) with ${topMatch.shadow.project_name}`;
  } else if (topMatch && topMatch.overlapCount >= 2) {
    similarityBand = `Medium: partial structural overlap (${topMatch.overlapTerms.slice(0, 3).join(', ')}) with ${topMatch.shadow.project_name}`;
  }

  // 1. Historian
  const historianCitations: PremortemEvidence[] = results.slice(0, 3).map((r) => ({
    document_id: r.document_id,
    title: r.title,
    quote: r.chunk_content.slice(0, 220),
  }));

  // 2. Skeptic
  const failedShadows = shadows.filter(
    (s) =>
      s.outcome_variance &&
      /fail|exceed|delay|drop|miss|incident|outage|cost/i.test(`${s.outcome_variance} ${s.actual_outcome || ''}`)
  );
  const skepticPoints: PremortemEvidence[] = [
    ...failedShadows.slice(0, 2).map((s) => ({
      document_id: s.document_id,
      title: s.title,
      quote: `${s.project_name}: Expected "${s.expected_outcome}" vs Actual "${s.actual_outcome}"`,
    })),
    ...contradictions.slice(0, 2).map((c) => ({
      document_id: c.doc_a_id,
      title: `${c.title_a} vs ${c.title_b}`,
      quote: `Unresolved contradiction (${c.topic}): "${c.claim_a}" vs "${c.claim_b}"`,
    })),
  ];

  // 3. Advocate
  const advocatePoints: PremortemEvidence[] = results
    .filter((r) => /improv|resolv|support|remov|launch|success|gain|faster|50mb|100mb/i.test(r.chunk_content))
    .slice(0, 3)
    .map((r) => ({
      document_id: r.document_id,
      title: r.title,
      quote: r.chunk_content.slice(0, 220),
    }));

  // 4. Assumption Auditor
  const unsupportedAssumptions: PremortemEvidence[] = [];
  for (const m of matchingShadows.slice(0, 3)) {
    const assump = JSON.parse(m.shadow.original_assumptions_json || '[]') as AssumptionEntry[];
    for (const a of assump) {
      unsupportedAssumptions.push({
        document_id: m.shadow.document_id,
        title: m.shadow.title,
        quote: `Historical assumption (${a.current_status}, review due ${a.review_date}): "${a.statement}"`,
      });
    }
  }
  if (/always|never|100%|guarantee|zero risk|assumed/i.test(proposalText)) {
    unsupportedAssumptions.unshift({
      document_id: null,
      title: 'Current Proposal Text',
      quote: 'Proposal contains absolute language ("always/never/guarantee") without cited fallback metrics.',
    });
  }

  // 5. Missing Voice
  const normalizedProposed = new Set(proposedTeams.map((t) => t.toLowerCase().trim()));
  const historicalTeams = new Set<string>();
  for (const m of matchingShadows.slice(0, 4)) {
    for (const team of JSON.parse(m.shadow.affected_teams_json || '[]') as string[]) {
      historicalTeams.add(team);
    }
  }
  const missingTeams = [...historicalTeams].filter((t) => !normalizedProposed.has(t.toLowerCase()));
  const missingVoiceEvidence: PremortemEvidence[] = missingTeams.map((team) => ({
    document_id: topMatch?.shadow?.document_id || null,
    title: topMatch?.shadow?.title || 'Historical Team Records',
    quote: `Team "${team}" was affected in comparable initiatives but is absent from proposed reviewers.`,
  }));

  let summaries = {
    historian: historianCitations.length
      ? `Found ${historianCitations.length} comparable historical source(s) in permitted memory.`
      : 'No close historical precedents found in permitted records.',
    skeptic: skepticPoints.length
      ? `Identified ${skepticPoints.length} past outcome variance(s) or active policy contradiction(s).`
      : 'No direct contradictions or failure variances found in permitted records.',
    advocate: advocatePoints.length
      ? `Found ${advocatePoints.length} supporting signal(s) and updated platform capabilities.`
      : 'Limited affirmative evidence in current records; gather pilot metrics before rollout.',
    assumption_auditor: `${unsupportedAssumptions.length} assumption(s) require explicit validation before approval.`,
    missing_voice: missingTeams.length
      ? `Missing stakeholders from similar historical decisions: ${missingTeams.join(', ')}.`
      : 'All historically affected teams appear represented in the review.',
  };

  if (opts.useAi !== false && hasConfiguredGeminiKey() && (historianCitations.length > 0 || skepticPoints.length > 0)) {
    const evidenceSummary = [
      ...historianCitations.map((e) => `[Historian] ${e.title}: ${e.quote}`),
      ...skepticPoints.map((e) => `[Skeptic] ${e.title}: ${e.quote}`),
      ...advocatePoints.map((e) => `[Advocate] ${e.title}: ${e.quote}`),
      ...unsupportedAssumptions.slice(0, 4).map((e) => `[Assumption] ${e.title}: ${e.quote}`),
      ...missingVoiceEvidence.map((e) => `[Missing Voice] ${e.quote}`),
    ].join('\n');

    const aiSummaries = await enhancePremortemSummariesWithGemini({
      title,
      proposalText,
      similarityBand,
      evidenceSummary,
    });
    if (aiSummaries) {
      summaries = aiSummaries;
    }
  }

  return {
    proposal_title: title,
    similarity_band: similarityBand,
    ai_interpretation: true,
    includes_vault_content: user.role === 'BOSS' ? includesVault : false,
    lenses: {
      historian: { summary: summaries.historian, evidence: historianCitations },
      skeptic: { summary: summaries.skeptic, evidence: skepticPoints },
      advocate: { summary: summaries.advocate, evidence: advocatePoints },
      assumption_auditor: { summary: summaries.assumption_auditor, evidence: unsupportedAssumptions.slice(0, 4) },
      missing_voice: { summary: summaries.missing_voice, evidence: missingVoiceEvidence },
    },
  };
}

/**
 * Memory Debt Calculator (Strict per-user pre-filtering, transparent itemized clickable reasons)
 */
export function computeMemoryDebt(db: EchoDb, user: Pick<AuthUser, 'id' | 'role'>): MemoryDebtItem[] {
  const access = buildDocAccessClause(user, 'd');
  const shadows = db
    .prepare(`
      SELECT ds.*, d.title AS doc_title, d.author_name, d.access_level AS doc_access
      FROM decision_shadows ds
      JOIN documents d ON ds.document_id = d.id
      WHERE ${access.sql}
      ORDER BY ds.created_at DESC
    `)
    .all(...access.params) as Array<{
    id: string;
    document_id: string;
    project_name: string;
    title: string;
    author_name: string;
    constraints_text: string;
    expected_outcome: string;
    actual_outcome: string | null;
    rejected_alternatives_json: string;
    original_assumptions_json: string;
    supporting_evidence_json: string;
    opposing_evidence_json: string;
    affected_teams_json: string;
  }>;

  const accA = buildDocAccessClause(user, 'da');
  const accB = buildDocAccessClause(user, 'db_doc');
  const openContradictions = db
    .prepare(`
      SELECT c.* FROM contradictions c
      JOIN documents da ON c.doc_a_id = da.id
      JOIN documents db_doc ON c.doc_b_id = db_doc.id
      WHERE c.status = 'open' AND (${accA.sql}) AND (${accB.sql})
    `)
    .all(...accA.params, ...accB.params) as Array<{
    id: string;
    doc_a_id: string;
    doc_b_id: string;
    topic: string;
    claim_a: string;
    claim_b: string;
  }>;

  const accT = buildDocAccessClause(user, 'dt');
  const accS = buildDocAccessClause(user, 'ds_doc');
  const openResurrections = db
    .prepare(`
      SELECT ra.* FROM resurrection_alerts ra
      JOIN documents dt ON ra.trigger_document_id = dt.id
      JOIN decision_shadows ds ON ra.shadow_id = ds.id
      JOIN documents ds_doc ON ds.document_id = ds_doc.id
      WHERE ra.status = 'open' AND (${accT.sql}) AND (${accS.sql})
    `)
    .all(...accT.params, ...accS.params) as Array<{
    id: string;
    shadow_id: string;
    rejected_option: string;
    recommendation: string;
  }>;

  const supersedesRels = db
    .prepare(`
      SELECT r.* FROM relationships r
      WHERE r.rel_type = 'supersedes'
        ${user.role === 'BOSS' ? '' : "AND r.access_level = 'PUBLIC'"}
    `)
    .all() as Array<{ source_id: string; target_id: string; reason: string }>;

  const today = new Date().toISOString().slice(0, 10);

  return shadows.map((s) => {
    const reasons: MemoryDebtReason[] = [];
    const rejected = JSON.parse(s.rejected_alternatives_json || '[]') as RejectedAlternative[];
    const assumptions = JSON.parse(s.original_assumptions_json || '[]') as AssumptionEntry[];
    const supporting = JSON.parse(s.supporting_evidence_json || '[]') as EvidenceEntry[];
    const opposing = JSON.parse(s.opposing_evidence_json || '[]') as EvidenceEntry[];
    const teams = JSON.parse(s.affected_teams_json || '[]') as string[];

    if (rejected.length === 0 || !s.constraints_text) {
      reasons.push({
        code: 'NO_RATIONALE',
        label: 'Incomplete decision rationale',
        weight: 15,
        detail: 'Missing rejected alternatives or documented constraints.',
        link_type: 'shadow',
        link_id: s.id,
      });
    }

    const allEvidence = [...supporting, ...opposing];
    if (allEvidence.length === 0 || allEvidence.some((e) => !e.quoted_passage || !e.source_document_id)) {
      reasons.push({
        code: 'UNSUPPORTED_CLAIMS',
        label: 'Claims without cited sources',
        weight: 15,
        detail: 'Decision lacks fully quoted, source-linked evidence passages.',
        link_type: 'shadow',
        link_id: s.id,
      });
    }

    const relContradictions = openContradictions.filter(
      (c) => c.doc_a_id === s.document_id || c.doc_b_id === s.document_id
    );
    for (const c of relContradictions) {
      reasons.push({
        code: 'CONTRADICTION',
        label: `Unresolved contradiction: ${c.topic}`,
        weight: 20,
        detail: `${c.claim_a} vs ${c.claim_b}`,
        link_type: 'contradiction',
        link_id: c.id,
      });
    }

    for (const a of assumptions) {
      if (a.review_date && a.review_date < today && a.current_status !== 'validated') {
        reasons.push({
          code: 'ASSUMPTION_PAST_REVIEW',
          label: 'Assumption past review date',
          weight: 15,
          detail: `"${a.statement}" (review due ${a.review_date})`,
          link_type: 'shadow',
          link_id: s.id,
        });
      }
    }

    if (teams.length <= 1) {
      reasons.push({
        code: 'SINGLE_PERSON_KNOWLEDGE',
        label: 'Knowledge held by one person or team only',
        weight: 10,
        detail: `Only ${teams[0] || s.author_name} recorded as custodian.`,
        link_type: 'document',
        link_id: s.document_id,
      });
    }

    const changedSource = supersedesRels.find(
      (r) => r.target_id === s.document_id || r.source_id === s.document_id || r.target_id === s.id
    );
    if (changedSource) {
      reasons.push({
        code: 'CHANGED_SOURCE',
        label: 'Underlying source changed or superseded',
        weight: 15,
        detail: changedSource.reason,
        link_type: 'document',
        link_id: s.document_id,
      });
    }

    if (s.expected_outcome && !s.actual_outcome) {
      reasons.push({
        code: 'OUTCOME_NEVER_COMPARED',
        label: 'Expected vs actual outcome never compared',
        weight: 15,
        detail: `Expected "${s.expected_outcome}" has no recorded actual outcome.`,
        link_type: 'shadow',
        link_id: s.id,
      });
    }

    const viableRej = openResurrections.filter((r) => r.shadow_id === s.id);
    for (const vr of viableRej) {
      reasons.push({
        code: 'VIABLE_REJECTED_OPTION',
        label: `Rejected alternative now potentially viable: ${vr.rejected_option}`,
        weight: 20,
        detail: vr.recommendation,
        link_type: 'resurrection',
        link_id: vr.id,
      });
    }

    const totalScore = reasons.reduce((acc, r) => acc + r.weight, 0);
    const rating: 'Low' | 'Medium' | 'High' = totalScore >= 55 ? 'High' : totalScore >= 25 ? 'Medium' : 'Low';

    return {
      shadow_id: s.id,
      document_id: s.document_id,
      project_name: s.project_name,
      title: s.title,
      rating,
      total_score: totalScore,
      reasons,
    };
  });
}

/**
 * Knowledge Graph: Returns ONLY nodes the caller can access and edges where BOTH endpoints are accessible.
 */
export function buildKnowledgeGraph(db: EchoDb, user: Pick<AuthUser, 'id' | 'role'>) {
  const access = buildDocAccessClause(user, 'd');
  const docs = db
    .prepare(`
      SELECT d.id, d.title, d.project_name, d.doc_type, d.access_level
      FROM documents d
      WHERE ${access.sql}
    `)
    .all(...access.params) as Array<{
    id: string;
    title: string;
    project_name: string | null;
    doc_type: string;
    access_level: AccessLevel;
  }>;

  const shadows = db
    .prepare(`
      SELECT ds.id, ds.title, ds.project_name, ds.document_id, ds.confirmation_status, d.access_level
      FROM decision_shadows ds
      JOIN documents d ON ds.document_id = d.id
      WHERE ${access.sql}
    `)
    .all(...access.params) as Array<{
    id: string;
    title: string;
    project_name: string;
    document_id: string;
    confirmation_status: string;
    access_level: AccessLevel;
  }>;

  const accessibleIds = new Set<string>([
    ...docs.map((d) => `document:${d.id}`),
    ...shadows.map((s) => `shadow:${s.id}`),
  ]);

  const rawEdges = db.prepare('SELECT * FROM relationships ORDER BY created_at DESC').all() as Array<{
    id: string;
    source_type: string;
    source_id: string;
    target_type: string;
    target_id: string;
    rel_type: string;
    reason: string;
    access_level: AccessLevel;
    created_at: number;
  }>;

  const edges = rawEdges
    .filter((e) => {
      const srcOk = accessibleIds.has(`${e.source_type}:${e.source_id}`);
      const tgtOk = accessibleIds.has(`${e.target_type}:${e.target_id}`);
      const levelOk = user.role === 'BOSS' || e.access_level === 'PUBLIC';
      return srcOk && tgtOk && levelOk;
    })
    .map((e) => ({
      ...e,
      access_level: user.role === 'BOSS' ? e.access_level : ('PUBLIC' as AccessLevel),
    }));

  const nodes = [
    ...docs.map((d) => ({
      key: `document:${d.id}`,
      id: d.id,
      kind: 'document' as const,
      label: d.title,
      project: d.project_name || 'General',
      doc_type: d.doc_type,
      access_level: user.role === 'BOSS' ? d.access_level : ('PUBLIC' as AccessLevel),
    })),
    ...shadows.map((s) => ({
      key: `shadow:${s.id}`,
      id: s.id,
      kind: 'shadow' as const,
      label: s.title,
      project: s.project_name,
      document_id: s.document_id,
      status: s.confirmation_status,
      access_level: user.role === 'BOSS' ? s.access_level : ('PUBLIC' as AccessLevel),
    })),
  ];

  return { nodes, edges };
}
