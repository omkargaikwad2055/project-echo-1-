import { relations } from 'drizzle-orm';
import { bigint, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('EMPLOYEE'), // 'BOSS' | 'EMPLOYEE'
  totpSecret: text('totp_secret'),
  totpEnabled: integer('totp_enabled').notNull().default(0),
  requireTotpOnLogin: integer('require_totp_on_login').notNull().default(0),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: bigint('locked_until', { mode: 'number' }),
  vaultUnlockedUntil: bigint('vault_unlocked_until', { mode: 'number' }),
  isActive: integer('is_active').notNull().default(1),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  vaultUnlockedUntil: bigint('vault_unlocked_until', { mode: 'number' }),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  lastActivityAt: bigint('last_activity_at', { mode: 'number' }).notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const invites = pgTable('invites', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: text('invited_by')
    .notNull()
    .references(() => users.id),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  acceptedAt: bigint('accepted_at', { mode: 'number' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const loginRateLimits = pgTable('login_rate_limits', {
  key: text('key').primaryKey(),
  attempts: integer('attempts').notNull().default(0),
  windowStart: bigint('window_start', { mode: 'number' }).notNull(),
  lockedUntil: bigint('locked_until', { mode: 'number' }),
});

export const vaultFolders = pgTable('vault_folders', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const documents = pgTable('documents', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  projectName: text('project_name'),
  docType: text('doc_type').notNull(),
  content: text('content').notNull(),
  accessLevel: text('access_level').notNull().default('PUBLIC'), // 'PUBLIC' | 'VAULT'
  vaultFolderId: text('vault_folder_id').references(() => vaultFolders.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const documentGrants = pgTable(
  'document_grants',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    grantedBy: text('granted_by')
      .notNull()
      .references(() => users.id),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    revokedAt: bigint('revoked_at', { mode: 'number' }),
  },
  (table) => [uniqueIndex('document_grants_doc_user_idx').on(table.documentId, table.userId)]
);

export const chunks = pgTable('chunks', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  accessLevel: text('access_level').notNull(),
});

export const decisionShadows = pgTable('decision_shadows', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  projectName: text('project_name').notNull(),
  title: text('title').notNull(),
  selectedOption: text('selected_option').notNull(),
  rejectedAlternativesJson: text('rejected_alternatives_json').notNull(),
  originalAssumptionsJson: text('original_assumptions_json').notNull(),
  supportingEvidenceJson: text('supporting_evidence_json').notNull(),
  opposingEvidenceJson: text('opposing_evidence_json').notNull(),
  constraintsText: text('constraints_text').notNull(),
  expectedOutcome: text('expected_outcome').notNull(),
  actualOutcome: text('actual_outcome'),
  outcomeVariance: text('outcome_variance'),
  affectedTeamsJson: text('affected_teams_json').notNull(),
  confirmationStatus: text('confirmation_status').notNull().default('suggested'),
  confirmedBy: text('confirmed_by').references(() => users.id),
  accessLevel: text('access_level').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const relationships = pgTable('relationships', {
  id: text('id').primaryKey(),
  sourceType: text('source_type').notNull(),
  sourceId: text('source_id').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  relType: text('rel_type').notNull(),
  reason: text('reason').notNull(),
  accessLevel: text('access_level').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const resurrectionAlerts = pgTable('resurrection_alerts', {
  id: text('id').primaryKey(),
  shadowId: text('shadow_id')
    .notNull()
    .references(() => decisionShadows.id, { onDelete: 'cascade' }),
  triggerDocumentId: text('trigger_document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  originalDecision: text('original_decision').notNull(),
  rejectedOption: text('rejected_option').notNull(),
  rejectionReason: text('rejection_reason').notNull(),
  changedAssumptionsJson: text('changed_assumptions_json').notNull(),
  evidenceQuote: text('evidence_quote').notNull(),
  affectedProject: text('affected_project').notNull(),
  recommendation: text('recommendation').notNull(),
  status: text('status').notNull().default('open'),
  correctionNote: text('correction_note'),
  accessLevel: text('access_level').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const contradictions = pgTable('contradictions', {
  id: text('id').primaryKey(),
  docAId: text('doc_a_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  docBId: text('doc_b_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  topic: text('topic').notNull(),
  claimA: text('claim_a').notNull(),
  claimB: text('claim_b').notNull(),
  severity: text('severity').notNull(),
  status: text('status').notNull().default('open'),
  accessLevel: text('access_level').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  linkType: text('link_type').notNull(),
  linkId: text('link_id').notNull(),
  accessLevel: text('access_level').notNull(),
  documentId: text('document_id').references(() => documents.id, { onDelete: 'cascade' }),
  isRead: integer('is_read').notNull().default(0),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorUserId: text('actor_user_id').references(() => users.id),
  actorRole: text('actor_role'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  detail: text('detail'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  companyOrSegment: text('company_or_segment').notNull(),
  contactInfo: text('contact_info').notNull(),
  businessType: text('business_type').notNull().default('Retail Store'),
  preferencesJson: text('preferences_json').notNull().default('[]'),
  requirementsJson: text('requirements_json').notNull().default('[]'),
  pendingComplaintsJson: text('pending_complaints_json').notNull().default('[]'),
  lifetimeOrdersSummary: text('lifetime_orders_summary').notNull().default(''),
  lastVisitSummary: text('last_visit_summary').notNull().default(''),
  sourceDocumentId: text('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
  accessLevel: text('access_level').notNull().default('PUBLIC'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const customerInteractions = pgTable('customer_interactions', {
  id: text('id').primaryKey(),
  customerId: text('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  interactionType: text('interaction_type').notNull(),
  summary: text('summary').notNull(),
  details: text('details').notNull(),
  status: text('status').notNull().default('resolved'),
  amountOrRef: text('amount_or_ref'),
  handledBy: text('handled_by').notNull(),
  sourceDocumentId: text('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
  accessLevel: text('access_level').notNull().default('PUBLIC'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const playbooks = pgTable('playbooks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  ownerName: text('owner_name').notNull(),
  ownerStatus: text('owner_status').notNull().default('Active'),
  backupOwnersJson: text('backup_owners_json').notNull().default('[]'),
  dependencyRisk: text('dependency_risk').notNull().default('Medium'),
  summary: text('summary').notNull(),
  stepsJson: text('steps_json').notNull().default('[]'),
  troubleshootingTipsJson: text('troubleshooting_tips_json').notNull().default('[]'),
  toolsOrVendors: text('tools_or_vendors').notNull().default(''),
  sourceDocumentId: text('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
  accessLevel: text('access_level').notNull().default('PUBLIC'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const voiceNotes = pgTable('voice_notes', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  transcript: text('transcript').notNull(),
  category: text('category').notNull().default('Operations'),
  extractedEntitiesJson: text('extracted_entities_json').notNull().default('[]'),
  extractedSummary: text('extracted_summary').notNull(),
  keyContext: text('key_context').notNull().default(''),
  sourceDocumentId: text('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
  accessLevel: text('access_level').notNull().default('PUBLIC'),
  recordedBy: text('recorded_by').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const reminders = pgTable('reminders', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  detail: text('detail').notNull(),
  dueLabel: text('due_label').notNull().default('Upcoming'),
  priority: text('priority').notNull().default('Medium'),
  status: text('status').notNull().default('open'),
  linkedVoiceNoteId: text('linked_voice_note_id').references(() => voiceNotes.id, { onDelete: 'set null' }),
  sourceDocumentId: text('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
  accessLevel: text('access_level').notNull().default('PUBLIC'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  documents: many(documents),
  sessions: many(sessions),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  author: one(users, {
    fields: [documents.createdBy],
    references: [users.id],
  }),
  chunks: many(chunks),
  shadows: many(decisionShadows),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  interactions: many(customerInteractions),
}));

export const customerInteractionsRelations = relations(customerInteractions, ({ one }) => ({
  customer: one(customers, {
    fields: [customerInteractions.customerId],
    references: [customers.id],
  }),
}));
