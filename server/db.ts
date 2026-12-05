import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import type { AuthUser, Role } from './types.ts';

export type EchoDb = Database.Database;

export function initDb(dbPath: string = process.env.DB_PATH || './echo.db'): EchoDb {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('BOSS', 'EMPLOYEE')),
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      require_totp_on_login INTEGER NOT NULL DEFAULT 0,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vault_unlocked_until INTEGER,
      expires_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      invited_by TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL,
      accepted_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_rate_limits (
      key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_start INTEGER NOT NULL,
      locked_until INTEGER
    );

    CREATE TABLE IF NOT EXISTS vault_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      project_name TEXT,
      doc_type TEXT NOT NULL,
      content TEXT NOT NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      vault_folder_id TEXT REFERENCES vault_folders(id) ON DELETE SET NULL,
      author_name TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_grants (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      granted_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      revoked_at INTEGER,
      UNIQUE(document_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT'))
    );

    CREATE TABLE IF NOT EXISTS decision_shadows (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      project_name TEXT NOT NULL,
      title TEXT NOT NULL,
      selected_option TEXT NOT NULL,
      rejected_alternatives_json TEXT NOT NULL,
      original_assumptions_json TEXT NOT NULL,
      supporting_evidence_json TEXT NOT NULL,
      opposing_evidence_json TEXT NOT NULL,
      constraints_text TEXT NOT NULL,
      expected_outcome TEXT NOT NULL,
      actual_outcome TEXT,
      outcome_variance TEXT,
      affected_teams_json TEXT NOT NULL,
      confirmation_status TEXT NOT NULL DEFAULT 'suggested' CHECK(confirmation_status IN ('suggested', 'confirmed', 'reopened')),
      confirmed_by TEXT REFERENCES users(id),
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS relationships (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL CHECK(source_type IN ('document', 'shadow')),
      source_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK(target_type IN ('document', 'shadow')),
      target_id TEXT NOT NULL,
      rel_type TEXT NOT NULL CHECK(rel_type IN ('supports', 'contradicts', 'supersedes', 'depends_on', 'similar_to', 'rejected_because', 'reconsider_if')),
      reason TEXT NOT NULL,
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resurrection_alerts (
      id TEXT PRIMARY KEY,
      shadow_id TEXT NOT NULL REFERENCES decision_shadows(id) ON DELETE CASCADE,
      trigger_document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      original_decision TEXT NOT NULL,
      rejected_option TEXT NOT NULL,
      rejection_reason TEXT NOT NULL,
      changed_assumptions_json TEXT NOT NULL,
      evidence_quote TEXT NOT NULL,
      affected_project TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'reopened', 'saved', 'dismissed', 'corrected')),
      correction_note TEXT,
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contradictions (
      id TEXT PRIMARY KEY,
      doc_a_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      doc_b_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      claim_a TEXT NOT NULL,
      claim_b TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('Low', 'Medium', 'High')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_type TEXT NOT NULL,
      link_id TEXT NOT NULL,
      access_level TEXT NOT NULL CHECK(access_level IN ('PUBLIC', 'VAULT')),
      document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id),
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      detail TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company_or_segment TEXT NOT NULL,
      contact_info TEXT NOT NULL,
      business_type TEXT NOT NULL DEFAULT 'Retail',
      preferences_json TEXT NOT NULL DEFAULT '[]',
      requirements_json TEXT NOT NULL DEFAULT '[]',
      pending_complaints_json TEXT NOT NULL DEFAULT '[]',
      lifetime_orders_summary TEXT NOT NULL DEFAULT '',
      last_visit_summary TEXT NOT NULL DEFAULT '',
      source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_interactions (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      interaction_type TEXT NOT NULL CHECK(interaction_type IN ('purchase', 'requirement', 'preference', 'complaint', 'support')),
      summary TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'resolved' CHECK(status IN ('open', 'pending', 'resolved')),
      amount_or_ref TEXT,
      handled_by TEXT NOT NULL,
      source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS playbooks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Equipment', 'Customer Handling', 'Inventory', 'Recurring Problems')),
      owner_name TEXT NOT NULL,
      owner_status TEXT NOT NULL DEFAULT 'Active' CHECK(owner_status IN ('Active', 'Transitioning', 'Departed')),
      backup_owners_json TEXT NOT NULL DEFAULT '[]',
      dependency_risk TEXT NOT NULL DEFAULT 'Medium' CHECK(dependency_risk IN ('Low', 'Medium', 'High')),
      summary TEXT NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      troubleshooting_tips_json TEXT NOT NULL DEFAULT '[]',
      tools_or_vendors TEXT NOT NULL DEFAULT '',
      source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voice_notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      transcript TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Operations',
      extracted_entities_json TEXT NOT NULL DEFAULT '[]',
      extracted_summary TEXT NOT NULL,
      key_context TEXT NOT NULL DEFAULT '',
      source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      recorded_by TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      due_label TEXT NOT NULL DEFAULT 'Upcoming',
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'done')),
      linked_voice_note_id TEXT REFERENCES voice_notes(id) ON DELETE SET NULL,
      source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'PUBLIC' CHECK(access_level IN ('PUBLIC', 'VAULT')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL
    );
  `);

  return db;
}

/**
 * Centralized Pre-Retrieval Access Filter.
 * Employees ONLY retrieve PUBLIC items or items explicitly granted (and not revoked) to them.
 */
export function buildDocAccessClause(
  user: Pick<AuthUser, 'id' | 'role'>,
  alias: string = 'd',
  docIdExpr: string | null = null
): { sql: string; params: string[] } {
  if (user.role === 'BOSS') {
    return { sql: '1=1', params: [] };
  }
  const idCol = docIdExpr || `${alias}.id`;
  return {
    sql: `(${alias}.access_level = 'PUBLIC' OR EXISTS (
      SELECT 1 FROM document_grants dg
      WHERE dg.document_id = ${idCol}
        AND dg.user_id = ?
        AND dg.revoked_at IS NULL
    ))`,
    params: [user.id],
  };
}

export function writeAuditLog(
  db: EchoDb,
  entry: {
    actorUserId?: string | null;
    actorRole?: Role | string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    detail?: string | null;
  }
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    entry.actorUserId ?? null,
    entry.actorRole ?? null,
    entry.action,
    entry.targetType ?? null,
    entry.targetId ?? null,
    entry.detail ?? null,
    Date.now()
  );
}
