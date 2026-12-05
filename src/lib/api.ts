import { auth } from './firebase';

export type Role = 'BOSS' | 'EMPLOYEE';
export type AccessLevel = 'PUBLIC' | 'VAULT';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  totpEnabled: boolean;
  requireTotpOnLogin: boolean;
  vaultUnlocked: boolean;
}

export interface DocumentSummary {
  id: string;
  title: string;
  project_name: string | null;
  doc_type: string;
  author_name: string;
  created_at: number;
  access_level: AccessLevel;
  vault_folder_id: string | null;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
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
  current_status: string;
}

export interface EvidenceEntry {
  source_document_id: string;
  source_title: string;
  page_or_timestamp: string;
  quoted_passage: string;
  reliability: string;
}

export interface DecisionShadow {
  id: string;
  document_id: string;
  document_title?: string;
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
  confirmation_status: 'suggested' | 'confirmed' | 'reopened';
  access_level: AccessLevel;
  created_at: number;
}

export interface ResurrectionAlert {
  id: string;
  shadow_id: string;
  shadow_document_id: string;
  trigger_document_id: string;
  trigger_title: string;
  original_decision: string;
  rejected_option: string;
  rejection_reason: string;
  changed_assumptions: string[];
  evidence_quote: string;
  affected_project: string;
  recommendation: string;
  status: 'open' | 'reopened' | 'saved' | 'dismissed' | 'corrected';
  correction_note: string | null;
  access_level: AccessLevel;
  created_at: number;
}

export interface SearchChunk {
  chunk_id: string;
  chunk_content: string;
  document_id: string;
  title: string;
  project_name: string | null;
  doc_type: string;
  access_level: AccessLevel;
  score: number;
}

export interface AskEchoResponse {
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
}

export interface PremortemLens {
  summary: string;
  evidence: Array<{ document_id: string | null; title: string; quote: string }>;
}

export interface PremortemResponse {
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

export interface MemoryDebtItem {
  shadow_id: string;
  document_id: string;
  project_name: string;
  title: string;
  rating: 'Low' | 'Medium' | 'High';
  total_score: number;
  reasons: Array<{
    code: string;
    label: string;
    weight: number;
    detail: string;
    link_type: 'document' | 'shadow' | 'contradiction' | 'resurrection';
    link_id: string;
  }>;
}

export interface ContradictionItem {
  id: string;
  doc_a_id: string;
  doc_b_id: string;
  title_a: string;
  title_b: string;
  topic: string;
  claim_a: string;
  claim_b: string;
  severity: 'Low' | 'Medium' | 'High';
  status: 'open' | 'resolved';
  created_at: number;
}

export interface GraphData {
  nodes: Array<{
    key: string;
    id: string;
    kind: 'document' | 'shadow';
    label: string;
    project: string;
    document_id?: string;
    status?: string;
    access_level: AccessLevel;
  }>;
  edges: Array<{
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
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  link_type: string;
  link_id: string;
  access_level: AccessLevel;
  document_id: string | null;
  is_read: number;
  created_at: number;
}

export interface CustomerInteraction {
  id: string;
  customer_id: string;
  interaction_type: 'purchase' | 'requirement' | 'preference' | 'complaint' | 'support';
  summary: string;
  details: string;
  status: 'open' | 'pending' | 'resolved';
  amount_or_ref: string | null;
  handled_by: string;
  source_document_id: string | null;
  access_level: AccessLevel;
  created_at: number;
}

export interface CustomerProfile {
  id: string;
  name: string;
  company_or_segment: string;
  contact_info: string;
  business_type: string;
  preferences: string[];
  requirements: string[];
  pending_complaints: string[];
  lifetime_orders_summary: string;
  last_visit_summary: string;
  source_document_id: string | null;
  access_level: AccessLevel;
  updated_at: number;
  interactions: CustomerInteraction[];
}

export interface OperationsPlaybook {
  id: string;
  title: string;
  category: 'Equipment' | 'Customer Handling' | 'Inventory' | 'Recurring Problems';
  owner_name: string;
  owner_status: 'Active' | 'Transitioning' | 'Departed';
  backup_owners: string[];
  dependency_risk: 'Low' | 'Medium' | 'High';
  summary: string;
  steps: string[];
  troubleshooting_tips: string[];
  tools_or_vendors: string;
  source_document_id: string | null;
  access_level: AccessLevel;
  updated_at: number;
}

export interface VoiceNoteItem {
  id: string;
  title: string;
  transcript: string;
  category: string;
  extracted_entities: Array<{ type: string; value: string }>;
  extracted_summary: string;
  key_context: string;
  source_document_id: string | null;
  access_level: AccessLevel;
  recorded_by: string;
  created_at: number;
}

export interface ReminderItem {
  id: string;
  title: string;
  detail: string;
  due_label: string;
  priority: 'Low' | 'Medium' | 'High';
  status: 'open' | 'done';
  linked_voice_note_id: string | null;
  source_document_id: string | null;
  access_level: AccessLevel;
  created_at: number;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let onSessionExpiredHandler: ((message: string) => void) | null = null;
let inMemoryIdToken: string | null = null;

export function setInMemoryIdToken(token: string | null) {
  inMemoryIdToken = token;
}

export function registerSessionExpiredHandler(fn: (message: string) => void) {
  onSessionExpiredHandler = fn;
}

async function resolveBearerToken(): Promise<string | null> {
  if (auth.currentUser) {
    try {
      const freshToken = await auth.currentUser.getIdToken();
      inMemoryIdToken = freshToken;
      return freshToken;
    } catch {
      return inMemoryIdToken;
    }
  }
  return inMemoryIdToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await resolveBearerToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'ECHO-Client',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers ? (options.headers as Record<string, string>) : {}),
  };

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };

  if (res.status === 401 && data.code === 'SESSION_EXPIRED') {
    inMemoryIdToken = null;
    onSessionExpiredHandler?.('Your session expired due to inactivity. Please sign in again.');
    throw new ApiError(data.error || 'Session expired', 401, 'SESSION_EXPIRED');
  }

  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.code);
  }

  return data as T;
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
