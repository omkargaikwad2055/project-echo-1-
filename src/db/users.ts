import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { pgDb } from './index.ts';
import { auditLogs, invites, users } from './schema.ts';
import type { Role } from '../../server/types.ts';

export async function getOrCreateFirebaseUser(params: {
  uid: string;
  email: string;
  name?: string | null;
}) {
  const normEmail = params.email.toLowerCase().trim();
  const displayName = (params.name || normEmail.split('@')[0] || 'Member').trim();
  const now = Date.now();

  try {
    // Check if an account with this email already exists (e.g. invited employee or seeded owner)
    const existingByEmail = await pgDb
      .select()
      .from(users)
      .where(eq(users.email, normEmail))
      .limit(1);

    if (existingByEmail[0]) {
      const updated = await pgDb
        .update(users)
        .set({
          uid: params.uid,
          name: existingByEmail[0].name || displayName,
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return updated[0];
    }

    // Check if there is an active employee invite for this email
    const pendingInvite = await pgDb
      .select()
      .from(invites)
      .where(eq(invites.email, normEmail))
      .limit(1);

    // If invited -> EMPLOYEE; otherwise workspace owner signing in with Google -> BOSS
    const assignedRole: Role = pendingInvite[0] && !pendingInvite[0].acceptedAt ? 'EMPLOYEE' : 'BOSS';

    const result = await pgDb
      .insert(users)
      .values({
        id: crypto.randomUUID(),
        uid: params.uid,
        email: normEmail,
        name: displayName,
        passwordHash: 'FIREBASE_OAUTH_MANAGED',
        role: assignedRole,
        totpEnabled: 0,
        requireTotpOnLogin: 0,
        failedAttempts: 0,
        isActive: 1,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normEmail,
          name: displayName,
        },
      })
      .returning();

    if (pendingInvite[0] && !pendingInvite[0].acceptedAt) {
      await pgDb
        .update(invites)
        .set({ acceptedAt: now })
        .where(eq(invites.id, pendingInvite[0].id));
    }

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateFirebaseUser:', error);
    throw new Error('Unable to synchronize user profile. Please try again.', { cause: error });
  }
}

export async function writePgAuditLog(entry: {
  actorUserId?: string | null;
  actorRole?: Role | string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: string | null;
}): Promise<void> {
  try {
    await pgDb.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorUserId: entry.actorUserId ?? null,
      actorRole: entry.actorRole ?? null,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      detail: entry.detail ?? null,
      createdAt: Date.now(),
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
}
