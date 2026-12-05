import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';
import {
  apiFetch,
  ApiError,
  formatDateTime,
  setInMemoryIdToken,
  type NotificationItem,
  type SessionUser,
} from '../lib/api';
import { EchoBadge } from './EchoMotifs';
import {
  Lock,
  FolderPlus,
  Trash2,
  ExternalLink,
  UserPlus,
  ShieldCheck,
  AlertCircle,
  KeyRound,
} from 'lucide-react';

// --- NOTIFICATIONS VIEW (Role-scoped; Employee never sees Vault notifications) ---
export function NotificationsView({
  onOpenDocument,
  onNavigateTab,
}: {
  onOpenDocument: (docId: string) => void;
  onNavigateTab: (tab: string) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => setItems(res.notifications))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load notifications'))
      .finally(() => setLoading(false));
  }, []);

  async function openNotification(n: NotificationItem) {
    if (!n.is_read) {
      await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    }
    if (n.link_type === 'resurrection') {
      onNavigateTab('resurrection');
    } else if (n.document_id) {
      onOpenDocument(n.document_id);
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
          Notifications &amp; Activity
        </h1>
        <p className="text-sm text-[#57544D] dark:text-slate-300">
          Updates triggered by newly uploaded evidence, resurrected decisions, and memory changes you can access.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="echo-card-lg h-36 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="echo-card-lg p-10 text-center text-sm text-[#57544D] dark:text-slate-300">
          No notifications yet.
        </div>
      ) : (
        <div className="echo-card-lg divide-y divide-[#E6E3DA] dark:divide-white/10">
          {items.map((n) => (
            <div key={n.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#78746B] dark:text-slate-400">
                  <span className="font-semibold text-[#141413] dark:text-white text-sm">{n.title}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatDateTime(n.created_at)}</span>
                  {!n.is_read && <EchoBadge variant="awaiting" label="Unread" />}
                </div>
                <p className="text-sm text-[#57544D] dark:text-slate-300">{n.body}</p>
              </div>
              <button
                type="button"
                onClick={() => openNotification(n)}
                className="echo-pill-dark inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap self-start sm:self-center"
              >
                Open
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// --- BOSS-ONLY HIDDEN VAULT VIEW (Protected by Vault Re-Confirmation Gate) ---
interface VaultData {
  folders: Array<{ id: string; name: string; created_at: number }>;
  files: Array<{
    id: string;
    title: string;
    project_name: string | null;
    doc_type: string;
    vault_folder_id: string | null;
    created_at: number;
  }>;
  publicDocs: Array<{ id: string; title: string; project_name: string | null }>;
  employees: Array<{ id: string; name: string; email: string }>;
  grants: Array<{
    id: string;
    document_id: string;
    user_id: string;
    employee_name: string;
    employee_email: string;
    document_title: string;
    created_at: number;
  }>;
}

export function HiddenVaultView({ onOpenDocument }: { onOpenDocument: (docId: string) => void }) {
  const [locked, setLocked] = useState(false);
  const [data, setData] = useState<VaultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockTotp, setUnlockTotp] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  const [newFolderName, setNewFolderName] = useState('');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [moveDocId, setMoveDocId] = useState('');
  const [moveFolderId, setMoveFolderId] = useState('');
  const [grantDocId, setGrantDocId] = useState('');
  const [grantUserId, setGrantUserId] = useState('');

  async function loadVault() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<VaultData>('/api/vault/folders');
      setData(res);
      setLocked(false);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 428 || err.code === 'VAULT_LOCKED')) {
        setLocked(true);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load Hidden Vault');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadVault();
  }, []);

  async function handleUnlockWithGoogle() {
    setUnlockBusy(true);
    setError(null);
    try {
      if (!auth.currentUser) {
        throw new Error('No active Google session found.');
      }
      const freshToken = await auth.currentUser.getIdToken(true);
      setInMemoryIdToken(freshToken);
      await apiFetch('/api/vault/unlock', {
        method: 'POST',
        headers: { Authorization: `Bearer ${freshToken}` },
        body: JSON.stringify({ confirmGoogleSession: true }),
      });
      await loadVault();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google verification failed');
    } finally {
      setUnlockBusy(false);
    }
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlockBusy(true);
    setError(null);
    try {
      await apiFetch('/api/vault/unlock', {
        method: 'POST',
        body: JSON.stringify({
          password: unlockPassword || undefined,
          totpCode: unlockTotp.trim() || undefined,
        }),
      });
      setUnlockPassword('');
      setUnlockTotp('');
      await loadVault();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setUnlockBusy(false);
    }
  }

  async function createFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await apiFetch('/api/vault/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    setNewFolderName('');
    await loadVault();
  }

  async function saveRename(id: string) {
    if (!renameText.trim()) return;
    await apiFetch(`/api/vault/folders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: renameText.trim() }),
    });
    setRenameId(null);
    setRenameText('');
    await loadVault();
  }

  async function deleteFolder(id: string) {
    await apiFetch(`/api/vault/folders/${id}`, { method: 'DELETE' });
    await loadVault();
  }

  async function toggleHidden(docId: string, hidden: boolean, folderId?: string) {
    await apiFetch(`/api/vault/documents/${docId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ hidden, vaultFolderId: folderId || undefined }),
    });
    setMoveDocId('');
    await loadVault();
  }

  async function grantAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!grantDocId || !grantUserId) return;
    await apiFetch('/api/vault/grants', {
      method: 'POST',
      body: JSON.stringify({ documentId: grantDocId, userId: grantUserId }),
    });
    setGrantDocId('');
    setGrantUserId('');
    await loadVault();
  }

  async function revokeAccess(documentId: string, userId: string) {
    await apiFetch('/api/vault/grants/revoke', {
      method: 'POST',
      body: JSON.stringify({ documentId, userId }),
    });
    await loadVault();
  }

  if (loading) {
    return <div className="echo-card-lg h-56 animate-pulse" />;
  }

  if (locked) {
    return (
      <div className="max-w-lg mx-auto pt-6 echo-animate-in">
        <div className="echo-card-lg p-8 space-y-5">
          <div className="space-y-2">
            <EchoBadge variant="vault" label="Boss Re-Confirmation Required" />
            <h1 className="text-2xl font-bold text-[#141413] dark:text-white">Unlock Hidden Vault</h1>
            <p className="text-sm text-[#57544D] dark:text-slate-300">
              Confirm your Boss password or enter a 6-digit RFC 6238 TOTP code to unlock the Hidden Vault for 15
              minutes. Every view, search hit, and grant is recorded in the Boss audit log.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {auth.currentUser && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleUnlockWithGoogle}
                disabled={unlockBusy}
                className="echo-pill-dark w-full py-2.5 px-5 text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4" />
                {unlockBusy ? 'Verifying Google Session...' : 'Verify Google Session & Unlock Vault'}
              </button>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E6E3DA] dark:border-white/10" />
                <span className="shrink-0 mx-3 text-[11px] text-[#78746B] dark:text-neutral-500">
                  or unlock with TOTP / password
                </span>
                <div className="flex-grow border-t border-[#E6E3DA] dark:border-white/10" />
              </div>
            </div>
          )}

          <form onSubmit={handleUnlock} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="vu-totp" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
                6-digit TOTP authenticator code
              </label>
              <input
                id="vu-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={unlockTotp}
                onChange={(e) => setUnlockTotp(e.target.value)}
                placeholder="Optional if confirming via password below"
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="vu-pass" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
                Or re-enter Boss password
              </label>
              <input
                id="vu-pass"
                type="password"
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Boss account password"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={unlockBusy || (!unlockPassword && !unlockTotp.trim())}
              className="echo-pill-dark w-full py-2.5 px-5 text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <KeyRound className="w-4 h-4" />
              {unlockBusy ? 'Verifying...' : 'Confirm & Unlock Vault'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <EchoBadge variant="vault" label="Boss-Only · Existence Hidden From Employees" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">Hidden Vault</h1>
        <p className="text-sm text-[#57544D] dark:text-slate-300">
          Vault items are filtered out before retrieval for employees across search, Ask NeXus, Knowledge Graph,
          Premortem, Memory Debt, counts, and resurrections.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {data && (
        <>
          <section className="echo-card-lg p-6 space-y-4">
            <h2 className="text-base font-bold text-[#141413] dark:text-white">Vault Folders</h2>
            <form onSubmit={createFolder} className="flex gap-2 max-w-md">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New confidential folder name..."
                className="flex-1 px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-full text-[#141413] dark:text-white"
              />
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Create
              </button>
            </form>

            <div className="divide-y divide-[#E6E3DA] dark:divide-white/10">
              {data.folders.map((f) => (
                <div key={f.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  {renameId === f.id ? (
                    <div className="flex items-center gap-2 flex-1 max-w-md">
                      <input
                        type="text"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="flex-1 px-3 py-1.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => saveRename(f.id)}
                        className="echo-pill-dark px-3.5 py-1.5 text-xs"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenameId(null)}
                        className="px-2 py-1.5 text-xs text-[#57544D] dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <span className="font-medium text-[#141413] dark:text-white flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-[#E5352B] dark:text-red-400" />
                      {f.name}
                    </span>
                  )}

                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setRenameId(f.id);
                        setRenameText(f.name);
                      }}
                      className="text-[#141413] dark:text-slate-200 hover:underline"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteFolder(f.id)}
                      className="text-[#E5352B] dark:text-red-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="echo-card-lg p-6 space-y-4">
            <h2 className="text-base font-bold text-[#141413] dark:text-white">
              Hidden Vault Files ({data.files.length})
            </h2>
            <div className="divide-y divide-[#E6E3DA] dark:divide-white/10">
              {data.files.map((file) => (
                <div
                  key={file.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <p className="font-semibold text-[#141413] dark:text-white">{file.title}</p>
                    <p className="text-xs text-[#78746B] dark:text-slate-400">
                      {file.project_name || 'General'} · {file.doc_type}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(file.id)}
                      className="echo-pill-dark inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHidden(file.id, false)}
                      className="text-[#57544D] dark:text-slate-300 hover:underline"
                    >
                      Move to Standard Space
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {data.publicDocs.length > 0 && (
              <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 flex flex-wrap items-center gap-2">
                <select
                  value={moveDocId}
                  onChange={(e) => setMoveDocId(e.target.value)}
                  className="px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white max-w-xs"
                >
                  <option value="">Mark an existing file as Hidden...</option>
                  {data.publicDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <select
                  value={moveFolderId}
                  onChange={(e) => setMoveFolderId(e.target.value)}
                  className="px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white"
                >
                  <option value="">No folder</option>
                  {data.folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!moveDocId}
                  onClick={() => toggleHidden(moveDocId, true, moveFolderId)}
                  className="px-4 py-2 rounded-full bg-[#E5352B] hover:opacity-90 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                >
                  Move to Hidden Vault
                </button>
              </div>
            )}
          </section>

          <section className="echo-card-lg p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#141413] dark:text-white">Named Employee Item Grants</h2>
              <p className="text-xs text-[#57544D] dark:text-slate-300 mt-0.5">
                Default is zero access. Granting a specific item exposes only that document to the named employee
                without revealing the vault itself.
              </p>
            </div>

            <form onSubmit={grantAccess} className="flex flex-wrap items-center gap-2">
              <select
                value={grantDocId}
                onChange={(e) => setGrantDocId(e.target.value)}
                className="px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white max-w-xs"
              >
                <option value="">Select vault document...</option>
                {data.files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
              <select
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                className="px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white"
              >
                <option value="">Select employee...</option>
                {data.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.email})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!grantDocId || !grantUserId}
                className="echo-pill-dark px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
              >
                Grant Access
              </button>
            </form>

            {data.grants.length > 0 && (
              <div className="divide-y divide-[#E6E3DA] dark:divide-white/10 pt-2">
                {data.grants.map((g) => (
                  <div key={g.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-[#141413] dark:text-white">{g.document_title}</span>
                      <span className="text-[#78746B] dark:text-slate-400">
                        {' '}
                        → {g.employee_name} ({g.employee_email})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => revokeAccess(g.document_id, g.user_id)}
                      className="text-[#E5352B] dark:text-red-400 font-medium hover:underline"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// --- SETTINGS & BOSS ADMIN (USERS, INVITES, AUDIT LOG) ---
export function SettingsAdminView({
  user,
  onUserUpdated,
}: {
  user: SessionUser;
  onUserUpdated: (u: SessionUser) => void;
}) {
  const isBoss = user.role === 'BOSS';
  const [users, setUsers] = useState<
    Array<{ id: string; name: string; email: string; role: 'BOSS' | 'EMPLOYEE'; created_at: number }>
  >([]);
  const [logs, setLogs] = useState<
    Array<{
      id: string;
      actor_email: string | null;
      actor_role: string | null;
      action: string;
      detail: string | null;
      target_id: string | null;
      created_at: number;
    }>
  >([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [createdInvite, setCreatedInvite] = useState<{ email: string; token: string } | null>(null);
  const [discoveryFreq, setDiscoveryFreq] = useState<'off' | 'on-demand' | 'daily' | 'weekly'>('on-demand');
  const [error, setError] = useState<string | null>(null);

  async function loadAdmin() {
    if (!isBoss) return;
    try {
      const [uRes, lRes] = await Promise.all([
        apiFetch<{ users: typeof users }>('/api/admin/users'),
        apiFetch<{ logs: typeof logs }>('/api/admin/audit-logs'),
      ]);
      setUsers(uRes.users);
      setLogs(lRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin controls');
    }
  }

  useEffect(() => {
    void loadAdmin();
  }, [isBoss]);

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ inviteToken: string; email: string }>('/api/admin/invites', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim() }),
      });
      setCreatedInvite({ email: res.email, token: res.inviteToken });
      setInviteEmail('');
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invite');
    }
  }

  async function updateRole(userId: string, role: 'BOSS' | 'EMPLOYEE') {
    await apiFetch(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    await loadAdmin();
  }

  async function toggleTotpLoginPolicy() {
    const next = !user.requireTotpOnLogin;
    await apiFetch('/api/auth/settings/totp', {
      method: 'PATCH',
      body: JSON.stringify({ requireTotpOnLogin: next }),
    });
    onUserUpdated({ ...user, requireTotpOnLogin: next });
    await loadAdmin();
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
          {isBoss ? 'Settings, Users & Audit Log' : 'Settings'}
        </h1>
        <p className="text-sm text-[#57544D] dark:text-slate-300">
          Proactive discovery frequency, session security, and account details.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      <section className="echo-card-lg p-6 space-y-5 text-sm">
        <h2 className="text-base font-bold text-[#141413] dark:text-white">Current Session &amp; Discovery Controls</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-[#78746B] dark:text-slate-400">Account Holder</p>
            <p className="font-semibold text-[#141413] dark:text-white">{user.name}</p>
          </div>
          <div>
            <p className="text-xs text-[#78746B] dark:text-slate-400">Email</p>
            <p className="font-medium text-[#141413] dark:text-white">{user.email}</p>
          </div>
          <div>
            <p className="text-xs text-[#78746B] dark:text-slate-400">Server-Verified Role</p>
            <p className="font-mono text-xs font-semibold text-[#141413] dark:text-white mt-0.5">{user.role}</p>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-medium text-[#141413] dark:text-white">Scheduled Discovery Frequency</p>
            <p className="text-xs text-[#57544D] dark:text-slate-400">
              Scheduled checks are opt-in and off by default. On-demand checks run when you upload a source.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full self-start sm:self-auto">
            {(['off', 'on-demand', 'daily', 'weekly'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setDiscoveryFreq(f)}
                className={`px-3 py-1 text-xs font-medium rounded-full capitalize whitespace-nowrap ${
                  discoveryFreq === f
                    ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                    : 'text-[#57544D] dark:text-neutral-400'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {isBoss && (
          <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-medium text-[#141413] dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Require RFC 6238 TOTP 2FA on every Boss sign-in
              </p>
              <p className="text-xs text-[#57544D] dark:text-slate-400 mt-0.5">
                Hidden Vault always requires Boss re-confirmation. Enable this to also require a 6-digit TOTP code at
                sign-in.
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTotpLoginPolicy}
              className={`px-4 py-2 text-xs font-medium rounded-full border whitespace-nowrap ${
                user.requireTotpOnLogin
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'border-[#D4CFC2] dark:border-white/20 text-[#141413] dark:text-white hover:bg-[#EFEDE6] dark:hover:bg-white/10'
              }`}
            >
              {user.requireTotpOnLogin ? 'Enabled on Sign-In' : 'Enable on Sign-In'}
            </button>
          </div>
        )}
      </section>

      {isBoss && (
        <>
          <section className="echo-card-lg p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#141413] dark:text-white">Invite New Employee</h2>
              <p className="text-xs text-[#57544D] dark:text-slate-300 mt-0.5">
                Employees can only join using a one-time invitation token generated by the Boss.
              </p>
            </div>
            <form onSubmit={createInvite} className="flex flex-col sm:flex-row gap-2 max-w-lg">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@organization.com"
                className="flex-1 px-4 py-2 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-full text-[#141413] dark:text-white"
              />
              <button
                type="submit"
                className="echo-pill-dark inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-medium whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Generate Invite Token
              </button>
            </form>

            {createdInvite && (
              <div className="p-4 bg-[#F5F4EF] dark:bg-white/5 border border-[#E6E3DA] dark:border-white/10 rounded-2xl text-xs space-y-1">
                <p className="font-semibold text-[#141413] dark:text-white">
                  Invite generated for {createdInvite.email}
                </p>
                <p className="font-mono text-[#141413] dark:text-amber-200 break-all">{createdInvite.token}</p>
                <p className="text-[#78746B] dark:text-slate-400">
                  Share this token securely. They can redeem it on the Accept Invite tab.
                </p>
              </div>
            )}
          </section>

          <section className="echo-card-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E3DA] dark:border-white/10">
              <h2 className="text-base font-bold text-[#141413] dark:text-white">
                Organization Members ({users.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E3DA] dark:border-white/10 bg-[#F5F4EF]/70 dark:bg-white/5 text-xs font-medium text-[#78746B] dark:text-slate-400">
                    <th className="py-3 px-5">Name</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-5 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E3DA] dark:divide-white/10 text-sm">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-5 font-medium text-[#141413] dark:text-white">{u.name}</td>
                      <td className="py-3 px-4 text-[#57544D] dark:text-slate-300">{u.email}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[#141413] dark:text-slate-200">{u.role}</td>
                      <td className="py-3 px-5 text-right">
                        {u.id !== user.id ? (
                          <button
                            type="button"
                            onClick={() => updateRole(u.id, u.role === 'BOSS' ? 'EMPLOYEE' : 'BOSS')}
                            className="text-xs font-medium text-[#E5352B] dark:text-neutral-200 hover:underline whitespace-nowrap"
                          >
                            Set as {u.role === 'BOSS' ? 'EMPLOYEE' : 'BOSS'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#78746B] dark:text-slate-400">Current session</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="echo-card-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E3DA] dark:border-white/10">
              <h2 className="text-base font-bold text-[#141413] dark:text-white">
                Boss-Only Security &amp; Vault Audit Log
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E3DA] dark:border-white/10 bg-[#F5F4EF]/70 dark:bg-white/5 text-xs font-medium text-[#78746B] dark:text-slate-400">
                    <th className="py-2.5 px-5">Timestamp</th>
                    <th className="py-2.5 px-4">Actor</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E3DA] dark:divide-white/10 text-xs">
                  {logs.slice(0, 40).map((l) => (
                    <tr key={l.id} className="hover:bg-[#F5F4EF]/60 dark:hover:bg-white/5">
                      <td className="py-2.5 px-5 font-mono text-[#78746B] dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatDateTime(l.created_at)}
                      </td>
                      <td className="py-2.5 px-4 text-[#141413] dark:text-slate-200">
                        {l.actor_email || l.actor_role || 'System'}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-medium text-[#141413] dark:text-white whitespace-nowrap">
                        {l.action}
                      </td>
                      <td className="py-2.5 px-5 text-[#57544D] dark:text-slate-300">
                        {l.detail || l.target_id || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
