import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { pgDb } from './index.ts';
import {
  chunks,
  contradictions,
  decisionShadows,
  documentGrants,
  documents,
  notifications,
  relationships,
  resurrectionAlerts,
} from './schema.ts';
import { sha256 } from '../../server/auth.ts';
import {
  enhancePremortemSummariesWithGemini,
  hasConfiguredGeminiKey,
  synthesizeAskEchoWithGemini,
} from '../../server/gemini.ts';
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
} from '../../server/types.ts';

const queryCache = new Map<string, { value: unknown; expiresAt: number }>();
const CACHE_TTL_MS = 60_000;

export function invalidatePgQueryCache(): void {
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
 * Centralized Pre-Retrieval RBAC Filter (Drizzle / PostgreSQL):
 * Returns the exact set of document IDs the user is authorized to access.
 * Employees ONLY receive PUBLIC documents or explicitly granted (unrevoked) documents.
 */
export async function getAccessibleDocIds(user: Pick<AuthUser, 'id' | 'role'>): Promise<Set<string>> {
  try {
    if (user.role === 'BOSS') {
      const allDocs = await pgDb.select({ id: documents.id }).from(documents);
      return new Set(allDocs.map((d) => d.id));
    }

    const [publicDocs, grantedRows] = await Promise.all([
      pgDb.select({ id: documents.id }).from(documents).where(eq(documents.accessLevel, 'PUBLIC')),
      pgDb
        .select({ documentId: documentGrants.documentId })
        .from(documentGrants)
        .where(and(eq(documentGrants.userId, user.id), isNull(documentGrants.revokedAt))),
    ]);

    const ids = new Set<string>();
    for (const d of publicDocs) ids.add(d.id);
    for (const g of grantedRows) ids.add(g.documentId);
    return ids;
  } catch (error) {
    console.error('Failed to resolve accessible documents:', error);
    throw new Error('Unable to evaluate document permissions. Please try again later.', { cause: error });
  }
}

export async function retrieveRelevantChunksPg(
  user: Pick<AuthUser, 'id' | 'role'>,
  query: string,
  limit = 6
): Promise<{ results: SearchChunkResult[]; includesVault: boolean }> {
  const cached = getCached<{ results: SearchChunkResult[]; includesVault: boolean }>(
    user,
    'search',
    `${query}:${limit}`
  );
  if (cached) return cached;

  try {
    const allowedIds = Array.from(await getAccessibleDocIds(user));
    const qTerms = tokenize(query);
    if (allowedIds.length === 0 || qTerms.length === 0) {
      const empty = { results: [], includesVault: false };
      setCached(user, 'search', `${query}:${limit}`, empty);
      return empty;
    }

    const rows = await pgDb
      .select({
        chunk_id: chunks.id,
        chunk_content: chunks.content,
        chunk_index: chunks.chunkIndex,
        document_id: documents.id,
        title: documents.title,
        project_name: documents.projectName,
        doc_type: documents.docType,
        access_level: documents.accessLevel,
        author_name: documents.authorName,
        created_at: documents.createdAt,
      })
      .from(chunks)
      .innerJoin(documents, eq(chunks.documentId, documents.id))
      .where(inArray(documents.id, allowedIds));

    if (rows.length === 0) {
      const empty = { results: [], includesVault: false };
      setCached(user, 'search', `${query}:${limit}`, empty);
      return empty;
    }

    const N = rows.length;
    const tokenizedDocs = rows.map((r) => tokenize(`${r.title} ${r.project_name || ''} ${r.chunk_content}`));
    const avgdl = tokenizedDocs.reduce((acc, t) => acc + t.length, 0) / N;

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
        scored.push({
          ...rows[i],
          access_level: rows[i].access_level as AccessLevel,
          score,
        });
      }
    }

    scored.sort((a, bScore) => bScore.score - a.score);
    const top = scored.slice(0, limit);
    const includesVault = user.role === 'BOSS' && top.some((r) => r.access_level === 'VAULT');
    const out = { results: top, includesVault };
    setCached(user, 'search', `${query}:${limit}`, out);
    return out;
  } catch (error) {
    console.error('Search retrieval failed:', error);
    throw new Error('Unable to search organizational memory right now.', { cause: error });
  }
}

