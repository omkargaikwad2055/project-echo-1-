import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../server.ts';
import { pgDb } from '../src/db/index.ts';
import { users } from '../src/db/schema.ts';
import { computeTotpCode } from './auth.ts';

// Run gates deterministically against Cloud SQL PostgreSQL + Express server
const app = createApp({ seedIfEmpty: true, useAi: false });
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const address = server.address() as AddressInfo;
const baseUrl = `http://127.0.0.1:${address.port}`;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

async function req(
  routePath: string,
  opts: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}
) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ECHO-Client',
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, json, res };
}

const results: Array<{ gate: string; status: 'PASS' | 'FAIL'; detail?: string }> = [];

async function runGate(gate: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ gate, status: 'PASS' });
  } catch (err) {
    results.push({
      gate,
      status: 'FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

try {
  // Sign in Employee & Boss
  const empLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'employee@echo.local', password: 'EchoEmp!2026Strong' },
  });
  assert.equal(empLogin.status, 200, 'Employee login must succeed');
  const empCookie = extractCookie(empLogin.res);
  const empSetCookieHeader = empLogin.res.headers.get('set-cookie') || '';
  assert.ok(empSetCookieHeader.includes('HttpOnly'), 'Cookie must be HttpOnly');
  assert.ok(empSetCookieHeader.includes('Secure'), 'Cookie must be Secure');
  assert.ok(empSetCookieHeader.includes('SameSite='), 'Cookie must include SameSite');

  const bossTotp = computeTotpCode('JBSWY3DPEHPK3PXP');
  const bossLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'boss@echo.local', password: 'EchoBoss!2026Strong', totpCode: bossTotp },
  });
  assert.equal(bossLogin.status, 200, 'Boss login with real RFC 6238 TOTP must succeed');
  const bossCookie = extractCookie(bossLogin.res);

  // Unlock Boss Hidden Vault using real TOTP
  const unlock = await req('/api/vault/unlock', {
    method: 'POST',
    cookie: bossCookie,
    body: { totpCode: computeTotpCode('JBSWY3DPEHPK3PXP') },
  });
  assert.equal(unlock.status, 200, 'Boss vault unlock with TOTP must succeed');

  const vaultList = await req('/api/vault/folders', { cookie: bossCookie });
  assert.equal(vaultList.status, 200);

  const bossDocs = await req('/api/documents', { cookie: bossCookie });
  const bossDocList = bossDocs.json.documents as Array<{ id: string; access_level: string }>;
  const vaultDoc = bossDocList.find((d) => d.access_level === 'VAULT');
  assert.ok(vaultDoc, 'Seeded vault document must exist for Boss');

  // Gate 9: Unauthenticated requests to every API route are rejected
  await runGate('Gate 9: Unauthenticated requests rejected on all protected routes', async () => {
    const protectedRoutes: Array<[string, string]> = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/documents'],
      ['POST', '/api/documents'],
      ['GET', `/api/documents/${vaultDoc.id}`],
      ['GET', '/api/shadows'],
      ['GET', '/api/resurrections'],
      ['GET', '/api/search?q=alpha'],
      ['POST', '/api/ask'],
      ['POST', '/api/premortem'],
      ['GET', '/api/memory-debt'],
      ['GET', '/api/contradictions'],
      ['GET', '/api/graph'],
      ['GET', '/api/notifications'],
      ['GET', '/api/crm/customers'],
      ['GET', '/api/playbooks'],
      ['GET', '/api/voice-notes'],
      ['GET', '/api/vault/folders'],
      ['GET', '/api/admin/users'],
      ['GET', '/api/admin/audit-logs'],
    ];
    for (const [method, routePath] of protectedRoutes) {
      const r = await req(routePath, { method, body: method === 'POST' ? {} : undefined });
      assert.equal(r.status, 401, `Expected 401 on ${method} ${routePath}, got ${r.status}`);
    }
  });

  // Gate 10: Employee cannot find Hidden Vault via any channel; 404 matches nonexistent item
  await runGate('Gate 10: Employee Hidden Vault existence-hiding & zero derived leakage', async () => {
    const expectedPublicDocs = bossDocList.filter((d) => d.access_level === 'PUBLIC').length;
    assert.ok(bossDocList.length > expectedPublicDocs, 'Boss must see VAULT docs in addition to PUBLIC docs');
    const empDocs = await req('/api/documents', { cookie: empCookie });
    assert.equal(
      empDocs.json.totalCount,
      expectedPublicDocs,
      `Employee must only count ${expectedPublicDocs} PUBLIC docs`
    );
    const empDocIds = (empDocs.json.documents as Array<{ id: string }>).map((d) => d.id);
    assert.ok(!empDocIds.includes(vaultDoc.id), 'Vault doc must not appear in Employee source list');

    // Employee CRM must never see VAULT customer profiles
    const bossCrm = await req('/api/crm/customers', { cookie: bossCookie });
    const empCrm = await req('/api/crm/customers', { cookie: empCookie });
    const bossVaultCustomer = (bossCrm.json.customers as Array<{ id: string; access_level: string }>).find(
      (c) => c.access_level === 'VAULT'
    );
    assert.ok(bossVaultCustomer, 'Boss must see seeded VAULT customer');
    const empCustomerIds = (empCrm.json.customers as Array<{ id: string }>).map((c) => c.id);
    assert.ok(!empCustomerIds.includes(bossVaultCustomer.id), 'Employee CRM must exclude VAULT customers');

    const empSearch = await req('/api/search?q=EdgeStream%20acquisition%20term%20sheet%20Project%20Alpha', {
      cookie: empCookie,
    });
    assert.equal(empSearch.json.includes_vault_content, false);
    const empSearchDocs = (empSearch.json.results as Array<{ document_id: string }>).map((r) => r.document_id);
    assert.ok(!empSearchDocs.includes(vaultDoc.id), 'Vault doc must not surface in Employee search');

    const empAsk = await req('/api/ask', {
      method: 'POST',
      cookie: empCookie,
      body: { question: 'Is EdgeStream being acquired by the board for Project Alpha?' },
    });
    assert.equal(empAsk.json.includes_vault_content, false);
    assert.ok(!String(empAsk.json.answer).toLowerCase().includes('term sheet'), 'AI answer must not leak vault text');

    const empGraph = await req('/api/graph', { cookie: empCookie });
    const empGraphNodeIds = (empGraph.json.nodes as Array<{ id: string }>).map((n) => n.id);
    assert.ok(!empGraphNodeIds.includes(vaultDoc.id), 'Vault node must not appear in Employee graph');

    const empNotifs = await req('/api/notifications', { cookie: empCookie });
    assert.ok(!JSON.stringify(empNotifs.json).includes('Executive Vault'), 'Vault notification must not leak');

    // Identical 404 response for vault doc ID vs nonexistent ID, and /api/vault/folders
    const probeVaultDoc = await req(`/api/documents/${vaultDoc.id}`, { cookie: empCookie });
    const probeMissingDoc = await req('/api/documents/00000000-0000-0000-0000-000000000000', { cookie: empCookie });
    const probeVaultRoute = await req('/api/vault/folders', { cookie: empCookie });

    assert.equal(probeVaultDoc.status, 404);
    assert.equal(probeMissingDoc.status, 404);
    assert.equal(probeVaultRoute.status, 404);
    assert.deepEqual(probeVaultDoc.json, probeMissingDoc.json, 'Vault doc 404 must match missing doc 404');
    assert.deepEqual(probeVaultRoute.json, probeMissingDoc.json, 'Vault route 404 must match missing route 404');
  });

  // Gate 11: Employee-facing Resurrection, Premortem, and Memory Debt use no vault content
  await runGate('Gate 11: Employee Resurrection, Premortem & Memory Debt exclude Vault', async () => {
    const pm = await req('/api/premortem', {
      method: 'POST',
      cookie: empCookie,
      body: {
        title: 'EdgeStream Acquisition Alpha',
        proposalText: 'EdgeStream acquisition board term sheet for Project Alpha',
        proposedTeams: [],
      },
    });
    assert.equal(pm.status, 200);
    assert.equal(pm.json.includes_vault_content, false);
    assert.ok(!JSON.stringify(pm.json).toLowerCase().includes('term sheet'));

    const debt = await req('/api/memory-debt', { cookie: empCookie });
    assert.equal(debt.status, 200);
    assert.ok(!JSON.stringify(debt.json).includes(vaultDoc.id));

    const resList = await req('/api/resurrections', { cookie: empCookie });
    assert.equal(resList.status, 200);
    assert.ok(!JSON.stringify(resList.json).includes(vaultDoc.id));

    // Also verify live upload triggers Resurrection automatically without being asked
    const liveUpload = await req('/api/documents', {
      method: 'POST',
      cookie: empCookie,
      body: {
        title: 'EdgeStream v5.0 Live Verification Update',
        projectName: 'Project Alpha',
        docType: 'Release Notes',
        content:
          'EdgeStream Serverless Workers v5.0: the 5MB payload cap is permanently removed (now 100MB) and multi-region transactions are now supported globally.',
      },
    });
    assert.equal(liveUpload.status, 201);
    const liveResurrections = liveUpload.json.resurrections as Array<unknown>;
    assert.ok(liveResurrections.length >= 1, 'Live upload must automatically surface Decision Resurrection');
  });

  // Gate 12: Role tampering does not escalate access
  await runGate('Gate 12: Role tampering in headers, body, or forged cookie blocked', async () => {
    const forgedUpload = await req('/api/documents', {
      method: 'POST',
      cookie: empCookie,
      headers: { 'X-User-Role': 'BOSS', 'X-Role': 'BOSS' },
      body: { title: 'Tamper Check', content: 'Standard note', markHidden: true, role: 'BOSS' },
    });
    assert.equal(forgedUpload.status, 201);
    assert.equal(
      (forgedUpload.json.document as { access_level: string }).access_level,
      'PUBLIC',
      'Employee cannot create VAULT document via forged flags/headers'
    );

    const forgedRolePatch = await req('/api/admin/users/fake-id/role', {
      method: 'PATCH',
      cookie: empCookie,
      headers: { 'X-User-Role': 'BOSS' },
      body: { role: 'BOSS' },
    });
    assert.equal(forgedRolePatch.status, 404);

    const forgedCookie = await req('/api/vault/folders', {
      cookie: 'echo_session=forged_boss_token; role=BOSS',
    });
    assert.equal(forgedCookie.status, 401);
  });

  // Gate 13: Boss vault access logged; employee probes silently logged without revealing vault
  await runGate('Gate 13: Boss vault access & silent employee probe logging', async () => {
    const bossAsk = await req('/api/ask', {
      method: 'POST',
      cookie: bossCookie,
      body: { question: 'EdgeStream acquisition board term sheet Project Alpha' },
    });
    assert.equal(bossAsk.status, 200);
    assert.equal(bossAsk.json.includes_vault_content, true, 'Boss AI answer must flag vault content');

    const logs = await req('/api/admin/audit-logs', { cookie: bossCookie });
    assert.equal(logs.status, 200);
    const actions = (logs.json.logs as Array<{ action: string }>).map((l) => l.action);
    assert.ok(actions.includes('VAULT_UNLOCKED'), 'Audit log must record VAULT_UNLOCKED');
    assert.ok(actions.includes('VAULT_LIST_VIEWED'), 'Audit log must record VAULT_LIST_VIEWED');
    assert.ok(actions.includes('VAULT_AI_ANSWER_HIT'), 'Audit log must record VAULT_AI_ANSWER_HIT');
    assert.ok(actions.includes('VAULT_PROBE_BLOCKED'), 'Audit log must silently record VAULT_PROBE_BLOCKED');
  });

  // Gate 14: Passwords are hashed; no secrets in client code
  await runGate('Gate 14: bcrypt password hashing & zero secrets in client bundle source', async () => {
    const [row] = await pgDb
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, 'boss@echo.local'))
      .limit(1);
    assert.ok(row && row.passwordHash, 'Seeded boss account must exist');
    assert.ok(
      row.passwordHash.startsWith('$2a$') || row.passwordHash.startsWith('$2b$'),
      'Password must be bcrypt hashed'
    );
    assert.ok(!row.passwordHash.includes('EchoBoss'), 'Plaintext password must never be stored');

    // Recursively scan src/ and index.html for secrets
    const filesToScan: string[] = [path.resolve('index.html')];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else filesToScan.push(full);
      }
    }
    walk(path.resolve('src'));

    for (const file of filesToScan) {
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(!text.includes('JBSWY3DPEHPK3PXP'), `TOTP secret leaked in ${file}`);
      assert.ok(!text.includes('EchoBoss!2026Strong'), `Boss password leaked in ${file}`);
      assert.ok(!text.includes('EchoEmp!2026Strong'), `Employee password leaked in ${file}`);
      assert.ok(!text.includes('GEMINI_API_KEY'), `GEMINI_API_KEY referenced in client file ${file}`);
    }
  });
} finally {
  server.close();
}

console.table(results);
if (results.some((r) => r.status === 'FAIL')) {
  process.exit(1);
}
