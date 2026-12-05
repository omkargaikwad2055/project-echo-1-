import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { pgDb } from './src/db/index.ts';
import {
  auditLogs,
  chunks,
  contradictions,
  customerInteractions,
  customers,
  decisionShadows,
  documentGrants,
  documents,
  invites,
  loginRateLimits,
  notifications,
  playbooks,
  reminders,
  resurrectionAlerts,
  sessions,
  users,
  vaultFolders,
  voiceNotes,
} from './src/db/schema.ts';
import { ensurePgSeeded } from './src/db/seed.ts';
import { writePgAuditLog } from './src/db/users.ts';
import {
  askNexusPg,
  buildKnowledgeGraphPg,
  computeMemoryDebtPg,
  detectResurrectionsForDocumentPg,
  generatePremortemPg,
  getAccessibleDocIds,
  invalidatePgQueryCache,
  retrieveRelevantChunksPg,
} from './src/db/engine.ts';
import { requirePgAuth, requirePgBossOrNotFound } from './src/middleware/auth.ts';
import {
  clearSessionCookie,
  generateTotpSecret,
  hashPassword,
  requireBossAdmin,
  setSessionCookie,
  sha256,
  VAULT_UNLOCK_MS,
  verifyCsrfProtection,
  verifyPassword,
  verifyTotp,
} from './server/auth.ts';
import { chunkText, extractDecisionShadowFromText } from './server/extractor.ts';
import {
  extractVoiceNoteMemoryWithGemini,
  hasConfiguredGeminiKey,
  transcribeAudioWithGemini,
  type ExtractedVoiceNoteData,
} from './server/gemini.ts';
import type { AccessLevel, Role } from './server/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_LOGIN_FAILURES = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 12) * 60 * 60 * 1000;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
]);

async function checkPgLoginRateLimit(rateKey: string): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const now = Date.now();
  const rows = await pgDb.select().from(loginRateLimits).where(eq(loginRateLimits.key, rateKey)).limit(1);
  const row = rows[0];
  if (!row) return { allowed: true };
  if (row.lockedUntil && row.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((row.lockedUntil - now) / 1000) };
  }
  if (now - row.windowStart > LOCK_DURATION_MS) {
    await pgDb.delete(loginRateLimits).where(eq(loginRateLimits.key, rateKey));
  }
  return { allowed: true };
}

async function recordPgLoginFailure(rateKey: string, userId: string | null = null): Promise<void> {
  const now = Date.now();
  const rows = await pgDb.select().from(loginRateLimits).where(eq(loginRateLimits.key, rateKey)).limit(1);
  const row = rows[0];
  let attempts = 1;
  let windowStart = now;
  if (row && now - row.windowStart <= LOCK_DURATION_MS) {
    attempts = row.attempts + 1;
    windowStart = row.windowStart;
  }
  const lockedUntil = attempts >= MAX_LOGIN_FAILURES ? now + LOCK_DURATION_MS : null;

  await pgDb
    .insert(loginRateLimits)
    .values({ key: rateKey, attempts, windowStart, lockedUntil })
    .onConflictDoUpdate({
      target: loginRateLimits.key,
      set: { attempts, windowStart, lockedUntil },
    });

  if (userId) {
    const uRows = await pgDb
      .select({ failedAttempts: users.failedAttempts })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const nextFails = (uRows[0]?.failedAttempts || 0) + 1;
    const userLock = nextFails >= MAX_LOGIN_FAILURES ? now + LOCK_DURATION_MS : null;
    await pgDb
      .update(users)
      .set({ failedAttempts: nextFails, lockedUntil: userLock })
      .where(eq(users.id, userId));
  }
}

async function clearPgLoginFailures(rateKey: string, userId: string | null): Promise<void> {
  await pgDb.delete(loginRateLimits).where(eq(loginRateLimits.key, rateKey));
  if (userId) {
    await pgDb.update(users).set({ failedAttempts: 0, lockedUntil: null }).where(eq(users.id, userId));
  }
}

async function createPgSession(userId: string, vaultUnlocked = false): Promise<{ rawToken: string; sessionId: string }> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const id = crypto.randomUUID();
  await pgDb.insert(sessions).values({
    id,
    tokenHash: sha256(rawToken),
    userId,
    vaultUnlockedUntil: vaultUnlocked ? now + VAULT_UNLOCK_MS : null,
    expiresAt: now + SESSION_TTL_MS,
    lastActivityAt: now,
    createdAt: now,
  });
  return { rawToken, sessionId: id };
}

async function indexOperationalDocPg(params: {
  title: string;
  projectName: string;
  docType: string;
  content: string;
  accessLevel: AccessLevel;
  authorName: string;
  createdBy: string;
}): Promise<string> {
  const docId = crypto.randomUUID();
  const now = Date.now();
  await pgDb.insert(documents).values({
    id: docId,
    title: params.title,
    projectName: params.projectName,
    docType: params.docType,
    content: params.content,
    accessLevel: params.accessLevel,
    vaultFolderId: null,
    authorName: params.authorName,
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
  });
  const docChunks = chunkText(params.content);
  if (docChunks.length > 0) {
    await pgDb.insert(chunks).values(
      docChunks.map((c, idx) => ({
        id: crypto.randomUUID(),
        documentId: docId,
        chunkIndex: idx,
        content: c,
        accessLevel: params.accessLevel,
      }))
    );
  }
  return docId;
}