export async function askNexusPg(
  user: Pick<AuthUser, 'id' | 'role'>,
  question: string,
  opts: { useAi?: boolean } = { useAi: true }
) {
  const { results, includesVault } = await retrieveRelevantChunksPg(user, question, 5);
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

export async function detectResurrectionsForDocumentPg(
  user: Pick<AuthUser, 'id' | 'role'>,
  newDoc: { id: string; title: string; content: string; access_level: AccessLevel }
) {
  try {
    const allowedIds = Array.from(await getAccessibleDocIds(user)).filter((id) => id !== newDoc.id);
    if (allowedIds.length === 0) return [];

    const shadows = await pgDb
      .select()
      .from(decisionShadows)
      .where(and(ne(decisionShadows.documentId, newDoc.id), inArray(decisionShadows.documentId, allowedIds)));

    const newTokens = new Set(tokenize(newDoc.content));
    const hasResolutionCue =
      /(limit(?:ation)?s?\s+(?:removed|lifted|raised|resolved)|now\s+supports?|available\s+in|v\d+\.\d+|exceeds|eliminated|fixed|patched|multi-region|50\s*mb|100\s*mb|permanently\s+removed|standard\s+across)/i.test(
        newDoc.content
      );

    const createdAlerts = [];
    const now = Date.now();

    for (const s of shadows) {
      const rejected = JSON.parse(s.rejectedAlternativesJson || '[]') as RejectedAlternative[];
      const assumptions = JSON.parse(s.originalAssumptionsJson || '[]') as AssumptionEntry[];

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
            newDoc.access_level === 'VAULT' || s.accessLevel === 'VAULT' ? 'VAULT' : 'PUBLIC';

          const alertId = crypto.randomUUID();
          const alert = {
            id: alertId,
            shadow_id: s.id,
            trigger_document_id: newDoc.id,
            original_decision: `${s.projectName}: ${s.selectedOption}`,
            rejected_option: rej.option,
            rejection_reason: rej.rejection_reason,
            changed_assumptions: changedAssumptions,
            evidence_quote: bestSentence.trim().slice(0, 280),
            affected_project: s.projectName,
            recommendation: `Re-evaluate "${rej.option}" for ${s.projectName}; prior constraints (${overlap.slice(0, 4).join(', ')}) appear resolved in "${newDoc.title}".`,
            status: 'open',
            access_level: alertLevel,
          };

          await pgDb.insert(resurrectionAlerts).values({
            id: alert.id,
            shadowId: alert.shadow_id,
            triggerDocumentId: alert.trigger_document_id,
            originalDecision: alert.original_decision,
            rejectedOption: alert.rejected_option,
            rejectionReason: alert.rejection_reason,
            changedAssumptionsJson: JSON.stringify(alert.changed_assumptions),
            evidenceQuote: alert.evidence_quote,
            affectedProject: alert.affected_project,
            recommendation: alert.recommendation,
            status: 'open',
            accessLevel: alert.access_level,
            createdAt: now,
          });

          await pgDb.insert(relationships).values({
            id: crypto.randomUUID(),
            sourceType: 'document',
            sourceId: newDoc.id,
            targetType: 'shadow',
            targetId: s.id,
            relType: 'reconsider_if',
            reason: `Resurrection triggered for ${rej.option} based on ${newDoc.title}`,
            accessLevel: alertLevel,
            createdAt: now,
          });

          await pgDb.insert(notifications).values({
            id: crypto.randomUUID(),
            title: `Decision Resurrection: ${rej.option}`,
            body: `A previously rejected option in ${s.projectName} may now be viable based on ${newDoc.title}.`,
            linkType: 'resurrection',
            linkId: alert.id,
            accessLevel: alertLevel,
            documentId: newDoc.id,
            isRead: 0,
            createdAt: now,
          });

          createdAlerts.push(alert);
        }
      }
    }

    return createdAlerts;
  } catch (error) {
    console.error('Resurrection detection failed:', error);
    throw new Error('Unable to evaluate Decision Resurrections right now.', { cause: error });
  }
}

