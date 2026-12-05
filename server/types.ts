export type Role = 'BOSS' | 'EMPLOYEE';
export type AccessLevel = 'PUBLIC' | 'VAULT';
export type ConfirmationStatus = 'suggested' | 'confirmed' | 'reopened';
export type ResurrectionStatus = 'open' | 'reopened' | 'saved' | 'dismissed' | 'corrected';
export type RelationshipType =
  | 'supports'
  | 'contradicts'
  | 'supersedes'
  | 'depends_on'
  | 'similar_to'
  | 'rejected_because'
  | 'reconsider_if';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  totpEnabled: boolean;
  requireTotpOnLogin: boolean;
  sessionId: string;
  vaultUnlockedUntil: number;
}

export interface RejectedAlternative {
  option: string;
  rejection_reason: string;
  reconsideration_conditions: string;
}

export interface AssumptionEntry {
  id: string;
  statement: string;
  valid_from: string;
  review_date: string;
  current_status: 'valid' | 'validated' | 'changed' | 'invalidated';
}

export interface EvidenceEntry {
  source_document_id: string;
  source_title: string;
  page_or_timestamp: string;
  quoted_passage: string;
  reliability: 'High' | 'Medium' | 'Low';
}

export interface ExtractedShadow {
  project_name: string;
  title: string;
  selected_option: string;
  rejected_alternatives: RejectedAlternative[];
  original_assumptions: AssumptionEntry[];
  supporting_evidence: EvidenceEntry[];
  opposing_evidence: EvidenceEntry[];
  constraints_text: string;
  expected_outcome: string;
  actual_outcome: string | null;
  outcome_variance: string | null;
  affected_teams: string[];
}

export interface SearchChunkResult {
  chunk_id: string;
  chunk_content: string;
  chunk_index: number;
  document_id: string;
  title: string;
  project_name: string | null;
  doc_type: string;
  access_level: AccessLevel;
  author_name: string;
  created_at: number;
  score: number;
}

export interface MemoryDebtReason {
  code: string;
  label: string;
  weight: number;
  detail: string;
  link_type: 'document' | 'shadow' | 'contradiction' | 'resurrection';
  link_id: string;
}

export interface MemoryDebtItem {
  shadow_id: string;
  document_id: string;
  project_name: string;
  title: string;
  rating: 'Low' | 'Medium' | 'High';
  total_score: number;
  reasons: MemoryDebtReason[];
}

export interface PremortemEvidence {
  document_id: string | null;
  title: string;
  quote: string;
}

export interface PremortemLens {
  summary: string;
  evidence: PremortemEvidence[];
}

export interface PremortemReport {
  proposal_title: string;
  similarity_band: string;
  ai_interpretation: boolean;
  includes_vault_content: boolean;
  lenses: {
    historian: PremortemLens;
    skeptic: PremortemLens;
    advocate: PremortemLens;
    assumption_auditor: PremortemLens;
    missing_voice: PremortemLens;
  };
}
