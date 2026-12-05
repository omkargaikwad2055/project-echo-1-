import crypto from 'node:crypto';
import type { AssumptionEntry, EvidenceEntry, ExtractedShadow, RejectedAlternative } from './types.ts';

export function chunkText(text: string, maxChars = 420): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const p of paragraphs) {
    if ((buf + '\n\n' + p).length > maxChars && buf) {
      chunks.push(buf.trim());
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  if (chunks.length === 0 && text.trim()) chunks.push(text.trim());
  return chunks;
}

function extractLineField(text: string, labelRegex: RegExp): string {
  const m = text.match(labelRegex);
  return m ? m[1].trim() : '';
}

export function extractDecisionShadowFromText(params: {
  title: string;
  projectName: string;
  content: string;
  documentId: string;
}): ExtractedShadow | null {
  const { title, projectName, content, documentId } = params;
  const hasDecisionCue =
    /(Decision:|Selected Option:|We chose|Approved:|Rejected Alternative|Assumption:)/i.test(content);
  if (!hasDecisionCue) return null;

  const selected =
    extractLineField(content, /(?:Selected Option|Decision|Approved):\s*(.+)/i) ||
    `Adopt proposal in ${title}`;

  const rejected: RejectedAlternative[] = [];
  const rejBlocks = content.matchAll(
    /Rejected(?:\s+Alternative)?:\s*([^\n|]+)(?:\s*\|\s*Reason:\s*([^\n|]+))?(?:\s*\|\s*Reconsider if:\s*([^\n]+))?/gi
  );
  for (const m of rejBlocks) {
    rejected.push({
      option: m[1].trim(),
      rejection_reason: (m[2] || 'Constraint or risk at time of decision').trim(),
      reconsideration_conditions: (m[3] || 'If underlying technical or cost constraints change').trim(),
    });
  }

  const assumptions: AssumptionEntry[] = [];
  const assumpMatches = content.matchAll(
    /Assumption:\s*([^\n|]+)(?:\s*\|\s*Review by:\s*(\d{4}-\d{2}-\d{2}))?/gi
  );
  const today = new Date().toISOString().slice(0, 10);
  for (const m of assumpMatches) {
    assumptions.push({
      id: crypto.randomUUID(),
      statement: m[1].trim(),
      valid_from: today,
      review_date: m[2] ? m[2].trim() : '2026-12-31',
      current_status: 'valid',
    });
  }

  const supporting: EvidenceEntry[] = [];
  const opposing: EvidenceEntry[] = [];
  const quoteMatches = content.matchAll(/"([^"]{15,240})"/g);
  let qIdx = 0;
  for (const m of quoteMatches) {
    const entry: EvidenceEntry = {
      source_document_id: documentId,
      source_title: title,
      page_or_timestamp: `Passage ${qIdx + 1}`,
      quoted_passage: m[1],
      reliability: 'High',
    };
    if (/risk|concern|fail|limit|block|oppos|outage/i.test(m[1])) {
      opposing.push(entry);
    } else {
      supporting.push(entry);
    }
    qIdx++;
  }

  const constraints = extractLineField(content, /Constraints?:\s*(.+)/i);
  const expected = extractLineField(content, /Expected Outcome:\s*(.+)/i);
  const actual = extractLineField(content, /Actual Outcome:\s*(.+)/i);
  const teamsRaw = extractLineField(content, /(?:Affected Teams?|Owner|Teams?):\s*(.+)/i);
  const teams = teamsRaw
    ? teamsRaw
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    project_name: projectName || 'General',
    title: `Decision Shadow: ${title}`,
    selected_option: selected,
    rejected_alternatives: rejected,
    original_assumptions: assumptions,
    supporting_evidence: supporting,
    opposing_evidence: opposing,
    constraints_text: constraints,
    expected_outcome: expected,
    actual_outcome: actual || null,
    outcome_variance: actual && expected ? `Expected: ${expected} | Actual: ${actual}` : null,
    affected_teams: teams,
  };
}
