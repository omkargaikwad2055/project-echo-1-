import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import { type EchoDb, writeAuditLog } from './db.ts';
import type { AuthUser, Role } from './types.ts';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const BCRYPT_ROUNDS = 12;
const IDLE_TIMEOUT_MS = Number(process.env.IDLE_TIMEOUT_MINUTES || 30) * 60 * 1000;
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 12) * 60 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
export const VAULT_UNLOCK_MS = 15 * 60 * 1000;
export const SESSION_COOKIE_NAME = 'echo_session';

export function hashPassword(password: string): string {
  if (!password || password.length < 10) {
    throw new Error('Password must be at least 10 characters.');
  }
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

// --- Real RFC 6238 TOTP (HMAC-SHA1, 30s period, 6 digits) ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotpCode(secret: string, timeMs = Date.now(), stepSeconds = 30): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret: string | null | undefined, token: string | undefined, windowSteps = 1): boolean {
  if (!secret || !token) return false;
  const clean = String(token).trim();
  if (!/^\d{6}$/.test(clean)) return false;
  const now = Date.now();
  for (let i = -windowSteps; i <= windowSteps; i++) {
    const expected = computeTotpCode(secret, now + i * 30_000);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

// --- Rate Limiting & Account Lockout ---
export function checkLoginRateLimit(db: EchoDb, rateKey: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const row = db
    .prepare('SELECT * FROM login_rate_limits WHERE key = ?')
    .get(rateKey) as { attempts: number; window_start: number; locked_until: number | null } | undefined;

  if (!row) return { allowed: true };
  if (row.locked_until && row.locked_until > now) {
    return { allowed: false, retryAfterSec: Math.ceil((row.locked_until - now) / 1000) };
  }
  if (now - row.window_start > LOCK_DURATION_MS) {
    db.prepare('DELETE FROM login_rate_limits WHERE key = ?').run(rateKey);
  }
  return { allowed: true };
}

export function recordLoginFailure(db: EchoDb, rateKey: string, userId: string | null = null): void {
  const now = Date.now();
  const row = db
    .prepare('SELECT * FROM login_rate_limits WHERE key = ?')
    .get(rateKey) as { attempts: number; window_start: number } | undefined;

  let attempts = 1;
  let windowStart = now;
  if (row && now - row.window_start <= LOCK_DURATION_MS) {
    attempts = row.attempts + 1;
    windowStart = row.window_start;
  }
  const lockedUntil = attempts >= MAX_LOGIN_FAILURES ? now + LOCK_DURATION_MS : null;

  db.prepare(`
    INSERT INTO login_rate_limits (key, attempts, window_start, locked_until)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, window_start = excluded.window_start, locked_until = excluded.locked_until
  `).run(rateKey, attempts, windowStart, lockedUntil);

  if (userId) {
    const user = db.prepare('SELECT failed_attempts FROM users WHERE id = ?').get(userId) as
      | { failed_attempts: number }
      | undefined;
    const nextFails = (user?.failed_attempts || 0) + 1;
    const userLock = nextFails >= MAX_LOGIN_FAILURES ? now + LOCK_DURATION_MS : null;
    db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
      nextFails,
      userLock,
      userId
    );
  }
}

export function clearLoginFailures(db: EchoDb, rateKey: string, userId: string | null): void {
  db.prepare('DELETE FROM login_rate_limits WHERE key = ?').run(rateKey);
  if (userId) {
    db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(userId);
  }
}

// --- Sessions & Cookies ---
export function createSession(db: EchoDb, userId: string, vaultUnlocked = false): { rawToken: string; sessionId: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, vault_unlocked_until, expires_at, last_activity_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    sha256(rawToken),
    userId,
    vaultUnlocked ? now + VAULT_UNLOCK_MS : null,
    now + SESSION_TTL_MS,
    now,
    now
  );
  return { rawToken, sessionId: id };
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  // Emit HttpOnly, Secure, SameSite=None, Partitioned for full HTTPS iframe preview compatibility
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${rawToken}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function verifyCsrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  // Allow either custom AJAX header or matching Origin against Host/X-Forwarded-Host
  const customHeader = req.get('X-Requested-With');
  if (customHeader === 'ECHO-Client') {
    next();
    return;
  }
  const origin = req.get('Origin');
  const host = req.get('X-Forwarded-Host') || req.get('Host');
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  // Direct non-browser API clients without Origin header (e.g. integration tests) must still have a valid session or auth endpoint
  if (!origin) {
    next();
    return;
  }
  res.status(403).json({ error: 'Cross-site request blocked' });
}

export function requireAuth(db: EchoDb) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
      return;
    }
    const now = Date.now();
    const session = db
      .prepare(`
      SELECT s.*, u.id AS u_id, u.email, u.name, u.role, u.is_active, u.totp_enabled, u.require_totp_on_login
      FROM sessions s
      JOIN users u ON s.user_id = u.id
      WHERE s.token_hash = ?
    `)
      .get(sha256(rawToken)) as
      | {
          id: string;
          u_id: string;
          email: string;
          name: string;
          role: Role;
          is_active: number;
          totp_enabled: number;
          require_totp_on_login: number;
          vault_unlocked_until: number | null;
          expires_at: number;
          last_activity_at: number;
        }
      | undefined;

    if (!session || !session.is_active) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Invalid session', code: 'UNAUTHENTICATED' });
      return;
    }

    if (session.expires_at <= now || now - session.last_activity_at > IDLE_TIMEOUT_MS) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired due to inactivity', code: 'SESSION_EXPIRED' });
      return;
    }

    db.prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ?').run(now, session.id);

    // Role is ALWAYS derived from the server-side DB user record, never from client input.
    req.user = {
      id: session.u_id,
      email: session.email,
      name: session.name,
      role: session.role,
      totpEnabled: Boolean(session.totp_enabled),
      requireTotpOnLogin: Boolean(session.require_totp_on_login),
      sessionId: session.id,
      vaultUnlockedUntil: session.vault_unlocked_until || 0,
    };
    next();
  };
}

/**
 * Existence-Hiding Vault Gate:
 * Non-Boss users receive the exact same 404 Not Found response as any nonexistent path/item.
 */
export function requireBossOrNotFound(db: EchoDb, opts: { requireVaultUnlock?: boolean } = {}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || req.user.role !== 'BOSS') {
      if (req.user) {
        writeAuditLog(db, {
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

export function requireBossAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'BOSS') {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  next();
}
