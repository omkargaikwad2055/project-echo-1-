import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { pgDb } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';
import { getOrCreateFirebaseUser, writePgAuditLog } from '../db/users.ts';
import { clearSessionCookie, SESSION_COOKIE_NAME, sha256 } from '../../server/auth.ts';
import type { Role } from '../../server/types.ts';

const IDLE_TIMEOUT_MS = Number(process.env.IDLE_TIMEOUT_MINUTES || 30) * 60 * 1000;

export const requirePgAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // 1. Primary Cloud SQL Auth Path: Firebase ID Token via Bearer header
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split('Bearer ')[1]?.trim();
      if (!token) {
        res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
        return;
      }
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const email = decoded.email;
        if (!email) {
          res.status(401).json({ error: 'Google account email is required', code: 'UNAUTHENTICATED' });
          return;
        }
        const dbUser = await getOrCreateFirebaseUser({
          uid: decoded.uid,
          email,
          name: decoded.name || email.split('@')[0],
        });
        if (!dbUser || !dbUser.isActive) {
          res.status(401).json({ error: 'Account is inactive', code: 'UNAUTHENTICATED' });
          return;
        }
        req.user = {
          id: dbUser.id,
          email: dbUser.email,
          name: dbUser.name,
          role: dbUser.role as Role,
          totpEnabled: Boolean(dbUser.totpEnabled),
          requireTotpOnLogin: Boolean(dbUser.requireTotpOnLogin),
          sessionId: `firebase:${decoded.uid}`,
          vaultUnlockedUntil: Number(dbUser.vaultUnlockedUntil || 0),
        };
        next();
        return;
      } catch (err) {
        console.error('Firebase token verification failed:', err);
        res.status(401).json({ error: 'Unauthorized: Invalid token', code: 'UNAUTHENTICATED' });
        return;
      }
    }

    // 2. Session Cookie Path (for invite-accepted / email-password sessions stored in Cloud SQL)
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
      return;
    }

    const now = Date.now();
    const rows = await pgDb
      .select({
        sessionId: sessions.id,
        vaultUnlockedUntil: sessions.vaultUnlockedUntil,
        expiresAt: sessions.expiresAt,
        lastActivityAt: sessions.lastActivityAt,
        userId: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        isActive: users.isActive,
        totpEnabled: users.totpEnabled,
        requireTotpOnLogin: users.requireTotpOnLogin,
        userVaultUnlockedUntil: users.vaultUnlockedUntil,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, sha256(rawToken)))
      .limit(1);

    const session = rows[0];
    if (!session || !session.isActive) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Invalid session', code: 'UNAUTHENTICATED' });
      return;
    }

    if (session.expiresAt <= now || now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
      await pgDb.delete(sessions).where(eq(sessions.id, session.sessionId));
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired due to inactivity', code: 'SESSION_EXPIRED' });
      return;
    }

    await pgDb.update(sessions).set({ lastActivityAt: now }).where(eq(sessions.id, session.sessionId));

    req.user = {
      id: session.userId,
      email: session.email,
      name: session.name,
      role: session.role as Role,
      totpEnabled: Boolean(session.totpEnabled),
      requireTotpOnLogin: Boolean(session.requireTotpOnLogin),
      sessionId: session.sessionId,
      vaultUnlockedUntil: Math.max(
        Number(session.vaultUnlockedUntil || 0),
        Number(session.userVaultUnlockedUntil || 0)
      ),
    };
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Authentication service temporarily unavailable' });
  }
};

export function requirePgBossOrNotFound(opts: { requireVaultUnlock?: boolean } = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user || req.user.role !== 'BOSS') {
      if (req.user) {
        await writePgAuditLog({
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'VAULT_PROBE_BLOCKED',
          targetType: 'route',
          targetId: req.originalUrl,
          detail: `Blocked non-boss access to ${req.method} ${req.originalUrl}`,
        });
      }
      res.status(404).json({ error: 'Not found' });
      return;
    }
    if (opts.requireVaultUnlock && req.user.vaultUnlockedUntil < Date.now()) {
      res.status(428).json({
        error: 'Vault re-confirmation required',
        code: 'VAULT_LOCKED',
      });
      return;
    }
    next();
  };
}
