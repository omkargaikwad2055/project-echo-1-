import crypto from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { pgDb } from './index.ts';
import {
  chunks,
  contradictions,
  customerInteractions,
  customers,
  decisionShadows,
  documents,
  notifications,
  playbooks,
  relationships,
  reminders,
  users,
  vaultFolders,
  voiceNotes,
} from './schema.ts';
import { detectResurrectionsForDocumentPg } from './engine.ts';
import { hashPassword } from '../../server/auth.ts';
import { chunkText, extractDecisionShadowFromText } from '../../server/extractor.ts';
import type { AccessLevel } from '../../server/types.ts';

let seedPromise: Promise<void> | null = null;

/**
 * Lazily seeds Cloud SQL PostgreSQL on the first incoming HTTP request if empty.
 * Never executes eager startup probes at module load time.
 */
export function ensurePgSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedPgIfEmpty().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function seedPgIfEmpty(): Promise<void> {
  const existingDocs = await pgDb.select({ cnt: count() }).from(documents);
  if ((existingDocs[0]?.cnt ?? 0) > 0) {
    return;
  }

  const now = Date.now();
  const bossEmail = (process.env.DEMO_BOSS_EMAIL || 'boss@echo.local').toLowerCase().trim();
  const bossPass = process.env.DEMO_BOSS_PASSWORD || 'EchoBoss!2026Strong';
  const bossTotp = process.env.DEMO_BOSS_TOTP_SECRET || 'JBSWY3DPEHPK3PXP';
  const empEmail = (process.env.DEMO_EMPLOYEE_EMAIL || 'employee@echo.local').toLowerCase().trim();
  const empPass = process.env.DEMO_EMPLOYEE_PASSWORD || 'EchoEmp!2026Strong';

  const existingBoss = await pgDb.select().from(users).where(eq(users.email, bossEmail)).limit(1);
  let bossId = existingBoss[0]?.id;
  if (!bossId) {
    bossId = crypto.randomUUID();
    await pgDb
      .insert(users)
      .values({
        id: bossId,
        email: bossEmail,
        name: 'Elena Vance',
        passwordHash: hashPassword(bossPass),
        role: 'BOSS',
        totpSecret: bossTotp,
        totpEnabled: 1,
        requireTotpOnLogin: 0,
        failedAttempts: 0,
        isActive: 1,
        createdAt: now - 86400_000 * 30,
      })
      .onConflictDoNothing();
  }

  const existingEmp = await pgDb.select().from(users).where(eq(users.email, empEmail)).limit(1);
  let empId = existingEmp[0]?.id;
  if (!empId) {
    empId = crypto.randomUUID();
    await pgDb
      .insert(users)
      .values({
        id: empId,
        email: empEmail,
        name: 'Marcus Chen',
        passwordHash: hashPassword(empPass),
        role: 'EMPLOYEE',
        totpEnabled: 0,
        requireTotpOnLogin: 0,
        failedAttempts: 0,
        isActive: 1,
        createdAt: now - 86400_000 * 28,
      })
      .onConflictDoNothing();
  }

  const vaultFolderId = crypto.randomUUID();
  await pgDb.insert(vaultFolders).values({
    id: vaultFolderId,
    name: 'Executive M&A & Vendor Strategy',
    createdBy: bossId,
    createdAt: now - 86400_000 * 20,
    updatedAt: now - 86400_000 * 20,
  });

  const docs: Array<{
    title: string;
    project_name: string;
    doc_type: string;
    access_level: AccessLevel;
    vault_folder_id?: string;
    author_name: string;
    confirmShadow?: boolean;
    content: string;
  }> = [
    {
      title: 'Project Alpha Architecture Decision Record',
      project_name: 'Project Alpha',
      doc_type: 'Decision Record',
      access_level: 'PUBLIC',
      author_name: 'Marcus Chen',
      confirmShadow: true,
      content: `Decision: Deploy Legacy Monolith Cluster on AWS ECS
Selected Option: Legacy Monolith Cluster on AWS ECS
Rejected Alternative: EdgeStream Serverless Workers | Reason: 5MB payload cap and no multi-region transactions | Reconsider if: payload cap exceeds 25MB and multi-region transactions become supported
Assumption: EdgeStream Serverless Workers cannot process enterprise batch payloads over 5MB | Review by: 2025-06-01
Assumption: Customer traffic remains concentrated in us-east-1 | Review by: 2025-09-01
Constraints: Maximum 5MB payload cap on edge workers, zero tolerance for split-brain writes.
Expected Outcome: Stable 99.9% uptime with predictable p95 latency under 180ms.
Affected Teams: Core Platform
"We rejected EdgeStream Serverless Workers solely because the 5MB payload cap broke batch ingestion and it lacked multi-region transactions."`,
    },
    {
      title: 'Project Beta Cloud Platform Upgrade Report',
      project_name: 'Project Beta',
      doc_type: 'Engineering Report',
      access_level: 'PUBLIC',
      author_name: 'Priya Nair',
      content: `Project Beta successfully migrated telemetry ingestion to EdgeStream v4.2.
Vendor release milestone: EdgeStream Serverless Workers payload limit raised from 5MB to 50MB and global multi-region transactions are now generally available in v4.2.
"Our load tests confirmed the 5MB payload cap is removed (now 50MB) and multi-region transactions pass ACID consistency checks."
Latency improved by 38% compared to ECS containers.`,
    },
    {
      title: 'INC-2024-084: Retry Storm & Connection Pool Exhaustion',
      project_name: 'Payments Core',
      doc_type: 'Incident Report',
      access_level: 'PUBLIC',
      author_name: 'Sora Takahashi',
      content: `Incident Summary: Retry Storm during downstream gateway brownout caused total database connection pool exhaustion.
Root Cause: Clients retried synchronously without exponential backoff or jitter, amplifying 5% error rates into 10x traffic.
Resolution: Enforced jittered exponential backoff, circuit breaker at 30% error threshold, and bounded connection pool queues.
"Adding jittered backoff and a circuit breaker immediately drained the queue and restored checkout gateways within 90 seconds."`,
    },
    {
      title: 'Project Orion Latency Spike Diagnostic',
      project_name: 'Project Orion',
      doc_type: 'Diagnostic Note',
      access_level: 'PUBLIC',
      author_name: 'Marcus Chen',
      content: `Project Orion checkout API is experiencing cascading latency spikes and PostgreSQL connection pool exhaustion whenever upstream tax-service slows down.
Symptoms: Upstream 503 responses trigger synchronous client retries, exhausting all 200 PostgreSQL connections.
We need a proven mitigation pattern from earlier infrastructure incidents before peak Q4 traffic.`,
    },
    {
      title: 'Q3 Security Policy: Zero-Trust Token TTL',
      project_name: 'Security Governance',
      doc_type: 'Policy',
      access_level: 'PUBLIC',
      author_name: 'Security Team',
      content: `Security Mandate SEC-301: All customer-facing refresh tokens must expire after 15 minutes of inactivity and require re-authentication on mobile clients.
"No mobile or web refresh token may exceed a 15-minute TTL under any production tier."`,
    },
    {
      title: 'Mobile Checkout Architecture RFC',
      project_name: 'Mobile Checkout',
      doc_type: 'RFC',
      access_level: 'PUBLIC',
      author_name: 'Mobile Guild',
      confirmShadow: false,
      content: `Decision: Issue 30-day offline refresh tokens for mobile checkout sessions
Selected Option: 30-day persistent refresh token stored in Keychain
Rejected Alternative: 15-minute strict token expiry | Reason: High cart abandonment on commuter trains | Reconsider if: biometric silent re-auth latency drops under 200ms
Assumption: 30-day refresh tokens are compliant with Q3 security guidelines | Review by: 2025-08-15
Constraints: Poor cellular handoffs in transit corridors.
Expected Outcome: Reduce mobile cart abandonment by 18%.
Affected Teams: Mobile, Checkout, Security
"Mobile Checkout retains a 30-day offline refresh token to avoid losing users during subway transit."`,
    },
    {
      title: 'Project Atlas Postmortem (Failed Initiative)',
      project_name: 'Project Atlas',
      doc_type: 'Postmortem',
      access_level: 'PUBLIC',
      author_name: 'Elena Vance',
      confirmShadow: true,
      content: `Decision: Build custom in-house feature flag and billing rules engine
Selected Option: In-house custom rules engine
Rejected Alternative: Managed LaunchDarkly + Stripe Billing | Reason: Perceived $45k annual license cost | Reconsider if: engineering maintenance exceeds 1 FTE quarter
Assumption: Maintenance will take less than 4 engineering hours per month | Review by: 2025-03-01
Constraints: Tight Q1 SaaS budget freeze.
Expected Outcome: Save $45k/year and ship billing tiers in 3 weeks.
Actual Outcome: Project failed after 14 weeks; consumed 3 engineers full-time ($180k cost) and caused two billing outages.
Affected Teams: Billing, Core Platform, Finance, Customer Support
"Actual engineering cost reached $180k with two production billing outages, reversing the expected $45k savings."`,
    },
    {
      title: 'Customer Support Q4 Escalation Trends',
      project_name: 'Customer Support',
      doc_type: 'Operations Report',
      access_level: 'PUBLIC',
      author_name: 'Support Ops',
      content: `Billing discrepancies from Project Atlas custom rules caused 412 support tickets in November.
Customer Support was not included in the Project Atlas architecture review prior to rollout.
"Had Customer Support joined the Atlas design review, manual invoice reconciliation tooling would have been scoped upfront."`,
    },
    {
      title: 'Data Warehouse Cost & Egress Audit',
      project_name: 'Data Platform',
      doc_type: 'Audit',
      access_level: 'PUBLIC',
      author_name: 'Priya Nair',
      content: `Cross-region replication between us-east-1 and eu-central-1 accounts for 62% of monthly cloud egress spend.
Recommendation: Move stateless compute closer to regional read replicas to cut transfer overhead.`,
    },
    {
      title: 'API Gateway Rate Limiter Specification',
      project_name: 'Core Platform',
      doc_type: 'Spec',
      access_level: 'PUBLIC',
      author_name: 'Sora Takahashi',
      content: `All public API endpoints must enforce token-bucket rate limiting at 1,000 req/min per tenant, with burst protection and graceful 429 Retry-After headers.`,
    },
    {
      title: 'Vendor Sunset Memo: Legacy ECS Hosting Contract',
      project_name: 'Project Alpha',
      doc_type: 'Vendor Notice',
      access_level: 'PUBLIC',
      author_name: 'Procurement',
      content: `Our legacy managed ECS support tier increases by 28% at renewal next quarter. Teams running on AWS ECS clusters should evaluate serverless worker alternatives before renewal lock-in.`,
    },
    {
      title: 'Project Vega Real-Time Analytics Proposal',
      project_name: 'Project Vega',
      doc_type: 'Proposal',
      access_level: 'PUBLIC',
      author_name: 'Marcus Chen',
      content: `Proposal to build Project Vega real-time analytics pipeline using custom streaming consumers on the Project Alpha ECS cluster.
Needs premortem review covering retry behavior, billing impact, and EdgeStream serverless alternatives.`,
    },
    {
      title: 'CONFIDENTIAL: Board M&A & EdgeStream Vendor Acquisition',
      project_name: 'Project Alpha',
      doc_type: 'Executive Brief',
      access_level: 'VAULT',
      vault_folder_id: vaultFolderId,
      author_name: 'Elena Vance',
      content: `CONFIDENTIAL BOARD BRIEF (HIDDEN VAULT):
Strategic evaluation of Project Alpha and EdgeStream Serverless Workers vendor acquisition.
Board has approved confidential term sheet to acquire EdgeStream Technologies in Q2, eliminating all enterprise payload fees for Project Alpha and Project Orion.
"Project Alpha serverless migration should pause public vendor renegotiation until the EdgeStream acquisition term sheet closes."`,
    },
  ];

  const docIds: Record<string, string> = {};
  const shadowIds: Record<string, string> = {};

  for (let idx = 0; idx < docs.length; idx++) {
    const d = docs[idx];
    const docId = crypto.randomUUID();
    docIds[d.title] = docId;
    const createdAt = now - (docs.length - idx) * 86400_000;

    await pgDb.insert(documents).values({
      id: docId,
      title: d.title,
      projectName: d.project_name,
      docType: d.doc_type,
      content: d.content,
      accessLevel: d.access_level,
      vaultFolderId: d.vault_folder_id || null,
      authorName: d.author_name,
      createdBy: d.access_level === 'VAULT' ? bossId : empId,
      createdAt,
      updatedAt: createdAt,
    });

    const docChunks = chunkText(d.content);
    if (docChunks.length > 0) {
      await pgDb.insert(chunks).values(
        docChunks.map((chunk, cIdx) => ({
          id: crypto.randomUUID(),
          documentId: docId,
          chunkIndex: cIdx,
          content: chunk,
          accessLevel: d.access_level,
        }))
      );
    }

    const extracted = extractDecisionShadowFromText({
      title: d.title,
      projectName: d.project_name,
      content: d.content,
      documentId: docId,
    });

    if (extracted) {
      const sId = crypto.randomUUID();
      shadowIds[d.title] = sId;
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
        confirmationStatus: d.confirmShadow ? 'confirmed' : 'suggested',
        confirmedBy: d.confirmShadow ? bossId : null,
        accessLevel: d.access_level,
        createdAt,
      });
    }
  }

  // Trigger Resurrection from Project Beta onto Project Alpha
  const betaDocId = docIds['Project Beta Cloud Platform Upgrade Report'];
  const betaDocRow = docs.find((d) => d.title === 'Project Beta Cloud Platform Upgrade Report');
  if (betaDocId && betaDocRow) {
    await detectResurrectionsForDocumentPg(
      { id: empId, role: 'EMPLOYEE' },
      { id: betaDocId, title: betaDocRow.title, content: betaDocRow.content, access_level: 'PUBLIC' }
    );
  }

  // Seed Contradiction
  await pgDb.insert(contradictions).values({
    id: crypto.randomUUID(),
    docAId: docIds['Q3 Security Policy: Zero-Trust Token TTL'],
    docBId: docIds['Mobile Checkout Architecture RFC'],
    topic: 'Refresh Token Maximum Lifetime',
    claimA: 'All customer-facing refresh tokens must expire after 15 minutes of inactivity.',
    claimB: 'Mobile Checkout retains a 30-day offline refresh token in Keychain.',
    severity: 'High',
    status: 'open',
    accessLevel: 'PUBLIC',
    createdAt: now - 86400_000 * 3,
  });

  // Seed Knowledge Graph Relationships
  await pgDb.insert(relationships).values([
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['INC-2024-084: Retry Storm & Connection Pool Exhaustion'],
      targetType: 'document',
      targetId: docIds['Project Orion Latency Spike Diagnostic'],
      relType: 'supports',
      reason: 'Historical jittered backoff & circuit breaker fix directly solves Project Orion DB pool exhaustion.',
      accessLevel: 'PUBLIC',
      createdAt: now - 86400_000 * 2,
    },
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['Q3 Security Policy: Zero-Trust Token TTL'],
      targetType: 'document',
      targetId: docIds['Mobile Checkout Architecture RFC'],
      relType: 'contradicts',
      reason: '15-minute TTL mandate conflicts with 30-day offline mobile refresh token.',
      accessLevel: 'PUBLIC',
      createdAt: now - 86400_000 * 2,
    },
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['Project Beta Cloud Platform Upgrade Report'],
      targetType: 'shadow',
      targetId: shadowIds['Project Alpha Architecture Decision Record'],
      relType: 'supersedes',
      reason: 'EdgeStream v4.2 lifts the 5MB cap to 50MB and adds multi-region transactions.',
      accessLevel: 'PUBLIC',
      createdAt: now - 86400_000 * 2,
    },
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['Customer Support Q4 Escalation Trends'],
      targetType: 'shadow',
      targetId: shadowIds['Project Atlas Postmortem (Failed Initiative)'],
      relType: 'depends_on',
      reason: 'Support escalation spike stemmed from excluding Customer Support in Project Atlas review.',
      accessLevel: 'PUBLIC',
      createdAt: now - 86400_000 * 2,
    },
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['Vendor Sunset Memo: Legacy ECS Hosting Contract'],
      targetType: 'shadow',
      targetId: shadowIds['Project Alpha Architecture Decision Record'],
      relType: 'similar_to',
      reason: '28% ECS renewal price increase pressures the ECS monolith chosen in Project Alpha.',
      accessLevel: 'PUBLIC',
      createdAt: now - 86400_000 * 2,
    },
    {
      id: crypto.randomUUID(),
      sourceType: 'document',
      sourceId: docIds['CONFIDENTIAL: Board M&A & EdgeStream Vendor Acquisition'],
      targetType: 'shadow',
      targetId: shadowIds['Project Alpha Architecture Decision Record'],
      relType: 'depends_on',
      reason: 'Confidential Board acquisition term sheet alters Project Alpha vendor renegotiation timing.',
      accessLevel: 'VAULT',
      createdAt: now - 86400_000 * 2,
    },
  ]);

  // Seed Vault notification
  await pgDb.insert(notifications).values({
    id: crypto.randomUUID(),
    title: 'Vault Brief Indexed',
    body: 'Confidential Board M&A brief added to Executive Vault.',
    linkType: 'document',
    linkId: docIds['CONFIDENTIAL: Board M&A & EdgeStream Vendor Acquisition'],
    accessLevel: 'VAULT',
    documentId: docIds['CONFIDENTIAL: Board M&A & EdgeStream Vendor Acquisition'],
    isRead: 0,
    createdAt: now - 86400_000,
  });

  // Helper to index operational docs
  const insertIndexedDoc = async (params: {
    title: string;
    projectName: string;
    docType: string;
    content: string;
    accessLevel: AccessLevel;
    authorName: string;
    createdBy: string;
    createdAt: number;
  }): Promise<string> => {
    const docId = crypto.randomUUID();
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
      createdAt: params.createdAt,
      updatedAt: params.createdAt,
    });
    const docChunks = chunkText(params.content);
    if (docChunks.length > 0) {
      await pgDb.insert(chunks).values(
        docChunks.map((chunk, idx) => ({
          id: crypto.randomUUID(),
          documentId: docId,
          chunkIndex: idx,
          content: chunk,
          accessLevel: params.accessLevel,
        }))
      );
    }
    return docId;
  };

  // Supplier & Purchase Records
  await insertIndexedDoc({
    title: 'Flour Supplier Purchase Orders & Price Comparison — Last Month',
    projectName: 'Bakery Purchasing',
    docType: 'Purchase Record',
    accessLevel: 'PUBLIC',
    authorName: 'Elena Vance',
    createdBy: bossId,
    createdAt: now - 86400_000 * 14,
    content: `Monthly Flour Supplier Comparison & Historical Purchase Records (Last Month):

1. Golden Harvest Mills (BEST DEAL LAST MONTH):
   - Purchase Order #PO-1108: 40 bags (25kg) Organic Unbleached Bread Flour at $24.50 per bag ($980.00 total).
   - Terms & Perks: Free next-day morning delivery before 7:00 AM plus an automatic 5% bulk rebate on orders of 30+ bags (effective net price $23.28/bag).
   - Contact: Kavita Desai (orders@goldenharvestmills.local, +1-555-0148). Quality rated 5/5 with zero moisture clumping.

2. Metro Bakers Supply:
   - Quote & Order #PO-1101: 20 bags (25kg) Bread Flour at $26.00 per bag ($520.00 total), Net-15 payment terms.
   - Note: Out of organic stone-ground flour twice last month; charged $25 fuel surcharge on rush delivery.

3. Valley Grain Wholesale:
   - Trial Order #PO-1094: 10 bags (25kg) Bread Flour at $27.20 per bag plus $45 flat delivery fee ($317.00 total).
   - Note: Delivery arrived 2 days late; most expensive per-bag rate among all flour suppliers last month.

Summary: Golden Harvest Mills gave us the best deal for flour last month at $24.50/bag ($23.28/bag net after 5% bulk rebate) with free next-day delivery.`,
  });

  await insertIndexedDoc({
    title: 'Packaging Supplier Rate Notice & Alternative Vendor Quotes',
    projectName: 'Bakery Purchasing',
    docType: 'Vendor Notice',
    accessLevel: 'PUBLIC',
    authorName: 'Elena Vance',
    createdBy: bossId,
    createdAt: now - 86400_000 * 4,
    content: `Supplier Pricing Update — Packaging Containers & Pastry Boxes:
- Usual Supplier: PackRight Containers notified us that kraft cake boxes and pastry sleeves are increasing by 14% next month (rising from $0.42/unit to $0.48/unit).
- Alternative Quote 1: EcoFold Packaging quoted $0.43/unit for double-walled kraft cake boxes with 1,000-unit minimum order and 3-day turnaround.
- Alternative Quote 2: BoxCraft Local quoted $0.41/unit for 2,000+ units with free local pallet drop-off.
Action needed: Compare samples from EcoFold Packaging and BoxCraft Local before next month's PackRight price increase takes effect.`,
  });

  // CRM Customers & Interactions
  const crmSeed: Array<{
    name: string;
    company_or_segment: string;
    contact_info: string;
    business_type: string;
    preferences: string[];
    requirements: string[];
    pending_complaints: string[];
    lifetime_orders_summary: string;
    last_visit_summary: string;
    access_level: AccessLevel;
    interactions: Array<{
      interaction_type: 'purchase' | 'requirement' | 'preference' | 'complaint' | 'support';
      summary: string;
      details: string;
      status: 'open' | 'pending' | 'resolved';
      amount_or_ref: string;
      handled_by: string;
      daysAgo: number;
    }>;
  }> = [
    {
      name: 'Aarav Mehta',
      company_or_segment: 'Brew & Crumb Retail Cafe (Regular B2B)',
      contact_info: 'aarav@brewandcrumb.local · +1-555-0192',
      business_type: 'Retail Store',
      preferences: [
        'Organic unbleached sourdough loaves & almond croissants',
        'Plastic-free double-walled kraft packaging only',
        'Prefers WhatsApp invoice PDFs over printed slips',
      ],
      requirements: [
        'Delivery strictly before 6:30 AM every Tuesday and Friday',
        'Nut-free trays packed in separate sealed crate',
      ],
      pending_complaints: [
        '2 pastry sleeves arrived crushed on Invoice #INV-4092 — promised complimentary replacement tray on next Friday drop',
      ],
      lifetime_orders_summary: '28 standing orders · $6,420 YTD',
      last_visit_summary: 'Called 2 days ago to confirm holiday pastry volume and check replacement tray credit.',
      access_level: 'PUBLIC',
      interactions: [
        {
          interaction_type: 'complaint',
          summary: 'Crushed pastry sleeves on morning delivery',
          details: 'Two sleeves of almond croissants were compressed at the bottom of the crate. Staff apologized and logged a replacement tray + double-walled box requirement for Friday.',
          status: 'pending',
          amount_or_ref: 'INV-4092',
          handled_by: 'Marcus Chen',
          daysAgo: 2,
        },
        {
          interaction_type: 'purchase',
          summary: 'Weekly cafe wholesale restock (48 loaves, 60 pastries)',
          details: 'Standing Tuesday wholesale bake using Golden Harvest organic flour. Paid via bank transfer same day.',
          status: 'resolved',
          amount_or_ref: '$340.00 · INV-4092',
          handled_by: 'Elena Vance',
          daysAgo: 3,
        },
        {
          interaction_type: 'support',
          summary: 'Allergen separation & early-access keycode verified',
          details: 'Confirmed side-door delivery lockbox code updated and nut-free items always labeled with green tape.',
          status: 'resolved',
          amount_or_ref: 'SUP-881',
          handled_by: 'Marcus Chen',
          daysAgo: 18,
        },
      ],
    },
    {
      name: 'Neha Kulkarni',
      company_or_segment: 'FreshBite Kitchens (Commercial Equipment Service)',
      contact_info: 'neha@freshbite.local · +1-555-0164',
      business_type: 'Service Center',
      preferences: [
        'OEM replacement gaskets and descaling cartridges only (no aftermarket parts)',
        'SMS ETA 30 minutes before technician arrives',
      ],
      requirements: [
        'Service window restricted to 2:00 PM – 5:00 PM between lunch and dinner prep',
        'Must leave signed calibration sheet with kitchen manager',
      ],
      pending_complaints: [],
      lifetime_orders_summary: '9 service visits · 2 Rational SCC-101 ovens under care',
      last_visit_summary: 'Steam solenoid valve descaled and thermostat recalibrated 10 days ago; running smoothly.',
      access_level: 'PUBLIC',
      interactions: [
        {
          interaction_type: 'support',
          summary: 'Descaled steam solenoid valve & replaced door gasket',
          details: 'Cleared calcium scale buildup on Oven #2 steam solenoid and installed OEM silicone gasket. Tested steam injection at 100% humidity for 20 minutes.',
          status: 'resolved',
          amount_or_ref: 'SVC-319 · $285.00',
          handled_by: 'Ramesh Patel',
          daysAgo: 10,
        },
        {
          interaction_type: 'requirement',
          summary: 'Strict afternoon service window (2 PM – 5 PM)',
          details: 'Morning visits block kitchen prep. Always schedule technicians in the afternoon slot and text Neha 30 minutes prior.',
          status: 'resolved',
          amount_or_ref: 'REQ-104',
          handled_by: 'Marcus Chen',
          daysAgo: 42,
        },
      ],
    },
    {
      name: 'Rohan Deshmukh',
      company_or_segment: 'Bloom Botanicals Studio (Agency Retainer)',
      contact_info: 'rohan@bloomstudio.local · +1-555-0129',
      business_type: 'Small Agency',
      preferences: [
        'Warm earth-tone typography and uncoated textured cardstock',
        'Short 5-minute loom/voice walkthroughs instead of long slide decks',
      ],
      requirements: [
        'All seasonal campaign packaging proofs require sign-off 10 days before print run',
        'Include QR batch code on back panel of every gift box',
      ],
      pending_complaints: [
        'Waiting on revised foil-stamp color proof after print vendor shifted gold tone slightly warm',
      ],
      lifetime_orders_summary: '4 seasonal launches · $14,800 retainer value',
      last_visit_summary: 'Reviewed Winter Gift Box layout; requested matte cream paper sample before final print.',
      access_level: 'PUBLIC',
      interactions: [
        {
          interaction_type: 'complaint',
          summary: 'Warm foil-stamp color drift on print proof',
          details: 'Print house proof leaned brassy instead of muted champagne gold. Requested updated press proof before approving full 1,500-box run.',
          status: 'pending',
          amount_or_ref: 'PR-209',
          handled_by: 'Elena Vance',
          daysAgo: 4,
        },
        {
          interaction_type: 'purchase',
          summary: 'Winter Packaging & Storefront Signage Sprint',
          details: 'Delivered custom gift sleeves, window decals, and counter cards.',
          status: 'resolved',
          amount_or_ref: '$3,600.00 · INV-3988',
          handled_by: 'Marcus Chen',
          daysAgo: 21,
        },
      ],
    },
    {
      name: 'Meridian Retail Group (Executive Account)',
      company_or_segment: 'Confidential Multi-Store Licensing Bid',
      contact_info: 'exec@meridian-confidential.local',
      business_type: 'Retail Store',
      preferences: ['Direct owner-to-owner negotiation only'],
      requirements: ['Strict NDA until Q2 franchise pricing closes'],
      pending_complaints: [],
      lifetime_orders_summary: 'Confidential pilot terms under Boss review',
      last_visit_summary: 'Confidential pricing sheet exchanged with owner.',
      access_level: 'VAULT',
      interactions: [
        {
          interaction_type: 'requirement',
          summary: 'Confidential NDA franchise volume pricing',
          details: 'Boss-only discussion for 12-store private-label supply agreement.',
          status: 'open',
          amount_or_ref: 'NDA-VAULT-01',
          handled_by: 'Elena Vance',
          daysAgo: 5,
        },
      ],
    },
  ];

  for (const cust of crmSeed) {
    const docContent = [
      `Customer Profile: ${cust.name} (${cust.company_or_segment})`,
      `Business Type: ${cust.business_type} | Contact: ${cust.contact_info}`,
      `Lifetime Summary: ${cust.lifetime_orders_summary}`,
      `Product Preferences: ${cust.preferences.join('; ')}`,
      `Customer Requirements: ${cust.requirements.join('; ')}`,
      cust.pending_complaints.length > 0
        ? `Pending Complaints: ${cust.pending_complaints.join('; ')}`
        : 'Pending Complaints: None',
      'Interaction History:',
      ...cust.interactions.map(
        (it) => `- [${it.interaction_type.toUpperCase()} · ${it.status}] ${it.summary} (${it.amount_or_ref}): ${it.details}`
      ),
    ].join('\n');

    const docId = await insertIndexedDoc({
      title: `CRM History: ${cust.name} — ${cust.company_or_segment}`,
      projectName: 'Customer Memory CRM',
      docType: 'CRM Record',
      content: docContent,
      accessLevel: cust.access_level,
      authorName: cust.access_level === 'VAULT' ? 'Elena Vance' : 'Marcus Chen',
      createdBy: cust.access_level === 'VAULT' ? bossId : empId,
      createdAt: now - 86400_000 * 3,
    });

    const custId = crypto.randomUUID();
    await pgDb.insert(customers).values({
      id: custId,
      name: cust.name,
      companyOrSegment: cust.company_or_segment,
      contactInfo: cust.contact_info,
      businessType: cust.business_type,
      preferencesJson: JSON.stringify(cust.preferences),
      requirementsJson: JSON.stringify(cust.requirements),
      pendingComplaintsJson: JSON.stringify(cust.pending_complaints),
      lifetimeOrdersSummary: cust.lifetime_orders_summary,
      lastVisitSummary: cust.last_visit_summary,
      sourceDocumentId: docId,
      accessLevel: cust.access_level,
      createdBy: cust.access_level === 'VAULT' ? bossId : empId,
      createdAt: now - 86400_000 * 20,
      updatedAt: now - 86400_000 * 2,
    });

    if (cust.interactions.length > 0) {
      await pgDb.insert(customerInteractions).values(
        cust.interactions.map((inter) => ({
          id: crypto.randomUUID(),
          customerId: custId,
          interactionType: inter.interaction_type,
          summary: inter.summary,
          details: inter.details,
          status: inter.status,
          amountOrRef: inter.amount_or_ref,
          handledBy: inter.handled_by,
          sourceDocumentId: docId,
          accessLevel: cust.access_level,
          createdAt: now - 86400_000 * inter.daysAgo,
        }))
      );
    }
  }

  // Operations Playbooks
  const playbooksSeed = [
    {
      title: 'Commercial Deck Oven Morning Startup & Steam Valve Reset',
      category: 'Equipment',
      owner_name: 'Ramesh Patel',
      owner_status: 'Transitioning',
      backup_owners: ['Marcus Chen'],
      dependency_risk: 'High',
      summary:
        'Captures Ramesh’s 6 years of hands-on operating sequence for the 3-deck stone hearth oven so morning bakes never stall after his handoff.',
      steps: [
        'Turn main gas isolation lever parallel to pipe, then power Decks 1–3 sequentially 90 seconds apart to avoid breaker trip.',
        'Set top heat to 235°C and hearth deck to 220°C; allow 45 minutes full stone soak before first sourdough load.',
        'Purge steam manifold for 5 seconds into catch tray before pressing steam inject so condensate does not spot crusts.',
        'At shift end, crack damper 20% for 15 minutes to dry chamber and prevent solenoid scale buildup.',
      ],
      tips: [
        'If Deck 2 steam valve sticks, tap the brass bypass solenoid gently and run a 10-second purge—never force the manual lever.',
        'Quarterly descaling kit is ordered from FreshBite Service (part #OEM-DSC-4).',
      ],
      tools_or_vendors: '3-Deck Stone Oven · FreshBite Equipment Service (+1-555-0164)',
    },
    {
      title: 'Weekly Flour, Dairy & Packaging Inventory Par-Level Replenishment',
      category: 'Inventory',
      owner_name: 'Vikram Joshi',
      owner_status: 'Departed',
      backup_owners: ['Elena Vance', 'Marcus Chen'],
      dependency_risk: 'High',
      summary:
        'Preserved inventory workflow from former store manager Vikram Joshi detailing exact reorder triggers, moisture checks, and backup suppliers.',
      steps: [
        'Every Monday at 11:00 AM, count organic bread flour bags (reorder immediately if below 18 bags; target par is 40 bags).',
        'Place bulk orders of 30+ bags with Golden Harvest Mills to unlock the automatic 5% volume rebate ($23.28/bag net).',
        'Inspect incoming flour pallet corners for dampness before signing delivery note; reject clumped bags on the spot.',
        'Check kraft cake boxes and pastry sleeves every Wednesday; keep a 2-week buffer during holiday months.',
      ],
      tips: [
        'If Golden Harvest Mills is short on organic rye, split a stopgap 10-bag order from Metro Bakers Supply but skip rush shipping.',
        'Rotate older flour sacks forward (FIFO) using blue dated tape on the top sack.',
      ],
      tools_or_vendors: 'Golden Harvest Mills · EcoFold Packaging · Metro Bakers Supply',
    },
    {
      title: 'Returning Customer Context & Complaint Recovery Protocol',
      category: 'Customer Handling',
      owner_name: 'Ananya Rao',
      owner_status: 'Active',
      backup_owners: ['Marcus Chen', 'Elena Vance'],
      dependency_risk: 'Low',
      summary:
        'Standard front-desk workflow so any staff member greets returning customers with full purchase and complaint history—without making them repeat themselves.',
      steps: [
        'Look up the customer name in NeXus Customer Memory before opening a new order or support ticket.',
        'Check the Pending Complaints banner and standing Requirements (e.g., allergen separation, early delivery window).',
        'Acknowledge any previous issue proactively and confirm the promised replacement or credit was applied.',
        'Log new preferences, special requests, or resolutions immediately after the visit so the next shift has complete context.',
      ],
      tips: [
        'Front-desk staff are pre-authorized to offer up to 15% credit or a replacement tray without waiting for owner approval.',
      ],
      tools_or_vendors: 'NeXus Customer Memory CRM · Front Counter POS',
    },
    {
      title: 'POS Card Terminal Freeze & Receipt Printer Paper-Jam Recovery',
      category: 'Recurring Problems',
      owner_name: 'Sora Takahashi',
      owner_status: 'Active',
      backup_owners: ['Marcus Chen'],
      dependency_risk: 'Medium',
      summary:
        'Step-by-step recovery when the counter card terminal freezes during rush hour, avoiding accidental duplicate customer charges.',
      steps: [
        'Before retrying a customer card, open Batch History on the back-office tablet to verify whether the transaction already settled.',
        'Hold the yellow Clear + # keys simultaneously for 6 seconds to soft-reboot the terminal without clearing pending settlements.',
        'If the thermal printer blinks red after reload, confirm the paper roll feeds from the bottom (shiny thermal side facing the print head).',
        'Log the incident timestamp if offline-fallback mode was used so end-of-day reconciliation matches.',
      ],
      tips: [
        'Never unplug the terminal mid-settlement; wait for the green idle screen before power cycling.',
      ],
      tools_or_vendors: 'Counter POS Terminal · Star Thermal Printer TSP-143',
    },
  ];

  for (const pb of playbooksSeed) {
    const pbContent = [
      `Operations Playbook: ${pb.title} (${pb.category})`,
      `Knowledge Owner: ${pb.owner_name} (${pb.owner_status}) | Backup Owners: ${pb.backup_owners.join(', ') || 'None'} | Dependency Risk: ${pb.dependency_risk}`,
      `Summary: ${pb.summary}`,
      'Step-by-Step Procedure:',
      ...pb.steps.map((s, i) => `${i + 1}. ${s}`),
      'Troubleshooting & Experience Tips:',
      ...pb.tips.map((t) => `- ${t}`),
      `Tools & Vendors: ${pb.tools_or_vendors}`,
    ].join('\n');

    const docId = await insertIndexedDoc({
      title: `Playbook: ${pb.title}`,
      projectName: 'Operations Continuity',
      docType: 'Operations Playbook',
      content: pbContent,
      accessLevel: 'PUBLIC',
      authorName: pb.owner_name,
      createdBy: bossId,
      createdAt: now - 86400_000 * 6,
    });

    await pgDb.insert(playbooks).values({
      id: crypto.randomUUID(),
      title: pb.title,
      category: pb.category,
      ownerName: pb.owner_name,
      ownerStatus: pb.owner_status,
      backupOwnersJson: JSON.stringify(pb.backup_owners),
      dependencyRisk: pb.dependency_risk,
      summary: pb.summary,
      stepsJson: JSON.stringify(pb.steps),
      troubleshootingTipsJson: JSON.stringify(pb.tips),
      toolsOrVendors: pb.tools_or_vendors,
      sourceDocumentId: docId,
      accessLevel: 'PUBLIC',
      createdBy: bossId,
      createdAt: now - 86400_000 * 12,
      updatedAt: now - 86400_000 * 3,
    });
  }

  // Voice Note & Reminder
  const voiceTranscript =
    'Our usual packaging supplier PackRight is increasing prices by 14% next month. Find alternative suppliers and compare quotes before the 20th.';
  const voiceDocId = await insertIndexedDoc({
    title: 'Voice Note: PackRight Packaging Price Increase Next Month',
    projectName: 'Voice Memory',
    docType: 'Voice Note',
    content: `Voice Note Transcript (Elena Vance):\n"${voiceTranscript}"\n\nExtracted Context: Packaging supplier PackRight is raising prices by 14% next month; owner requested finding and comparing alternative suppliers before the 20th.`,
    accessLevel: 'PUBLIC',
    authorName: 'Elena Vance',
    createdBy: bossId,
    createdAt: now - 86400_000,
  });

  const voiceNoteId = crypto.randomUUID();
  await pgDb.insert(voiceNotes).values({
    id: voiceNoteId,
    title: 'PackRight Packaging Supplier Price Increase',
    transcript: voiceTranscript,
    category: 'Supplier & Pricing',
    extractedEntitiesJson: JSON.stringify([
      { type: 'Supplier', value: 'PackRight' },
      { type: 'Category', value: 'Packaging' },
      { type: 'Price Change', value: '+14% next month' },
      { type: 'Deadline', value: 'Before the 20th' },
    ]),
    extractedSummary:
      'Usual packaging supplier PackRight is increasing prices by 14% next month; alternative supplier quotes are needed.',
    keyContext:
      'Supplier price increase detected — compare EcoFold Packaging & BoxCraft Local before renewal.',
    sourceDocumentId: voiceDocId,
    accessLevel: 'PUBLIC',
    recordedBy: 'Elena Vance',
    createdBy: bossId,
    createdAt: now - 86400_000,
  });

  await pgDb.insert(reminders).values({
    id: crypto.randomUUID(),
    title: 'Find alternative packaging suppliers before PackRight price hike',
    detail:
      'PackRight is increasing packaging prices by 14% next month. Compare samples and rates from EcoFold Packaging ($0.43/unit) and BoxCraft Local ($0.41/unit).',
    dueLabel: 'Before the 20th',
    priority: 'High',
    status: 'open',
    linkedVoiceNoteId: voiceNoteId,
    sourceDocumentId: voiceDocId,
    accessLevel: 'PUBLIC',
    createdBy: bossId,
    createdAt: now - 86400_000,
  });
}