export function createApp(opts: { seedIfEmpty?: boolean; useAi?: boolean } = { seedIfEmpty: true, useAi: true }): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({ contentSecurityPolicy: false, frameguard: false }));
  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());
  app.use('/api', verifyCsrfProtection);

  // Lazy on-demand database seed on the first incoming API request (never eager at startup)
  if (opts.seedIfEmpty !== false) {
    app.use('/api', async (_req, res, next) => {
      try {
        await ensurePgSeeded();
        next();
      } catch (err) {
        console.error('Database initialization error:', err);
        res.status(503).json({ error: 'Database temporarily unavailable. Please retry in a moment.' });
      }
    });
  }

  // --- PUBLIC AUTH & FIRST-TIME SETUP ROUTES ---

  app.get('/api/auth/setup-status', async (_req, res) => {
    try {
      const bossRows = await pgDb
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, 'BOSS'))
        .limit(1);
      res.json({ bossInitialized: bossRows.length > 0 });
    } catch (err) {
      console.error('setup-status failed:', err);
      res.status(500).json({ error: 'Unable to verify setup status' });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    try {
      const bossRows = await pgDb.select({ id: users.id }).from(users).where(eq(users.role, 'BOSS')).limit(1);
      if (bossRows.length > 0) {
        res.status(403).json({ error: 'Initial organization setup is already complete' });
        return;
      }
      const { email, name, password } = (req.body || {}) as {
        email?: string;
        name?: string;
        password?: string;
      };
      if (!email || !name || !password) {
        res.status(400).json({ error: 'Email, name, and password are required' });
        return;
      }
      const totpSecret = generateTotpSecret();
      const id = crypto.randomUUID();
      const normEmail = email.toLowerCase().trim();
      await pgDb.insert(users).values({
        id,
        email: normEmail,
        name: name.trim(),
        passwordHash: hashPassword(password),
        role: 'BOSS',
        totpSecret,
        totpEnabled: 1,
        requireTotpOnLogin: 1,
        failedAttempts: 0,
        isActive: 1,
        createdAt: Date.now(),
      });

      await writePgAuditLog({
        actorUserId: id,
        actorRole: 'BOSS',
        action: 'BOSS_INITIAL_SETUP',
        targetType: 'user',
        targetId: id,
      });

      res.status(201).json({
        message: 'Owner account created. Save your TOTP secret in an authenticator app.',
        totpSecret,
        otpauthUri: `otpauth://totp/NeXus:${encodeURIComponent(normEmail)}?secret=${totpSecret}&issuer=NeXus`,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Setup failed' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password, totpCode } = (req.body || {}) as {
        email?: string;
        password?: string;
        totpCode?: string;
      };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }

      const normEmail = String(email).toLowerCase().trim();
      const rateKey = `${req.ip || 'local'}:${normEmail}`;
      const limitCheck = await checkPgLoginRateLimit(rateKey);
      if (!limitCheck.allowed) {
        res.status(429).json({
          error: `Too many failed login attempts. Try again in ${limitCheck.retryAfterSec}s.`,
        });
        return;
      }

      const rows = await pgDb.select().from(users).where(eq(users.email, normEmail)).limit(1);
      const user = rows[0];
      const now = Date.now();
      if (!user || !user.isActive || user.passwordHash === 'FIREBASE_OAUTH_MANAGED') {
        await recordPgLoginFailure(rateKey);
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      if (user.lockedUntil && user.lockedUntil > now) {
        res.status(423).json({ error: 'Account temporarily locked due to repeated failures' });
        return;
      }

      if (!verifyPassword(password, user.passwordHash)) {
        await recordPgLoginFailure(rateKey, user.id);
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      if (user.role === 'BOSS' && user.totpEnabled && user.requireTotpOnLogin) {
        if (!totpCode) {
          res.status(200).json({ requiresTotp: true });
          return;
        }
        if (!verifyTotp(user.totpSecret, totpCode)) {
          await recordPgLoginFailure(rateKey, user.id);
          res.status(401).json({ error: 'Invalid 6-digit TOTP authenticator code' });
          return;
        }
      } else if (user.role === 'BOSS' && user.totpEnabled && totpCode) {
        if (!verifyTotp(user.totpSecret, totpCode)) {
          await recordPgLoginFailure(rateKey, user.id);
          res.status(401).json({ error: 'Invalid 6-digit TOTP authenticator code' });
          return;
        }
      }

      await clearPgLoginFailures(rateKey, user.id);
      const { rawToken } = await createPgSession(user.id, false);
      setSessionCookie(res, rawToken);
      await writePgAuditLog({ actorUserId: user.id, actorRole: user.role, action: 'LOGIN_SUCCESS' });

      res.json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          totpEnabled: Boolean(user.totpEnabled),
          requireTotpOnLogin: Boolean(user.requireTotpOnLogin),
          vaultUnlocked: false,
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now' });
    }
  });

  app.post('/api/auth/invite/accept', async (req, res) => {
    try {
      const { token, name, password } = (req.body || {}) as {
        token?: string;
        name?: string;
        password?: string;
      };
      if (!token || !name || !password) {
        res.status(400).json({ error: 'Invite token, full name, and password are required' });
        return;
      }
      const inviteRows = await pgDb
        .select()
        .from(invites)
        .where(eq(invites.tokenHash, sha256(token.trim())))
        .limit(1);
      const invite = inviteRows[0];

      if (!invite || invite.acceptedAt || invite.expiresAt < Date.now()) {
        res.status(400).json({ error: 'Invalid or expired invitation token' });
        return;
      }

      const userId = crypto.randomUUID();
      await pgDb.insert(users).values({
        id: userId,
        email: invite.email,
        name: name.trim(),
        passwordHash: hashPassword(password),
        role: 'EMPLOYEE',
        totpEnabled: 0,
        requireTotpOnLogin: 0,
        failedAttempts: 0,
        isActive: 1,
        createdAt: Date.now(),
      });

      await pgDb.update(invites).set({ acceptedAt: Date.now() }).where(eq(invites.id, invite.id));
      await writePgAuditLog({
        actorUserId: userId,
        actorRole: 'EMPLOYEE',
        action: 'INVITE_ACCEPTED',
        targetType: 'user',
        targetId: userId,
      });

      res.status(201).json({ message: 'Account activated. You may now sign in.' });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to activate account' });
    }
  });

  // --- ALL SUBSEQUENT /api ROUTES REQUIRE AUTHENTICATED SESSION OR FIREBASE TOKEN ---
  app.use('/api', requirePgAuth);

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const user = req.user!;
      if (!user.sessionId.startsWith('firebase:')) {
        await pgDb.delete(sessions).where(eq(sessions.id, user.sessionId));
      }
      await pgDb.update(users).set({ vaultUnlockedUntil: null }).where(eq(users.id, user.id));
      clearSessionCookie(res);
      await writePgAuditLog({ actorUserId: user.id, actorRole: user.role, action: 'LOGOUT' });
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      clearSessionCookie(res);
      res.json({ ok: true });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const user = req.user!;
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        totpEnabled: user.totpEnabled,
        requireTotpOnLogin: user.requireTotpOnLogin,
        vaultUnlocked: user.role === 'BOSS' && user.vaultUnlockedUntil > Date.now(),
      },
    });
  });

  app.patch('/api/auth/settings/totp', requireBossAdmin, async (req, res) => {
    try {
      const user = req.user!;
      const { requireTotpOnLogin } = (req.body || {}) as { requireTotpOnLogin?: boolean };
      await pgDb
        .update(users)
        .set({ requireTotpOnLogin: requireTotpOnLogin ? 1 : 0 })
        .where(eq(users.id, user.id));
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'BOSS_TOTP_LOGIN_POLICY_UPDATED',
        detail: `require_totp_on_login=${Boolean(requireTotpOnLogin)}`,
      });
      res.json({ ok: true, requireTotpOnLogin: Boolean(requireTotpOnLogin) });
    } catch (err) {
      console.error('Failed to update TOTP policy:', err);
      res.status(500).json({ error: 'Unable to update TOTP policy' });
    }
  });

  // --- SOURCES & DOCUMENTS ---

  app.get('/api/documents', async (req, res) => {
    try {
      const user = req.user!;
      const allowedIds = Array.from(await getAccessibleDocIds(user));
      if (allowedIds.length === 0) {
        res.json({ documents: [], totalCount: 0 });
        return;
      }
      const docs = await pgDb
        .select({
          id: documents.id,
          title: documents.title,
          project_name: documents.projectName,
          doc_type: documents.docType,
          author_name: documents.authorName,
          created_at: documents.createdAt,
          access_level: documents.accessLevel,
          vault_folder_id: documents.vaultFolderId,
        })
        .from(documents)
        .where(inArray(documents.id, allowedIds))
        .orderBy(desc(documents.createdAt));

      const formatted = docs.map((d) => ({
        ...d,
        access_level: user.role === 'BOSS' ? d.access_level : 'PUBLIC',
        vault_folder_id: user.role === 'BOSS' ? d.vault_folder_id : null,
      }));
      res.json({ documents: formatted, totalCount: formatted.length });
    } catch (err) {
      console.error('Failed to list documents:', err);
      res.status(500).json({ error: 'Unable to load documents' });
    }
  });

  app.get('/api/documents/:id', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const docId = String(req.params.id);

      if (!allowedSet.has(docId)) {
        if (user.role !== 'BOSS') {
          const existsInVault = await pgDb
            .select({ id: documents.id })
            .from(documents)
            .where(and(eq(documents.id, docId), eq(documents.accessLevel, 'VAULT')))
            .limit(1);
          if (existsInVault.length > 0) {
            await writePgAuditLog({
              actorUserId: user.id,
              actorRole: user.role,
              action: 'VAULT_PROBE_BLOCKED',
              targetType: 'document',
              targetId: docId,
            });
          }
        }
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const docRows = await pgDb.select().from(documents).where(eq(documents.id, docId)).limit(1);
      const doc = docRows[0];
      if (!doc) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      if (doc.accessLevel === 'VAULT' && user.role === 'BOSS') {
        await writePgAuditLog({
          actorUserId: user.id,
          actorRole: 'BOSS',
          action: 'VAULT_DOCUMENT_VIEWED',
          targetType: 'document',
          targetId: doc.id,
        });
      }

      const shadowRows = await pgDb.select().from(decisionShadows).where(eq(decisionShadows.documentId, doc.id));
      res.json({
        document: {
          id: doc.id,
          title: doc.title,
          project_name: doc.projectName,
          doc_type: doc.docType,
          content: doc.content,
          author_name: doc.authorName,
          created_at: doc.createdAt,
          access_level: user.role === 'BOSS' ? doc.accessLevel : 'PUBLIC',
          vault_folder_id: user.role === 'BOSS' ? doc.vaultFolderId : null,
        },
        shadows: shadowRows.map((s) => ({
          id: s.id,
          document_id: s.documentId,
          project_name: s.projectName,
          title: s.title,
          selected_option: s.selectedOption,
          confirmation_status: s.confirmationStatus,
          access_level: user.role === 'BOSS' ? s.accessLevel : 'PUBLIC',
          created_at: s.createdAt,
        })),
      });
    } catch (err) {
      console.error('Failed to load document:', err);
      res.status(500).json({ error: 'Unable to load document' });
    }
  });

  app.post('/api/documents', async (req, res) => {
    try {
      const user = req.user!;
      const { title, projectName, docType, content, markHidden, vaultFolderId } = (req.body || {}) as {
        title?: string;
        projectName?: string;
        docType?: string;
        content?: string;
        markHidden?: boolean;
        vaultFolderId?: string;
      };

      if (!title || !content) {
        res.status(400).json({ error: 'Title and content are required' });
        return;
      }

      const accessLevel: AccessLevel = user.role === 'BOSS' && markHidden ? 'VAULT' : 'PUBLIC';
      const docId = crypto.randomUUID();
      const now = Date.now();

      await pgDb.insert(documents).values({
        id: docId,
        title: title.trim(),
        projectName: (projectName || 'General').trim(),
        docType: (docType || 'Note').trim(),
        content: content.trim(),
        accessLevel,
        vaultFolderId: accessLevel === 'VAULT' && vaultFolderId ? vaultFolderId : null,
        authorName: user.name,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });

      const docChunks = chunkText(content.trim());
      if (docChunks.length > 0) {
        await pgDb.insert(chunks).values(
          docChunks.map((c, idx) => ({
            id: crypto.randomUUID(),
            documentId: docId,
            chunkIndex: idx,
            content: c,
            accessLevel,
          }))
        );
      }

      const extracted = extractDecisionShadowFromText({
        title: title.trim(),
        projectName: (projectName || 'General').trim(),
        content: content.trim(),
        documentId: docId,
      });

      let createdShadow = null;
      if (extracted) {
        const sId = crypto.randomUUID();
        await pgDb.insert(decisionShadows).values({
          id: sId,
          documentId: docId,
          projectName: extracted.project_name,
          title: extracted.title,
          selectedOption: extracted.selected_option,
          rejectedAlternativesJson: JSON.stringify(extracted.rejected_alternatives),
          originalAssumptionsJson: JSON.stringify(extracted.original_assumptions),
          supportingEvidenceJson: JSON.stringify(extracted.supporting_evidence),
          opposingEvidenceJson: JSON.stringify(extracted.opposing_evidence),
          constraintsText: extracted.constraints_text,
          expectedOutcome: extracted.expected_outcome,
          actualOutcome: extracted.actual_outcome,
          outcomeVariance: extracted.outcome_variance,
          affectedTeamsJson: JSON.stringify(extracted.affected_teams),
          confirmationStatus: 'suggested',
          accessLevel,
          createdAt: now,
        });
        createdShadow = { id: sId, ...extracted, confirmation_status: 'suggested' };
      }

      const resurrections = await detectResurrectionsForDocumentPg(user, {
        id: docId,
        title: title.trim(),
        content: content.trim(),
        access_level: accessLevel,
      });
      invalidatePgQueryCache();

      if (accessLevel === 'VAULT' && user.role === 'BOSS') {
        await writePgAuditLog({
          actorUserId: user.id,
          actorRole: 'BOSS',
          action: 'VAULT_DOCUMENT_UPLOADED',
          targetType: 'document',
          targetId: docId,
        });
      }

      res.status(201).json({
        document: {
          id: docId,
          title: title.trim(),
          project_name: (projectName || 'General').trim(),
          doc_type: (docType || 'Note').trim(),
          content: content.trim(),
          access_level: user.role === 'BOSS' ? accessLevel : 'PUBLIC',
          author_name: user.name,
          created_at: now,
        },
        extractedShadow: createdShadow,
        resurrections,
      });
    } catch (err) {
      console.error('Failed to upload document:', err);
      res.status(500).json({ error: 'Unable to save document' });
    }
  });

  // --- DECISION SHADOWS ---

  app.get('/api/shadows', async (req, res) => {
    try {
      const user = req.user!;
      const allowedIds = Array.from(await getAccessibleDocIds(user));
      if (allowedIds.length === 0) {
        res.json({ shadows: [] });
        return;
      }
      const rows = await pgDb
        .select({
          id: decisionShadows.id,
          document_id: decisionShadows.documentId,
          document_title: documents.title,
          project_name: decisionShadows.projectName,
          title: decisionShadows.title,
          selected_option: decisionShadows.selectedOption,
          rejectedAlternativesJson: decisionShadows.rejectedAlternativesJson,
          originalAssumptionsJson: decisionShadows.originalAssumptionsJson,
          supportingEvidenceJson: decisionShadows.supportingEvidenceJson,
          opposingEvidenceJson: decisionShadows.opposingEvidenceJson,
          constraints_text: decisionShadows.constraintsText,
          expected_outcome: decisionShadows.expectedOutcome,
          actual_outcome: decisionShadows.actualOutcome,
          outcome_variance: decisionShadows.outcomeVariance,
          affectedTeamsJson: decisionShadows.affectedTeamsJson,
          confirmation_status: decisionShadows.confirmationStatus,
          access_level: decisionShadows.accessLevel,
          created_at: decisionShadows.createdAt,
        })
        .from(decisionShadows)
        .innerJoin(documents, eq(decisionShadows.documentId, documents.id))
        .where(inArray(decisionShadows.documentId, allowedIds))
        .orderBy(desc(decisionShadows.createdAt));

      res.json({
        shadows: rows.map((r) => ({
          id: r.id,
          document_id: r.document_id,
          document_title: r.document_title,
          project_name: r.project_name,
          title: r.title,
          selected_option: r.selected_option,
          rejected_alternatives: JSON.parse(r.rejectedAlternativesJson || '[]'),
          original_assumptions: JSON.parse(r.originalAssumptionsJson || '[]'),
          supporting_evidence: JSON.parse(r.supportingEvidenceJson || '[]'),
          opposing_evidence: JSON.parse(r.opposingEvidenceJson || '[]'),
          constraints_text: r.constraints_text,
          expected_outcome: r.expected_outcome,
          actual_outcome: r.actual_outcome,
          outcome_variance: r.outcome_variance,
          affected_teams: JSON.parse(r.affectedTeamsJson || '[]'),
          confirmation_status: r.confirmation_status,
          access_level: user.role === 'BOSS' ? r.access_level : 'PUBLIC',
          created_at: r.created_at,
        })),
      });
    } catch (err) {
      console.error('Failed to list shadows:', err);
      res.status(500).json({ error: 'Unable to load decision shadows' });
    }
  });

  app.post('/api/shadows/:id/confirm', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb
        .select()
        .from(decisionShadows)
        .where(eq(decisionShadows.id, String(req.params.id)))
        .limit(1);
      const shadow = rows[0];
      if (!shadow || !allowedSet.has(shadow.documentId)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      await pgDb
        .update(decisionShadows)
        .set({ confirmationStatus: 'confirmed', confirmedBy: user.id })
        .where(eq(decisionShadows.id, shadow.id));
      res.json({ ok: true, confirmation_status: 'confirmed' });
    } catch (err) {
      console.error('Failed to confirm shadow:', err);
      res.status(500).json({ error: 'Unable to confirm decision shadow' });
    }
  });

  app.patch('/api/shadows/:id/outcome', async (req, res) => {
    try {
      const user = req.user!;
      const { actualOutcome } = (req.body || {}) as { actualOutcome?: string };
      if (!actualOutcome || !actualOutcome.trim()) {
        res.status(400).json({ error: 'Actual outcome is required' });
        return;
      }
      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb
        .select()
        .from(decisionShadows)
        .where(eq(decisionShadows.id, String(req.params.id)))
        .limit(1);
      const shadow = rows[0];
      if (!shadow || !allowedSet.has(shadow.documentId)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const variance = `Expected: ${shadow.expectedOutcome || 'Not specified'} | Actual: ${actualOutcome.trim()}`;
      await pgDb
        .update(decisionShadows)
        .set({ actualOutcome: actualOutcome.trim(), outcomeVariance: variance })
        .where(eq(decisionShadows.id, shadow.id));
      res.json({ ok: true, actual_outcome: actualOutcome.trim(), outcome_variance: variance });
    } catch (err) {
      console.error('Failed to update shadow outcome:', err);
      res.status(500).json({ error: 'Unable to update outcome' });
    }
  });

  // --- DECISION RESURRECTION ---

  app.get('/api/resurrections', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb
        .select({
          id: resurrectionAlerts.id,
          shadow_id: resurrectionAlerts.shadowId,
          shadow_document_id: decisionShadows.documentId,
          trigger_document_id: resurrectionAlerts.triggerDocumentId,
          trigger_title: documents.title,
          original_decision: resurrectionAlerts.originalDecision,
          rejected_option: resurrectionAlerts.rejectedOption,
          rejection_reason: resurrectionAlerts.rejectionReason,
          changedAssumptionsJson: resurrectionAlerts.changedAssumptionsJson,
          evidence_quote: resurrectionAlerts.evidenceQuote,
          affected_project: resurrectionAlerts.affectedProject,
          recommendation: resurrectionAlerts.recommendation,
          status: resurrectionAlerts.status,
          correction_note: resurrectionAlerts.correctionNote,
          access_level: resurrectionAlerts.accessLevel,
          created_at: resurrectionAlerts.createdAt,
        })
        .from(resurrectionAlerts)
        .innerJoin(documents, eq(resurrectionAlerts.triggerDocumentId, documents.id))
        .innerJoin(decisionShadows, eq(resurrectionAlerts.shadowId, decisionShadows.id))
        .orderBy(desc(resurrectionAlerts.createdAt));

      const visible = rows
        .filter((r) => allowedSet.has(r.trigger_document_id) && allowedSet.has(r.shadow_document_id))
        .map((r) => ({
          id: r.id,
          shadow_id: r.shadow_id,
          shadow_document_id: r.shadow_document_id,
          trigger_document_id: r.trigger_document_id,
          trigger_title: r.trigger_title,
          original_decision: r.original_decision,
          rejected_option: r.rejected_option,
          rejection_reason: r.rejection_reason,
          changed_assumptions: JSON.parse(r.changedAssumptionsJson || '[]'),
          evidence_quote: r.evidence_quote,
          affected_project: r.affected_project,
          recommendation: r.recommendation,
          status: r.status,
          correction_note: r.correction_note,
          access_level: user.role === 'BOSS' ? r.access_level : 'PUBLIC',
          created_at: r.created_at,
        }));

      res.json({ resurrections: visible });
    } catch (err) {
      console.error('Failed to list resurrections:', err);
      res.status(500).json({ error: 'Unable to load resurrections' });
    }
  });

  app.post('/api/resurrections/:id/action', async (req, res) => {
    try {
      const user = req.user!;
      const { action, correctionNote } = (req.body || {}) as {
        action?: string;
        correctionNote?: string;
      };
      if (!action || !['reopened', 'saved', 'dismissed', 'corrected'].includes(action)) {
        res.status(400).json({ error: 'Invalid action' });
        return;
      }

      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb
        .select({
          id: resurrectionAlerts.id,
          shadowId: resurrectionAlerts.shadowId,
          triggerDocumentId: resurrectionAlerts.triggerDocumentId,
          shadowDocumentId: decisionShadows.documentId,
        })
        .from(resurrectionAlerts)
        .innerJoin(decisionShadows, eq(resurrectionAlerts.shadowId, decisionShadows.id))
        .where(eq(resurrectionAlerts.id, String(req.params.id)))
        .limit(1);

      const alert = rows[0];
      if (!alert || !allowedSet.has(alert.triggerDocumentId) || !allowedSet.has(alert.shadowDocumentId)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      await pgDb
        .update(resurrectionAlerts)
        .set({ status: action, correctionNote: correctionNote || null })
        .where(eq(resurrectionAlerts.id, alert.id));

      if (action === 'reopened') {
        await pgDb
          .update(decisionShadows)
          .set({ confirmationStatus: 'reopened' })
          .where(eq(decisionShadows.id, alert.shadowId));
      }

      res.json({ ok: true, status: action });
    } catch (err) {
      console.error('Failed to act on resurrection:', err);
      res.status(500).json({ error: 'Unable to update resurrection alert' });
    }
  });

  // --- SEARCH & ASK NEXUS ---

  app.get('/api/search', async (req, res) => {
    try {
      const user = req.user!;
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.json({ results: [], includes_vault_content: false });
        return;
      }

      const { results, includesVault } = await retrieveRelevantChunksPg(user, q, 10);
      if (user.role === 'BOSS' && includesVault) {
        await writePgAuditLog({
          actorUserId: user.id,
          actorRole: 'BOSS',
          action: 'VAULT_SEARCH_HIT',
          detail: `Search "${q.slice(0, 80)}" matched Hidden Vault document(s)`,
        });
      }

      res.json({
        results: results.map((r) => ({
          ...r,
          access_level: user.role === 'BOSS' ? r.access_level : 'PUBLIC',
        })),
        includes_vault_content: user.role === 'BOSS' ? includesVault : false,
      });
    } catch (err) {
      console.error('Search error:', err);
      res.status(500).json({ error: 'Unable to search memory right now' });
    }
  });

  app.post('/api/ask', async (req, res) => {
    const user = req.user!;
    const { question } = (req.body || {}) as { question?: string };
    if (!question || !String(question).trim()) {
      res.status(400).json({ error: 'Question is required' });
      return;
    }
    try {
      const response = await askNexusPg(user, String(question).trim(), { useAi: opts.useAi });
      if (user.role === 'BOSS' && response.includes_vault_content) {
        await writePgAuditLog({
          actorUserId: user.id,
          actorRole: 'BOSS',
          action: 'VAULT_AI_ANSWER_HIT',
          detail: 'Ask NeXus query synthesized Hidden Vault content',
        });
      }
      res.json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate answer';
      res.status(502).json({ error: msg });
    }
  });

  // --- PREMORTEM, MEMORY DEBT, CONTRADICTIONS, KNOWLEDGE GRAPH, NOTIFICATIONS ---

  app.post('/api/premortem', async (req, res) => {
    const user = req.user!;
    const { title, proposalText, proposedTeams } = (req.body || {}) as {
      title?: string;
      proposalText?: string;
      proposedTeams?: string[];
    };
    if (!title || !proposalText) {
      res.status(400).json({ error: 'Proposal title and description are required' });
      return;
    }
    try {
      const report = await generatePremortemPg(
        user,
        {
          title,
          proposalText,
          proposedTeams: Array.isArray(proposedTeams) ? proposedTeams : [],
        },
        { useAi: opts.useAi }
      );
      if (user.role === 'BOSS' && report.includes_vault_content) {
        await writePgAuditLog({
          actorUserId: user.id,
          actorRole: 'BOSS',
          action: 'VAULT_PREMORTEM_HIT',
          detail: `Premortem "${title.slice(0, 80)}" included Hidden Vault context`,
        });
      }
      res.json(report);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to run premortem';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/memory-debt', async (req, res) => {
    try {
      const items = await computeMemoryDebtPg(req.user!);
      res.json({ items });
    } catch (err) {
      console.error('Memory debt error:', err);
      res.status(500).json({ error: 'Unable to calculate memory debt' });
    }
  });

  app.get('/api/contradictions', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const allowedIds = Array.from(allowedSet);
      const docTitles = new Map<string, string>();
      if (allowedIds.length > 0) {
        const docRows = await pgDb
          .select({ id: documents.id, title: documents.title })
          .from(documents)
          .where(inArray(documents.id, allowedIds));
        for (const d of docRows) docTitles.set(d.id, d.title);
      }

      const rows = await pgDb.select().from(contradictions).orderBy(desc(contradictions.createdAt));
      const visible = rows
        .filter((c) => allowedSet.has(c.docAId) && allowedSet.has(c.docBId))
        .map((c) => ({
          id: c.id,
          doc_a_id: c.docAId,
          doc_b_id: c.docBId,
          title_a: docTitles.get(c.docAId) || 'Document A',
          title_b: docTitles.get(c.docBId) || 'Document B',
          topic: c.topic,
          claim_a: c.claimA,
          claim_b: c.claimB,
          severity: c.severity,
          status: c.status,
          created_at: c.createdAt,
        }));

      res.json({ contradictions: visible });
    } catch (err) {
      console.error('Contradictions error:', err);
      res.status(500).json({ error: 'Unable to load contradictions' });
    }
  });

  app.post('/api/contradictions/:id/resolve', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb
        .select()
        .from(contradictions)
        .where(eq(contradictions.id, String(req.params.id)))
        .limit(1);
      const row = rows[0];
      if (!row || !allowedSet.has(row.docAId) || !allowedSet.has(row.docBId)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      await pgDb.update(contradictions).set({ status: 'resolved' }).where(eq(contradictions.id, row.id));
      res.json({ ok: true });
    } catch (err) {
      console.error('Resolve contradiction error:', err);
      res.status(500).json({ error: 'Unable to resolve contradiction' });
    }
  });

  app.get('/api/graph', async (req, res) => {
    try {
      const graph = await buildKnowledgeGraphPg(req.user!);
      res.json(graph);
    } catch (err) {
      console.error('Graph error:', err);
      res.status(500).json({ error: 'Unable to build knowledge graph' });
    }
  });

  app.get('/api/notifications', async (req, res) => {
    try {
      const user = req.user!;
      const allowedSet = await getAccessibleDocIds(user);
      const rows = await pgDb.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(60);
      const visible = rows
        .filter((n) => {
          if (user.role === 'BOSS') return true;
          if (n.accessLevel === 'PUBLIC') return true;
          return Boolean(n.documentId && allowedSet.has(n.documentId));
        })
        .slice(0, 40)
        .map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          link_type: n.linkType,
          link_id: n.linkId,
          access_level: user.role === 'BOSS' ? n.accessLevel : 'PUBLIC',
          document_id: n.documentId,
          is_read: n.isRead,
          created_at: n.createdAt,
        }));

      res.json({ notifications: visible });
    } catch (err) {
      console.error('Notifications error:', err);
      res.status(500).json({ error: 'Unable to load notifications' });
    }
  });

  app.post('/api/notifications/:id/read', async (req, res) => {
    try {
      const user = req.user!;
      const rows = await pgDb
        .select()
        .from(notifications)
        .where(eq(notifications.id, String(req.params.id)))
        .limit(1);
      const row = rows[0];
      if (!row || (user.role !== 'BOSS' && row.accessLevel === 'VAULT')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      await pgDb.update(notifications).set({ isRead: 1 }).where(eq(notifications.id, row.id));
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark notification read error:', err);
      res.status(500).json({ error: 'Unable to mark notification read' });
    }
  });

  // --- LIGHTWEIGHT MEMORY-POWERED CRM ---

  app.get('/api/crm/customers', async (req, res) => {
    try {
      const user = req.user!;
      const custRows =
        user.role === 'BOSS'
          ? await pgDb.select().from(customers).orderBy(desc(customers.updatedAt))
          : await pgDb
              .select()
              .from(customers)
              .where(eq(customers.accessLevel, 'PUBLIC'))
              .orderBy(desc(customers.updatedAt));

      const interRows =
        user.role === 'BOSS'
          ? await pgDb.select().from(customerInteractions).orderBy(desc(customerInteractions.createdAt))
          : await pgDb
              .select()
              .from(customerInteractions)
              .where(eq(customerInteractions.accessLevel, 'PUBLIC'))
              .orderBy(desc(customerInteractions.createdAt));

      const byCustomer = new Map<string, Array<Record<string, unknown>>>();
      for (const inter of interRows) {
        const list = byCustomer.get(inter.customerId) || [];
        list.push({
          id: inter.id,
          customer_id: inter.customerId,
          interaction_type: inter.interactionType,
          summary: inter.summary,
          details: inter.details,
          status: inter.status,
          amount_or_ref: inter.amountOrRef,
          handled_by: inter.handledBy,
          source_document_id: inter.sourceDocumentId,
          access_level: user.role === 'BOSS' ? inter.accessLevel : 'PUBLIC',
          created_at: inter.createdAt,
        });
        byCustomer.set(inter.customerId, list);
      }

      res.json({
        customers: custRows.map((r) => ({
          id: r.id,
          name: r.name,
          company_or_segment: r.companyOrSegment,
          contact_info: r.contactInfo,
          business_type: r.businessType,
          preferences: JSON.parse(r.preferencesJson || '[]'),
          requirements: JSON.parse(r.requirementsJson || '[]'),
          pending_complaints: JSON.parse(r.pendingComplaintsJson || '[]'),
          lifetime_orders_summary: r.lifetimeOrdersSummary,
          last_visit_summary: r.lastVisitSummary,
          source_document_id: r.sourceDocumentId,
          access_level: user.role === 'BOSS' ? r.accessLevel : 'PUBLIC',
          updated_at: r.updatedAt,
          interactions: byCustomer.get(r.id) || [],
        })),
      });
    } catch (err) {
      console.error('CRM load error:', err);
      res.status(500).json({ error: 'Unable to load customer memory' });
    }
  });

  app.post('/api/crm/customers', async (req, res) => {
    try {
      const user = req.user!;
      const {
        name,
        companyOrSegment,
        contactInfo,
        businessType,
        preferences,
        requirements,
        pendingComplaints,
        lifetimeOrdersSummary,
        markHidden,
      } = (req.body || {}) as {
        name?: string;
        companyOrSegment?: string;
        contactInfo?: string;
        businessType?: string;
        preferences?: string[];
        requirements?: string[];
        pendingComplaints?: string[];
        lifetimeOrdersSummary?: string;
        markHidden?: boolean;
      };

      if (!name?.trim() || !companyOrSegment?.trim()) {
        res.status(400).json({ error: 'Customer name and company or segment are required' });
        return;
      }

      const accessLevel: AccessLevel = user.role === 'BOSS' && markHidden ? 'VAULT' : 'PUBLIC';
      const prefList = Array.isArray(preferences) ? preferences.map((s) => String(s).trim()).filter(Boolean) : [];
      const reqList = Array.isArray(requirements) ? requirements.map((s) => String(s).trim()).filter(Boolean) : [];
      const compList = Array.isArray(pendingComplaints)
        ? pendingComplaints.map((s) => String(s).trim()).filter(Boolean)
        : [];
      const bType = (businessType || 'Retail Store').trim();
      const contact = (contactInfo || 'Not specified').trim();
      const summary = (lifetimeOrdersSummary || 'New customer record').trim();

      const docContent = [
        `Customer Profile: ${name.trim()} (${companyOrSegment.trim()})`,
        `Business Type: ${bType} | Contact: ${contact}`,
        `Lifetime Summary: ${summary}`,
        `Product Preferences: ${prefList.join('; ') || 'None recorded'}`,
        `Customer Requirements: ${reqList.join('; ') || 'None recorded'}`,
        `Pending Complaints: ${compList.join('; ') || 'None'}`,
      ].join('\n');

      const docId = await indexOperationalDocPg({
        title: `CRM History: ${name.trim()} — ${companyOrSegment.trim()}`,
        projectName: 'Customer Memory CRM',
        docType: 'CRM Record',
        content: docContent,
        accessLevel,
        authorName: user.name,
        createdBy: user.id,
      });

      const id = crypto.randomUUID();
      const now = Date.now();
      await pgDb.insert(customers).values({
        id,
        name: name.trim(),
        companyOrSegment: companyOrSegment.trim(),
        contactInfo: contact,
        businessType: bType,
        preferencesJson: JSON.stringify(prefList),
        requirementsJson: JSON.stringify(reqList),
        pendingComplaintsJson: JSON.stringify(compList),
        lifetimeOrdersSummary: summary,
        lastVisitSummary: 'Customer profile created in NeXus Customer Memory.',
        sourceDocumentId: docId,
        accessLevel,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });

      invalidatePgQueryCache();
      res.status(201).json({ id, source_document_id: docId });
    } catch (err) {
      console.error('Create customer error:', err);
      res.status(500).json({ error: 'Unable to save customer profile' });
    }
  });

  app.post('/api/crm/customers/:id/interactions', async (req, res) => {
    try {
      const user = req.user!;
      const rows = await pgDb
        .select()
        .from(customers)
        .where(eq(customers.id, String(req.params.id)))
        .limit(1);
      const customer = rows[0];

      if (!customer || (user.role !== 'BOSS' && customer.accessLevel === 'VAULT')) {
        if (customer && user.role !== 'BOSS') {
          await writePgAuditLog({
            actorUserId: user.id,
            actorRole: user.role,
            action: 'VAULT_PROBE_BLOCKED',
            targetType: 'customer',
            targetId: String(req.params.id),
          });
        }
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const { interactionType, summary, details, status, amountOrRef } = (req.body || {}) as {
        interactionType?: 'purchase' | 'requirement' | 'preference' | 'complaint' | 'support';
        summary?: string;
        details?: string;
        status?: 'open' | 'pending' | 'resolved';
        amountOrRef?: string;
      };

      const validTypes = new Set(['purchase', 'requirement', 'preference', 'complaint', 'support']);
      const validStatuses = new Set(['open', 'pending', 'resolved']);
      if (!interactionType || !validTypes.has(interactionType) || !summary?.trim() || !details?.trim()) {
        res.status(400).json({ error: 'Valid interaction type, summary, and details are required' });
        return;
      }

      const cleanStatus =
        status && validStatuses.has(status) ? status : interactionType === 'complaint' ? 'pending' : 'resolved';
      const now = Date.now();
      const interId = crypto.randomUUID();

      await pgDb.insert(customerInteractions).values({
        id: interId,
        customerId: customer.id,
        interactionType,
        summary: summary.trim(),
        details: details.trim(),
        status: cleanStatus,
        amountOrRef: amountOrRef?.trim() || null,
        handledBy: user.name,
        sourceDocumentId: customer.sourceDocumentId,
        accessLevel: customer.accessLevel,
        createdAt: now,
      });

      const prefs = JSON.parse(customer.preferencesJson || '[]') as string[];
      const reqs = JSON.parse(customer.requirementsJson || '[]') as string[];
      const comps = JSON.parse(customer.pendingComplaintsJson || '[]') as string[];

      if (interactionType === 'preference' && !prefs.includes(summary.trim())) prefs.unshift(summary.trim());
      if (interactionType === 'requirement' && !reqs.includes(summary.trim())) reqs.unshift(summary.trim());
      if (interactionType === 'complaint' && cleanStatus !== 'resolved' && !comps.includes(summary.trim())) {
        comps.unshift(summary.trim());
      }

      await pgDb
        .update(customers)
        .set({
          preferencesJson: JSON.stringify(prefs),
          requirementsJson: JSON.stringify(reqs),
          pendingComplaintsJson: JSON.stringify(comps),
          lastVisitSummary: `${summary.trim()} (${interactionType})`,
          updatedAt: now,
        })
        .where(eq(customers.id, customer.id));

      if (customer.sourceDocumentId) {
        const docRows = await pgDb
          .select()
          .from(documents)
          .where(eq(documents.id, customer.sourceDocumentId))
          .limit(1);
        const doc = docRows[0];
        if (doc) {
          const line = `\n- [${interactionType.toUpperCase()} · ${cleanStatus}] ${summary.trim()}${amountOrRef ? ` (${amountOrRef.trim()})` : ''}: ${details.trim()} (Logged by ${user.name})`;
          const updatedContent = `${doc.content}${line}`;
          await pgDb
            .update(documents)
            .set({ content: updatedContent, updatedAt: now })
            .where(eq(documents.id, customer.sourceDocumentId));
          await pgDb.delete(chunks).where(eq(chunks.documentId, customer.sourceDocumentId));
          const nextChunks = chunkText(updatedContent);
          if (nextChunks.length > 0) {
            await pgDb.insert(chunks).values(
              nextChunks.map((c, idx) => ({
                id: crypto.randomUUID(),
                documentId: customer.sourceDocumentId!,
                chunkIndex: idx,
                content: c,
                accessLevel: customer.accessLevel,
              }))
            );
          }
        }
      }

      invalidatePgQueryCache();
      res.status(201).json({ id: interId });
    } catch (err) {
      console.error('Log interaction error:', err);
      res.status(500).json({ error: 'Unable to log customer interaction' });
    }
  });

  app.patch('/api/crm/interactions/:id', async (req, res) => {
    try {
      const user = req.user!;
      const rows = await pgDb
        .select()
        .from(customerInteractions)
        .where(eq(customerInteractions.id, String(req.params.id)))
        .limit(1);
      const inter = rows[0];
      if (!inter || (user.role !== 'BOSS' && inter.accessLevel === 'VAULT')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const { status } = (req.body || {}) as { status?: 'open' | 'pending' | 'resolved' };
      if (!status || !['open', 'pending', 'resolved'].includes(status)) {
        res.status(400).json({ error: 'Invalid status' });
        return;
      }

      await pgDb
        .update(customerInteractions)
        .set({ status })
        .where(eq(customerInteractions.id, inter.id));

      if (status === 'resolved') {
        const custRows = await pgDb
          .select()
          .from(customers)
          .where(eq(customers.id, inter.customerId))
          .limit(1);
        const cust = custRows[0];
        if (cust) {
          const nextComps = (JSON.parse(cust.pendingComplaintsJson || '[]') as string[]).filter(
            (c) => !c.toLowerCase().includes(inter.summary.toLowerCase().slice(0, 24))
          );
          await pgDb
            .update(customers)
            .set({ pendingComplaintsJson: JSON.stringify(nextComps), updatedAt: Date.now() })
            .where(eq(customers.id, inter.customerId));
        }
      }

      res.json({ ok: true, status });
    } catch (err) {
      console.error('Update interaction error:', err);
      res.status(500).json({ error: 'Unable to update interaction' });
    }
  });

  // --- EMPLOYEE CONTINUITY & OPERATIONS PLAYBOOKS ---

  app.get('/api/playbooks', async (req, res) => {
    try {
      const user = req.user!;
      const rows =
        user.role === 'BOSS'
          ? await pgDb.select().from(playbooks).orderBy(desc(playbooks.updatedAt))
          : await pgDb
              .select()
              .from(playbooks)
              .where(eq(playbooks.accessLevel, 'PUBLIC'))
              .orderBy(desc(playbooks.updatedAt));

      res.json({
        playbooks: rows.map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          owner_name: r.ownerName,
          owner_status: r.ownerStatus,
          backup_owners: JSON.parse(r.backupOwnersJson || '[]'),
          dependency_risk: r.dependencyRisk,
          summary: r.summary,
          steps: JSON.parse(r.stepsJson || '[]'),
          troubleshooting_tips: JSON.parse(r.troubleshootingTipsJson || '[]'),
          tools_or_vendors: r.toolsOrVendors,
          source_document_id: r.sourceDocumentId,
          access_level: user.role === 'BOSS' ? r.accessLevel : 'PUBLIC',
          updated_at: r.updatedAt,
        })),
      });
    } catch (err) {
      console.error('Playbooks load error:', err);
      res.status(500).json({ error: 'Unable to load playbooks' });
    }
  });

  app.post('/api/playbooks', async (req, res) => {
    try {
      const user = req.user!;
      const {
        title,
        category,
        ownerName,
        ownerStatus,
        backupOwners,
        summary,
        steps,
        troubleshootingTips,
        toolsOrVendors,
      } = (req.body || {}) as {
        title?: string;
        category?: 'Equipment' | 'Customer Handling' | 'Inventory' | 'Recurring Problems';
        ownerName?: string;
        ownerStatus?: 'Active' | 'Transitioning' | 'Departed';
        backupOwners?: string[];
        summary?: string;
        steps?: string[];
        troubleshootingTips?: string[];
        toolsOrVendors?: string;
      };

      const validCategories = new Set(['Equipment', 'Customer Handling', 'Inventory', 'Recurring Problems']);
      const validOwnerStatuses = new Set(['Active', 'Transitioning', 'Departed']);
      if (!title?.trim() || !summary?.trim() || !category || !validCategories.has(category)) {
        res.status(400).json({ error: 'Title, valid category, and summary are required' });
        return;
      }

      const cleanOwner = (ownerName || user.name).trim();
      const cleanStatus = ownerStatus && validOwnerStatuses.has(ownerStatus) ? ownerStatus : 'Active';
      const cleanBackups = Array.isArray(backupOwners)
        ? backupOwners.map((b) => String(b).trim()).filter(Boolean)
        : [];
      const cleanSteps = Array.isArray(steps) ? steps.map((s) => String(s).trim()).filter(Boolean) : [];
      const cleanTips = Array.isArray(troubleshootingTips)
        ? troubleshootingTips.map((t) => String(t).trim()).filter(Boolean)
        : [];
      const dependencyRisk: 'Low' | 'Medium' | 'High' =
        cleanStatus !== 'Active' || cleanBackups.length === 0
          ? 'High'
          : cleanBackups.length === 1
            ? 'Medium'
            : 'Low';

      const pbContent = [
        `Operations Playbook: ${title.trim()} (${category})`,
        `Knowledge Owner: ${cleanOwner} (${cleanStatus}) | Backup Owners: ${cleanBackups.join(', ') || 'None'} | Dependency Risk: ${dependencyRisk}`,
        `Summary: ${summary.trim()}`,
        'Step-by-Step Procedure:',
        ...cleanSteps.map((s, i) => `${i + 1}. ${s}`),
        'Troubleshooting & Experience Tips:',
        ...cleanTips.map((t) => `- ${t}`),
        `Tools & Vendors: ${(toolsOrVendors || 'General operations').trim()}`,
      ].join('\n');

      const docId = await indexOperationalDocPg({
        title: `Playbook: ${title.trim()}`,
        projectName: 'Operations Continuity',
        docType: 'Operations Playbook',
        content: pbContent,
        accessLevel: 'PUBLIC',
        authorName: cleanOwner,
        createdBy: user.id,
      });

      const id = crypto.randomUUID();
      const now = Date.now();
      await pgDb.insert(playbooks).values({
        id,
        title: title.trim(),
        category,
        ownerName: cleanOwner,
        ownerStatus: cleanStatus,
        backupOwnersJson: JSON.stringify(cleanBackups),
        dependencyRisk,
        summary: summary.trim(),
        stepsJson: JSON.stringify(cleanSteps),
        troubleshootingTipsJson: JSON.stringify(cleanTips),
        toolsOrVendors: (toolsOrVendors || '').trim(),
        sourceDocumentId: docId,
        accessLevel: 'PUBLIC',
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });

      invalidatePgQueryCache();
      res.status(201).json({ id, source_document_id: docId, dependency_risk: dependencyRisk });
    } catch (err) {
      console.error('Create playbook error:', err);
      res.status(500).json({ error: 'Unable to save playbook' });
    }
  });

  app.patch('/api/playbooks/:id', async (req, res) => {
    try {
      const user = req.user!;
      const rows = await pgDb
        .select()
        .from(playbooks)
        .where(eq(playbooks.id, String(req.params.id)))
        .limit(1);
      const pb = rows[0];
      if (!pb || (user.role !== 'BOSS' && pb.accessLevel === 'VAULT')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const { addBackupOwner, ownerStatus } = (req.body || {}) as {
        addBackupOwner?: string;
        ownerStatus?: 'Active' | 'Transitioning' | 'Departed';
      };

      const backups = JSON.parse(pb.backupOwnersJson || '[]') as string[];
      if (addBackupOwner?.trim() && !backups.includes(addBackupOwner.trim())) {
        backups.push(addBackupOwner.trim());
      }
      const nextStatus =
        ownerStatus && ['Active', 'Transitioning', 'Departed'].includes(ownerStatus)
          ? ownerStatus
          : pb.ownerStatus;
      const nextRisk: 'Low' | 'Medium' | 'High' =
        backups.length === 0 ? 'High' : nextStatus !== 'Active' && backups.length < 2 ? 'Medium' : 'Low';

      await pgDb
        .update(playbooks)
        .set({
          ownerStatus: nextStatus,
          backupOwnersJson: JSON.stringify(backups),
          dependencyRisk: nextRisk,
          updatedAt: Date.now(),
        })
        .where(eq(playbooks.id, pb.id));

      res.json({ ok: true, owner_status: nextStatus, backup_owners: backups, dependency_risk: nextRisk });
    } catch (err) {
      console.error('Update playbook error:', err);
      res.status(500).json({ error: 'Unable to update playbook' });
    }
  });

  // --- VOICE NOTES & REMINDERS ---

  app.get('/api/voice-notes', async (req, res) => {
    try {
      const user = req.user!;
      const notes =
        user.role === 'BOSS'
          ? await pgDb.select().from(voiceNotes).orderBy(desc(voiceNotes.createdAt))
          : await pgDb
              .select()
              .from(voiceNotes)
              .where(eq(voiceNotes.accessLevel, 'PUBLIC'))
              .orderBy(desc(voiceNotes.createdAt));

      const remRows =
        user.role === 'BOSS'
          ? await pgDb.select().from(reminders).orderBy(asc(reminders.status), desc(reminders.createdAt))
          : await pgDb
              .select()
              .from(reminders)
              .where(eq(reminders.accessLevel, 'PUBLIC'))
              .orderBy(asc(reminders.status), desc(reminders.createdAt));

      res.json({
        voiceNotes: notes.map((n) => ({
          id: n.id,
          title: n.title,
          transcript: n.transcript,
          category: n.category,
          extracted_entities: JSON.parse(n.extractedEntitiesJson || '[]'),
          extracted_summary: n.extractedSummary,
          key_context: n.keyContext,
          source_document_id: n.sourceDocumentId,
          access_level: user.role === 'BOSS' ? n.accessLevel : 'PUBLIC',
          recorded_by: n.recordedBy,
          created_at: n.createdAt,
        })),
        reminders: remRows.map((r) => ({
          id: r.id,
          title: r.title,
          detail: r.detail,
          due_label: r.dueLabel,
          priority: r.priority,
          status: r.status,
          linked_voice_note_id: r.linkedVoiceNoteId,
          source_document_id: r.sourceDocumentId,
          access_level: user.role === 'BOSS' ? r.accessLevel : 'PUBLIC',
          created_at: r.createdAt,
        })),
      });
    } catch (err) {
      console.error('Voice notes load error:', err);
      res.status(500).json({ error: 'Unable to load voice notes' });
    }
  });

  app.post('/api/voice-notes/transcribe', async (req, res) => {
    const { audioBase64, mimeType } = (req.body || {}) as {
      audioBase64?: string;
      mimeType?: string;
    };
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio recording data is required' });
      return;
    }

    const baseMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
      res.status(400).json({ error: `Unsupported audio format: ${baseMime}` });
      return;
    }

    if (!hasConfiguredGeminiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server for audio transcription. Check Settings > Secrets.',
      });
      return;
    }

    try {
      const transcript = await transcribeAudioWithGemini({
        base64Audio: audioBase64,
        mimeType: baseMime,
      });
      res.json({ transcript });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to transcribe audio recording',
      });
    }
  });

  app.post('/api/voice-notes', async (req, res) => {
    try {
      const user = req.user!;
      const { transcript, markHidden, forceReminder } = (req.body || {}) as {
        transcript?: string;
        markHidden?: boolean;
        forceReminder?: boolean;
      };

      if (!transcript || !transcript.trim()) {
        res.status(400).json({ error: 'Voice note transcript is required' });
        return;
      }

      const cleanTranscript = transcript.trim();
      const accessLevel: AccessLevel = user.role === 'BOSS' && markHidden ? 'VAULT' : 'PUBLIC';

      let extracted: ExtractedVoiceNoteData;
      if (opts.useAi !== false && hasConfiguredGeminiKey()) {
        try {
          extracted = await extractVoiceNoteMemoryWithGemini(cleanTranscript);
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Unable to extract structured memory from voice note',
          });
          return;
        }
      } else {
        const mentionsPrice = /price|cost|increas|rate|supplier|vendor|quote/i.test(cleanTranscript);
        const mentionsTask = /find|remind|check|call|order|follow up|compare|schedule|need to/i.test(cleanTranscript);
        extracted = {
          title: mentionsPrice ? 'Supplier & Pricing Voice Update' : 'Operations Voice Memory Note',
          category: mentionsPrice ? 'Supplier & Pricing' : 'Operations & Workflow',
          summary: cleanTranscript.slice(0, 180),
          keyContext: mentionsPrice
            ? 'Supplier price change or sourcing context captured via voice note'
            : 'Operational update captured via voice note',
          entities: mentionsPrice ? [{ type: 'Topic', value: 'Supplier / Price Change' }] : [],
          suggestedTask: {
            shouldCreate: mentionsTask || Boolean(forceReminder),
            title: mentionsTask ? cleanTranscript.slice(0, 80) : 'Follow up on voice note',
            detail: cleanTranscript,
            dueLabel: /next month/i.test(cleanTranscript) ? 'Before next month' : 'Upcoming',
            priority: mentionsPrice ? 'High' : 'Medium',
          },
        };
      }

      const entityLines = extracted.entities.map((e) => `- ${e.type}: ${e.value}`).join('\n');
      const docContent = [
        `Voice Note (${extracted.category}) — Recorded by ${user.name}`,
        `Transcript: "${cleanTranscript}"`,
        `Summary: ${extracted.summary}`,
        `Key Business Context: ${extracted.keyContext}`,
        entityLines ? `Extracted Details:\n${entityLines}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const docId = await indexOperationalDocPg({
        title: `Voice Note: ${extracted.title}`,
        projectName: extracted.category,
        docType: 'Voice Note',
        content: docContent,
        accessLevel,
        authorName: user.name,
        createdBy: user.id,
      });

      const noteId = crypto.randomUUID();
      const now = Date.now();
      await pgDb.insert(voiceNotes).values({
        id: noteId,
        title: extracted.title,
        transcript: cleanTranscript,
        category: extracted.category,
        extractedEntitiesJson: JSON.stringify(extracted.entities),
        extractedSummary: extracted.summary,
        keyContext: extracted.keyContext,
        sourceDocumentId: docId,
        accessLevel,
        recordedBy: user.name,
        createdBy: user.id,
        createdAt: now,
      });

      let createdReminder = null;
      if (extracted.suggestedTask.shouldCreate || forceReminder) {
        const remId = crypto.randomUUID();
        const remTitle = extracted.suggestedTask.title || `Follow up: ${extracted.title}`;
        const remDetail = extracted.suggestedTask.detail || extracted.summary;
        await pgDb.insert(reminders).values({
          id: remId,
          title: remTitle,
          detail: remDetail,
          dueLabel: extracted.suggestedTask.dueLabel || 'Upcoming',
          priority: extracted.suggestedTask.priority || 'Medium',
          status: 'open',
          linkedVoiceNoteId: noteId,
          sourceDocumentId: docId,
          accessLevel,
          createdBy: user.id,
          createdAt: now,
        });
        createdReminder = {
          id: remId,
          title: remTitle,
          detail: remDetail,
          due_label: extracted.suggestedTask.dueLabel || 'Upcoming',
          priority: extracted.suggestedTask.priority || 'Medium',
          status: 'open',
        };
      }

      const resurrections = await detectResurrectionsForDocumentPg(user, {
        id: docId,
        title: `Voice Note: ${extracted.title}`,
        content: docContent,
        access_level: accessLevel,
      });

      invalidatePgQueryCache();

      res.status(201).json({
        voiceNote: {
          id: noteId,
          title: extracted.title,
          transcript: cleanTranscript,
          category: extracted.category,
          extracted_entities: extracted.entities,
          extracted_summary: extracted.summary,
          key_context: extracted.keyContext,
          source_document_id: docId,
          access_level: user.role === 'BOSS' ? accessLevel : 'PUBLIC',
          recorded_by: user.name,
          created_at: now,
        },
        reminder: createdReminder,
        resurrections,
      });
    } catch (err) {
      console.error('Save voice note error:', err);
      res.status(500).json({ error: 'Unable to save voice note' });
    }
  });

  app.patch('/api/reminders/:id', async (req, res) => {
    try {
      const user = req.user!;
      const rows = await pgDb
        .select()
        .from(reminders)
        .where(eq(reminders.id, String(req.params.id)))
        .limit(1);
      const rem = rows[0];
      if (!rem || (user.role !== 'BOSS' && rem.accessLevel === 'VAULT')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const { status } = (req.body || {}) as { status?: 'open' | 'done' };
      if (!status || !['open', 'done'].includes(status)) {
        res.status(400).json({ error: 'Invalid status' });
        return;
      }

      await pgDb.update(reminders).set({ status }).where(eq(reminders.id, rem.id));
      res.json({ ok: true, status });
    } catch (err) {
      console.error('Update reminder error:', err);
      res.status(500).json({ error: 'Unable to update reminder' });
    }
  });

  // --- BOSS-ONLY HIDDEN VAULT MANAGEMENT ---

  app.post('/api/vault/unlock', requirePgBossOrNotFound(), async (req, res) => {
    try {
      const user = req.user!;
      const { totpCode, password, confirmGoogleSession } = (req.body || {}) as {
        totpCode?: string;
        password?: string;
        confirmGoogleSession?: boolean;
      };
      const rows = await pgDb.select().from(users).where(eq(users.id, user.id)).limit(1);
      const boss = rows[0];
      if (!boss) {
        res.status(401).json({ error: 'Invalid account' });
        return;
      }

      const isFirebaseOwner = user.sessionId.startsWith('firebase:') && Boolean(confirmGoogleSession);
      const ok =
        isFirebaseOwner ||
        (totpCode && boss.totpEnabled && verifyTotp(boss.totpSecret, totpCode)) ||
        (password && boss.passwordHash !== 'FIREBASE_OAUTH_MANAGED' && verifyPassword(password, boss.passwordHash));

      if (!ok) {
        await writePgAuditLog({ actorUserId: user.id, actorRole: 'BOSS', action: 'VAULT_UNLOCK_FAILED' });
        res.status(401).json({ error: 'Invalid verification credentials' });
        return;
      }

      const until = Date.now() + VAULT_UNLOCK_MS;
      await pgDb.update(users).set({ vaultUnlockedUntil: until }).where(eq(users.id, user.id));
      if (!user.sessionId.startsWith('firebase:')) {
        await pgDb.update(sessions).set({ vaultUnlockedUntil: until }).where(eq(sessions.id, user.sessionId));
      }
      await writePgAuditLog({ actorUserId: user.id, actorRole: 'BOSS', action: 'VAULT_UNLOCKED' });
      res.json({ unlocked: true, expiresAt: until });
    } catch (err) {
      console.error('Vault unlock error:', err);
      res.status(500).json({ error: 'Unable to unlock vault right now' });
    }
  });

  app.get('/api/vault/folders', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const [folders, files, publicDocs, employees, rawGrants] = await Promise.all([
        pgDb.select().from(vaultFolders).orderBy(desc(vaultFolders.createdAt)),
        pgDb
          .select({
            id: documents.id,
            title: documents.title,
            project_name: documents.projectName,
            doc_type: documents.docType,
            vault_folder_id: documents.vaultFolderId,
            created_at: documents.createdAt,
          })
          .from(documents)
          .where(eq(documents.accessLevel, 'VAULT'))
          .orderBy(desc(documents.createdAt)),
        pgDb
          .select({
            id: documents.id,
            title: documents.title,
            project_name: documents.projectName,
          })
          .from(documents)
          .where(eq(documents.accessLevel, 'PUBLIC'))
          .orderBy(desc(documents.createdAt)),
        pgDb
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(and(eq(users.role, 'EMPLOYEE'), eq(users.isActive, 1)))
          .orderBy(asc(users.name)),
        pgDb
          .select({
            id: documentGrants.id,
            document_id: documentGrants.documentId,
            user_id: documentGrants.userId,
            granted_by: documentGrants.grantedBy,
            created_at: documentGrants.createdAt,
            employee_email: users.email,
            employee_name: users.name,
            document_title: documents.title,
          })
          .from(documentGrants)
          .innerJoin(users, eq(documentGrants.userId, users.id))
          .innerJoin(documents, eq(documentGrants.documentId, documents.id))
          .where(isNull(documentGrants.revokedAt))
          .orderBy(desc(documentGrants.createdAt)),
      ]);

      await writePgAuditLog({ actorUserId: user.id, actorRole: 'BOSS', action: 'VAULT_LIST_VIEWED' });
      res.json({
        folders: folders.map((f) => ({
          id: f.id,
          name: f.name,
          created_by: f.createdBy,
          created_at: f.createdAt,
          updated_at: f.updatedAt,
        })),
        files,
        publicDocs,
        employees,
        grants: rawGrants,
      });
    } catch (err) {
      console.error('Vault folders error:', err);
      res.status(500).json({ error: 'Unable to load Hidden Vault' });
    }
  });

  app.post('/api/vault/folders', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const { name } = (req.body || {}) as { name?: string };
      if (!name || !name.trim()) {
        res.status(400).json({ error: 'Folder name required' });
        return;
      }
      const id = crypto.randomUUID();
      const now = Date.now();
      await pgDb.insert(vaultFolders).values({
        id,
        name: name.trim(),
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'VAULT_FOLDER_CREATED',
        targetType: 'vault_folder',
        targetId: id,
      });
      res.status(201).json({ id, name: name.trim() });
    } catch (err) {
      console.error('Create vault folder error:', err);
      res.status(500).json({ error: 'Unable to create folder' });
    }
  });

  app.patch('/api/vault/folders/:id', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const { name } = (req.body || {}) as { name?: string };
      if (!name || !name.trim()) {
        res.status(400).json({ error: 'Folder name required' });
        return;
      }
      const updated = await pgDb
        .update(vaultFolders)
        .set({ name: name.trim(), updatedAt: Date.now() })
        .where(eq(vaultFolders.id, String(req.params.id)))
        .returning({ id: vaultFolders.id });
      if (updated.length === 0) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'VAULT_FOLDER_RENAMED',
        targetType: 'vault_folder',
        targetId: String(req.params.id),
        detail: name.trim(),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Rename vault folder error:', err);
      res.status(500).json({ error: 'Unable to rename folder' });
    }
  });

  app.delete('/api/vault/folders/:id', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const deleted = await pgDb
        .delete(vaultFolders)
        .where(eq(vaultFolders.id, String(req.params.id)))
        .returning({ id: vaultFolders.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'VAULT_FOLDER_DELETED',
        targetType: 'vault_folder',
        targetId: String(req.params.id),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete vault folder error:', err);
      res.status(500).json({ error: 'Unable to delete folder' });
    }
  });

  app.post('/api/vault/documents/:id/toggle', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const { hidden, vaultFolderId } = (req.body || {}) as { hidden?: boolean; vaultFolderId?: string };
      const docId = String(req.params.id);
      const docRows = await pgDb.select({ id: documents.id }).from(documents).where(eq(documents.id, docId)).limit(1);
      if (docRows.length === 0) {
        res.status(404).json({ error: 'Not found' });
        return;
      }

      const nextLevel: AccessLevel = hidden ? 'VAULT' : 'PUBLIC';
      await pgDb
        .update(documents)
        .set({ accessLevel: nextLevel, vaultFolderId: hidden ? vaultFolderId || null : null, updatedAt: Date.now() })
        .where(eq(documents.id, docId));
      await pgDb.update(chunks).set({ accessLevel: nextLevel }).where(eq(chunks.documentId, docId));
      await pgDb.update(decisionShadows).set({ accessLevel: nextLevel }).where(eq(decisionShadows.documentId, docId));
      invalidatePgQueryCache();

      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: `DOCUMENT_MARKED_${nextLevel}`,
        targetType: 'document',
        targetId: docId,
      });
      res.json({ ok: true, access_level: nextLevel });
    } catch (err) {
      console.error('Toggle vault doc error:', err);
      res.status(500).json({ error: 'Unable to update document visibility' });
    }
  });

  app.post('/api/vault/grants', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const { documentId, userId } = (req.body || {}) as { documentId?: string; userId?: string };
      if (!documentId || !userId) {
        res.status(400).json({ error: 'Valid vault document and employee required' });
        return;
      }
      const [docRows, empRows] = await Promise.all([
        pgDb
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.id, documentId), eq(documents.accessLevel, 'VAULT')))
          .limit(1),
        pgDb
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, userId), eq(users.role, 'EMPLOYEE')))
          .limit(1),
      ]);
      if (docRows.length === 0 || empRows.length === 0) {
        res.status(400).json({ error: 'Valid vault document and employee required' });
        return;
      }

      await pgDb
        .insert(documentGrants)
        .values({
          id: crypto.randomUUID(),
          documentId,
          userId,
          grantedBy: user.id,
          createdAt: Date.now(),
          revokedAt: null,
        })
        .onConflictDoUpdate({
          target: [documentGrants.documentId, documentGrants.userId],
          set: { revokedAt: null, grantedBy: user.id },
        });

      invalidatePgQueryCache();
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'VAULT_ACCESS_GRANTED',
        targetType: 'document',
        targetId: documentId,
        detail: `Granted to employee ${userId}`,
      });
      res.status(201).json({ ok: true });
    } catch (err) {
      console.error('Grant vault access error:', err);
      res.status(500).json({ error: 'Unable to grant access' });
    }
  });

  app.post('/api/vault/grants/revoke', requirePgBossOrNotFound({ requireVaultUnlock: true }), async (req, res) => {
    try {
      const user = req.user!;
      const { documentId, userId } = (req.body || {}) as { documentId?: string; userId?: string };
      if (!documentId || !userId) {
        res.status(400).json({ error: 'Document and employee required' });
        return;
      }
      await pgDb
        .update(documentGrants)
        .set({ revokedAt: Date.now() })
        .where(and(eq(documentGrants.documentId, documentId), eq(documentGrants.userId, userId)));
      invalidatePgQueryCache();
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'VAULT_ACCESS_REVOKED',
        targetType: 'document',
        targetId: documentId,
        detail: `Revoked from employee ${userId}`,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Revoke vault access error:', err);
      res.status(500).json({ error: 'Unable to revoke access' });
    }
  });

  // --- BOSS-ONLY ADMIN: USERS, INVITES, AUDIT LOG ---

  app.get('/api/admin/users', requireBossAdmin, async (_req, res) => {
    try {
      const rows = await pgDb
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          totp_enabled: users.totpEnabled,
          require_totp_on_login: users.requireTotpOnLogin,
          is_active: users.isActive,
          created_at: users.createdAt,
        })
        .from(users)
        .orderBy(asc(users.createdAt));
      res.json({ users: rows });
    } catch (err) {
      console.error('List users error:', err);
      res.status(500).json({ error: 'Unable to load users' });
    }
  });

  app.post('/api/admin/invites', requireBossAdmin, async (req, res) => {
    try {
      const user = req.user!;
      const { email } = (req.body || {}) as { email?: string };
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email address is required' });
        return;
      }
      const normEmail = String(email).toLowerCase().trim();
      const rawToken = crypto.randomBytes(24).toString('hex');
      const now = Date.now();
      await pgDb.insert(invites).values({
        id: crypto.randomUUID(),
        email: normEmail,
        tokenHash: sha256(rawToken),
        invitedBy: user.id,
        expiresAt: now + 7 * 24 * 60 * 60 * 1000,
        createdAt: now,
      });

      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'EMPLOYEE_INVITE_CREATED',
        detail: normEmail,
      });
      res.status(201).json({ inviteToken: rawToken, email: normEmail });
    } catch (err) {
      console.error('Create invite error:', err);
      res.status(500).json({ error: 'Unable to create invite' });
    }
  });

  app.patch('/api/admin/users/:id/role', requireBossAdmin, async (req, res) => {
    try {
      const user = req.user!;
      const { role } = (req.body || {}) as { role?: Role };
      if (!role || !['BOSS', 'EMPLOYEE'].includes(role)) {
        res.status(400).json({ error: 'Invalid role' });
        return;
      }
      await pgDb.update(users).set({ role }).where(eq(users.id, String(req.params.id)));
      await writePgAuditLog({
        actorUserId: user.id,
        actorRole: 'BOSS',
        action: 'USER_ROLE_UPDATED',
        targetType: 'user',
        targetId: String(req.params.id),
        detail: role,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Update role error:', err);
      res.status(500).json({ error: 'Unable to update user role' });
    }
  });

  app.get('/api/admin/audit-logs', requireBossAdmin, async (_req, res) => {
    try {
      const rows = await pgDb
        .select({
          id: auditLogs.id,
          actor_user_id: auditLogs.actorUserId,
          actor_role: auditLogs.actorRole,
          action: auditLogs.action,
          target_type: auditLogs.targetType,
          target_id: auditLogs.targetId,
          detail: auditLogs.detail,
          created_at: auditLogs.createdAt,
          actor_email: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
      res.json({ logs: rows });
    } catch (err) {
      console.error('Audit log error:', err);
      res.status(500).json({ error: 'Unable to load audit logs' });
    }
  });

  // Catch-all for unknown /api routes returns identical 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`NeXus listening on http://0.0.0.0:${port}`);
  });
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start NeXus server:', err);
    process.exit(1);
  });
}