export async function generatePremortemPg(
  user: Pick<AuthUser, 'id' | 'role'>,
  params: { title: string; proposalText: string; proposedTeams?: string[] },
  opts: { useAi?: boolean } = { useAi: true }
): Promise<PremortemReport> {
  const { title, proposalText, proposedTeams = [] } = params;
  const { results, includesVault } = await retrieveRelevantChunksPg(user, `${title} ${proposalText}`, 8);

  try {
    const allowedSet = await getAccessibleDocIds(user);
    const allowedIds = Array.from(allowedSet);

    const shadows =
      allowedIds.length > 0
        ? await pgDb.select().from(decisionShadows).where(inArray(decisionShadows.documentId, allowedIds))
        : [];

    const allOpenContradictions = await pgDb
      .select()
      .from(contradictions)
      .where(eq(contradictions.status, 'open'));

    const docTitles = new Map<string, string>();
    if (allowedIds.length > 0) {
      const docRows = await pgDb
        .select({ id: documents.id, title: documents.title })
        .from(documents)
        .where(inArray(documents.id, allowedIds));
      for (const d of docRows) docTitles.set(d.id, d.title);
    }

    const visibleContradictions = allOpenContradictions
      .filter((c) => allowedSet.has(c.docAId) && allowedSet.has(c.docBId))
      .map((c) => ({
        ...c,
        title_a: docTitles.get(c.docAId) || 'Source A',
        title_b: docTitles.get(c.docBId) || 'Source B',
      }));

    const propTokens = new Set(tokenize(`${title} ${proposalText}`));

    const matchingShadows = shadows
      .map((s) => {
        const sTokens = tokenize(`${s.projectName} ${s.selectedOption} ${s.constraintsText}`);
        const overlap = [...new Set(sTokens.filter((t) => propTokens.has(t)))];
        return { shadow: s, overlapCount: overlap.length, overlapTerms: overlap };
      })
      .sort((a, b) => b.overlapCount - a.overlapCount);

    const topMatch = matchingShadows[0];
    let similarityBand = 'Low: limited historical precedent in permitted records';
    if (topMatch && topMatch.overlapCount >= 4) {
      similarityBand = `High: shared architecture and constraint pattern (${topMatch.overlapTerms.slice(0, 4).join(', ')}) with ${topMatch.shadow.projectName}`;
    } else if (topMatch && topMatch.overlapCount >= 2) {
      similarityBand = `Medium: partial structural overlap (${topMatch.overlapTerms.slice(0, 3).join(', ')}) with ${topMatch.shadow.projectName}`;
    }

    const historianCitations: PremortemEvidence[] = results.slice(0, 3).map((r) => ({
      document_id: r.document_id,
      title: r.title,
      quote: r.chunk_content.slice(0, 220),
    }));

    const failedShadows = shadows.filter(
      (s) =>
        s.outcomeVariance &&
        /fail|exceed|delay|drop|miss|incident|outage|cost/i.test(`${s.outcomeVariance} ${s.actualOutcome || ''}`)
    );

    const skepticPoints: PremortemEvidence[] = [
      ...failedShadows.slice(0, 2).map((s) => ({
        document_id: s.documentId,
        title: s.title,
        quote: `${s.projectName}: Expected "${s.expectedOutcome}" vs Actual "${s.actualOutcome}"`,
      })),
      ...visibleContradictions.slice(0, 2).map((c) => ({
        document_id: c.docAId,
        title: `${c.title_a} vs ${c.title_b}`,
        quote: `Unresolved contradiction (${c.topic}): "${c.claimA}" vs "${c.claimB}"`,
      })),
    ];

    const advocatePoints: PremortemEvidence[] = results
      .filter((r) => /improv|resolv|support|remov|launch|success|gain|faster|50mb|100mb/i.test(r.chunk_content))
      .slice(0, 3)
      .map((r) => ({
        document_id: r.document_id,
        title: r.title,
        quote: r.chunk_content.slice(0, 220),
      }));

    const unsupportedAssumptions: PremortemEvidence[] = [];
    for (const m of matchingShadows.slice(0, 3)) {
      const assump = JSON.parse(m.shadow.originalAssumptionsJson || '[]') as AssumptionEntry[];
      for (const a of assump) {
        unsupportedAssumptions.push({
          document_id: m.shadow.documentId,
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

    const normalizedProposed = new Set(proposedTeams.map((t) => t.toLowerCase().trim()));
    const historicalTeams = new Set<string>();
    for (const m of matchingShadows.slice(0, 4)) {
      for (const team of JSON.parse(m.shadow.affectedTeamsJson || '[]') as string[]) {
        historicalTeams.add(team);
      }
    }
    const missingTeams = [...historicalTeams].filter((t) => !normalizedProposed.has(t.toLowerCase()));
    const missingVoiceEvidence: PremortemEvidence[] = missingTeams.map((team) => ({
      document_id: topMatch?.shadow?.documentId || null,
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
  } catch (error) {
    console.error('Premortem generation failed:', error);
    throw new Error('Unable to generate premortem analysis right now.', { cause: error });
  }
}

export async function computeMemoryDebtPg(user: Pick<AuthUser, 'id' | 'role'>): Promise<MemoryDebtItem[]> {
  try {
    const allowedSet = await getAccessibleDocIds(user);
    const allowedIds = Array.from(allowedSet);
    if (allowedIds.length === 0) return [];

    const [shadows, openContradictionsRaw, openResurrectionsRaw, supersedesRelsRaw] = await Promise.all([
      pgDb
        .select({
          id: decisionShadows.id,
          documentId: decisionShadows.documentId,
          projectName: decisionShadows.projectName,
          title: decisionShadows.title,
          authorName: documents.authorName,
          constraintsText: decisionShadows.constraintsText,
          expectedOutcome: decisionShadows.expectedOutcome,
          actualOutcome: decisionShadows.actualOutcome,
          rejectedAlternativesJson: decisionShadows.rejectedAlternativesJson,
          originalAssumptionsJson: decisionShadows.originalAssumptionsJson,
          supportingEvidenceJson: decisionShadows.supportingEvidenceJson,
          opposingEvidenceJson: decisionShadows.opposingEvidenceJson,
          affectedTeamsJson: decisionShadows.affectedTeamsJson,
        })
        .from(decisionShadows)
        .innerJoin(documents, eq(decisionShadows.documentId, documents.id))
        .where(inArray(decisionShadows.documentId, allowedIds))
        .orderBy(desc(decisionShadows.createdAt)),
      pgDb.select().from(contradictions).where(eq(contradictions.status, 'open')),
      pgDb
        .select({
          id: resurrectionAlerts.id,
          shadowId: resurrectionAlerts.shadowId,
          triggerDocumentId: resurrectionAlerts.triggerDocumentId,
          shadowDocumentId: decisionShadows.documentId,
          rejectedOption: resurrectionAlerts.rejectedOption,
          recommendation: resurrectionAlerts.recommendation,
        })
        .from(resurrectionAlerts)
        .innerJoin(decisionShadows, eq(resurrectionAlerts.shadowId, decisionShadows.id))
        .where(eq(resurrectionAlerts.status, 'open')),
      pgDb.select().from(relationships).where(eq(relationships.relType, 'supersedes')),
    ]);

    const openContradictions = openContradictionsRaw.filter(
      (c) => allowedSet.has(c.docAId) && allowedSet.has(c.docBId)
    );
    const openResurrections = openResurrectionsRaw.filter(
      (r) => allowedSet.has(r.triggerDocumentId) && allowedSet.has(r.shadowDocumentId)
    );
    const supersedesRels =
      user.role === 'BOSS'
        ? supersedesRelsRaw
        : supersedesRelsRaw.filter((r) => r.accessLevel === 'PUBLIC');

    const today = new Date().toISOString().slice(0, 10);

    return shadows.map((s) => {
      const reasons: MemoryDebtReason[] = [];
      const rejected = JSON.parse(s.rejectedAlternativesJson || '[]') as RejectedAlternative[];
      const assumptions = JSON.parse(s.originalAssumptionsJson || '[]') as AssumptionEntry[];
      const supporting = JSON.parse(s.supportingEvidenceJson || '[]') as EvidenceEntry[];
      const opposing = JSON.parse(s.opposingEvidenceJson || '[]') as EvidenceEntry[];
      const teams = JSON.parse(s.affectedTeamsJson || '[]') as string[];

      if (rejected.length === 0 || !s.constraintsText) {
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
        (c) => c.docAId === s.documentId || c.docBId === s.documentId
      );
      for (const c of relContradictions) {
        reasons.push({
          code: 'CONTRADICTION',
          label: `Unresolved contradiction: ${c.topic}`,
          weight: 20,
          detail: `${c.claimA} vs ${c.claimB}`,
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
          detail: `Only ${teams[0] || s.authorName} recorded as custodian.`,
          link_type: 'document',
          link_id: s.documentId,
        });
      }

      const changedSource = supersedesRels.find(
        (r) => r.targetId === s.documentId || r.sourceId === s.documentId || r.targetId === s.id
      );
      if (changedSource) {
        reasons.push({
          code: 'CHANGED_SOURCE',
          label: 'Underlying source changed or superseded',
          weight: 15,
          detail: changedSource.reason,
          link_type: 'document',
          link_id: s.documentId,
        });
      }

      if (s.expectedOutcome && !s.actualOutcome) {
        reasons.push({
          code: 'OUTCOME_NEVER_COMPARED',
          label: 'Expected vs actual outcome never compared',
          weight: 15,
          detail: `Expected "${s.expectedOutcome}" has no recorded actual outcome.`,
          link_type: 'shadow',
          link_id: s.id,
        });
      }

      const viableRej = openResurrections.filter((r) => r.shadowId === s.id);
      for (const vr of viableRej) {
        reasons.push({
          code: 'VIABLE_REJECTED_OPTION',
          label: `Rejected alternative now potentially viable: ${vr.rejectedOption}`,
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
        document_id: s.documentId,
        project_name: s.projectName,
        title: s.title,
        rating,
        total_score: totalScore,
        reasons,
      };
    });
  } catch (error) {
    console.error('Failed to compute Memory Debt:', error);
    throw new Error('Unable to compute Memory Debt right now.', { cause: error });
  }
}

export async function buildKnowledgeGraphPg(user: Pick<AuthUser, 'id' | 'role'>) {
  try {
    const allowedSet = await getAccessibleDocIds(user);
    const allowedIds = Array.from(allowedSet);
    if (allowedIds.length === 0) return { nodes: [], edges: [] };

    const [docs, shadows, rawEdges] = await Promise.all([
      pgDb
        .select({
          id: documents.id,
          title: documents.title,
          projectName: documents.projectName,
          docType: documents.docType,
          accessLevel: documents.accessLevel,
        })
        .from(documents)
        .where(inArray(documents.id, allowedIds)),
      pgDb
        .select({
          id: decisionShadows.id,
          title: decisionShadows.title,
          projectName: decisionShadows.projectName,
          documentId: decisionShadows.documentId,
          confirmationStatus: decisionShadows.confirmationStatus,
          accessLevel: decisionShadows.accessLevel,
        })
        .from(decisionShadows)
        .where(inArray(decisionShadows.documentId, allowedIds)),
      pgDb.select().from(relationships).orderBy(desc(relationships.createdAt)),
    ]);

    const accessibleIds = new Set<string>([
      ...docs.map((d) => `document:${d.id}`),
      ...shadows.map((s) => `shadow:${s.id}`),
    ]);

    const edges = rawEdges
      .filter((e) => {
        const srcOk = accessibleIds.has(`${e.sourceType}:${e.sourceId}`);
        const tgtOk = accessibleIds.has(`${e.targetType}:${e.targetId}`);
        const levelOk = user.role === 'BOSS' || e.accessLevel === 'PUBLIC';
        return srcOk && tgtOk && levelOk;
      })
      .map((e) => ({
        id: e.id,
        source_type: e.sourceType,
        source_id: e.sourceId,
        target_type: e.targetType,
        target_id: e.targetId,
        rel_type: e.relType,
        reason: e.reason,
        access_level: user.role === 'BOSS' ? (e.accessLevel as AccessLevel) : ('PUBLIC' as AccessLevel),
        created_at: e.createdAt,
      }));

    const nodes = [
      ...docs.map((d) => ({
        key: `document:${d.id}`,
        id: d.id,
        kind: 'document' as const,
        label: d.title,
        project: d.projectName || 'General',
        doc_type: d.docType,
        access_level: user.role === 'BOSS' ? (d.accessLevel as AccessLevel) : ('PUBLIC' as AccessLevel),
      })),
      ...shadows.map((s) => ({
        key: `shadow:${s.id}`,
        id: s.id,
        kind: 'shadow' as const,
        label: s.title,
        project: s.projectName,
        document_id: s.documentId,
        status: s.confirmationStatus,
        access_level: user.role === 'BOSS' ? (s.accessLevel as AccessLevel) : ('PUBLIC' as AccessLevel),
      })),
    ];

    return { nodes, edges };
  } catch (error) {
    console.error('Failed to build Knowledge Graph:', error);
    throw new Error('Unable to load Knowledge Graph right now.', { cause: error });
  }
}
