import React, { useEffect, useState } from 'react';
import {
  apiFetch,
  formatDate,
  type ContradictionItem,
  type CustomerProfile,
  type GraphData,
  type MemoryDebtItem,
  type NotificationItem,
  type OperationsPlaybook,
  type ReminderItem,
  type ResurrectionAlert,
} from '../lib/api';
import {
  AiHighlight,
  DottedConnector,
  EchoBadge,
  FloatingResurrectionSnippet,
  HandwrittenAnnotation,
} from './EchoMotifs';
import { ArrowRight, ExternalLink, Search, AlertCircle, Users, BookOpen, Mic } from 'lucide-react';

interface HomeBentoViewProps {
  userName: string;
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
  onNavigateTab: (tab: string) => void;
  onQuickAsk: (query: string) => void;
}

export function HomeBentoView({
  userName,
  isBoss,
  onOpenDocument,
  onNavigateTab,
  onQuickAsk,
}: HomeBentoViewProps) {
  const [resurrections, setResurrections] = useState<ResurrectionAlert[]>([]);
  const [debt, setDebt] = useState<MemoryDebtItem[]>([]);
  const [contradictions, setContradictions] = useState<ContradictionItem[]>([]);
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [playbooks, setPlaybooks] = useState<OperationsPlaybook[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const [resData, debtData, conData, graphData, notifData, crmData, pbData, voiceData] = await Promise.all([
        apiFetch<{ resurrections: ResurrectionAlert[] }>('/api/resurrections'),
        apiFetch<{ items: MemoryDebtItem[] }>('/api/memory-debt'),
        apiFetch<{ contradictions: ContradictionItem[] }>('/api/contradictions'),
        apiFetch<GraphData>('/api/graph'),
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiFetch<{ customers: CustomerProfile[] }>('/api/crm/customers'),
        apiFetch<{ playbooks: OperationsPlaybook[] }>('/api/playbooks'),
        apiFetch<{ reminders: ReminderItem[] }>('/api/voice-notes'),
      ]);
      setResurrections(resData.resurrections);
      setDebt(debtData.items);
      setContradictions(conData.contradictions);
      setGraph(graphData);
      setNotifications(notifData.notifications);
      setCustomers(crmData.customers);
      setPlaybooks(pbData.playbooks);
      setReminders(voiceData.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace home');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  async function handleSnippetAction(alertId: string, action: 'reopened' | 'saved') {
    await apiFetch(`/api/resurrections/${alertId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }).catch(() => {});
    await loadDashboard();
  }

  const featuredAlert = resurrections.find((r) => r.status === 'open') || resurrections[0] || null;
  const openContradictions = contradictions.filter((c) => c.status === 'open');
  const sortedDebt = [...debt].sort((a, b) => b.total_score - a.total_score);

  return (
    <div className="space-y-6 echo-animate-in">
      {/* Calm editorial header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#78746B] dark:text-slate-400">
            Demo dataset · Workspace Overview
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Welcome back, {userName.split(' ')[0]}. Here is what{' '}
            <AiHighlight>may now be viable</AiHighlight>
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigateTab('upload')}
          className="echo-pill-dark px-4 py-2 text-xs font-medium whitespace-nowrap self-start sm:self-auto"
        >
          Upload new evidence
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 echo-card-lg h-72 animate-pulse" />
          <div className="lg:col-span-4 echo-card-lg h-72 animate-pulse" />
          <div className="lg:col-span-7 echo-card-lg h-64 animate-pulse" />
          <div className="lg:col-span-5 echo-card-lg h-64 animate-pulse" />
        </div>
      ) : (
        /* 12-Column Warm Paper Bento Grid (Section 12.2) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* BENTO 1 (8 cols): Flagship Decision Resurrection + Floating Snippet + Single Handwritten Note */}
          <section className="lg:col-span-8 echo-card-lg p-6 sm:p-7 relative flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <EchoBadge variant="inferred" label="Inferred" />
                <EchoBadge
                  variant={featuredAlert?.status === 'reopened' ? 'sourced' : 'awaiting'}
                  label={featuredAlert?.status === 'reopened' ? 'Reopened' : 'Awaiting review'}
                />
                {isBoss && featuredAlert?.access_level === 'VAULT' && <EchoBadge variant="vault" />}
              </div>

              {/* At most ONE hand-written Caveat annotation per screen */}
              <HandwrittenAnnotation text="Forgotten 8 months ago" />
            </div>

            {featuredAlert ? (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-end">
                <div className="md:col-span-7 space-y-3">
                  <p className="text-xs font-medium text-[#E5352B] dark:text-neutral-300">
                    A previously rejected option may now be viable · {featuredAlert.affected_project}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#141413] dark:text-white leading-snug">
                    {featuredAlert.rejected_option}
                  </h2>
                  <p className="text-sm text-[#57544D] dark:text-slate-300 leading-relaxed">
                    Rejected in <strong className="text-[#141413] dark:text-white">{featuredAlert.original_decision}</strong>{' '}
                    because {featuredAlert.rejection_reason.toLowerCase()}.
                  </p>
                  <blockquote className="text-xs text-[#57544D] dark:text-slate-300 bg-[#F5F4EF] dark:bg-white/5 border border-[#E6E3DA] dark:border-white/10 rounded-xl px-3.5 py-2.5 italic">
                    &ldquo;{featuredAlert.evidence_quote}&rdquo;
                  </blockquote>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigateTab('resurrection')}
                      className="echo-pill-dark px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      Inspect full trail
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(featuredAlert.trigger_document_id)}
                      className="text-xs font-medium text-[#141413] dark:text-slate-200 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Open source
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Floating Snippet Card overlapping inside the Bento corner */}
                <div className="md:col-span-5 flex md:justify-end">
                  <FloatingResurrectionSnippet
                    optionName={featuredAlert.rejected_option.split(' ')[0]}
                    status={featuredAlert.status}
                    onSelectReopen={() => void handleSnippetAction(featuredAlert.id, 'reopened')}
                    onSelectSave={() => void handleSnippetAction(featuredAlert.id, 'saved')}
                  />
                </div>
              </div>
            ) : (
              <div className="py-6 space-y-2">
                <p className="text-base font-semibold text-[#141413] dark:text-white">
                  No abandoned options currently triggered
                </p>
                <p className="text-sm text-[#57544D] dark:text-slate-300">
                  Upload a new engineering report or release note to check if past assumptions changed.
                </p>
              </div>
            )}
          </section>

          {/* BENTO 2 (4 cols): Memory Debt Snapshot */}
          <section className="lg:col-span-4 echo-card-lg p-6 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#141413] dark:text-white">Memory Debt</h2>
                <EchoBadge variant="sourced" label="Transparent" />
              </div>

              <div className="space-y-3">
                {sortedDebt.slice(0, 3).map((item) => {
                  const tone =
                    item.rating === 'High'
                      ? 'text-[#E5352B] dark:text-red-400'
                      : item.rating === 'Medium'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-300';
                  return (
                    <div
                      key={item.shadow_id}
                      className="pb-3 border-b border-[#E6E3DA] dark:border-white/10 last:border-b-0 last:pb-0 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#141413] dark:text-white truncate">
                          {item.project_name}
                        </span>
                        <span className={`font-semibold whitespace-nowrap ${tone}`}>
                          {item.rating} · <span className="font-mono tabular-nums">{item.total_score}</span>
                        </span>
                      </div>
                      <p className="text-xs text-[#57544D] dark:text-slate-400 line-clamp-2">
                        {item.reasons[0]?.label || 'No debt factors recorded'}
                        {item.reasons.length > 1 ? ` (+${item.reasons.length - 1} more)` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('debt')}
              className="echo-pill-dark px-4 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap w-full"
            >
              View full Memory Debt breakdown
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* BENTO 3 (7 cols): Pale Lavender App-Mock Preview Panel — Quick Ask + Mini Knowledge Graph */}
          <section className="lg:col-span-7 rounded-[28px] bg-[var(--bg-lavender)] border border-[#DFDCF2] dark:border-[#262626] p-6 flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#141413] dark:text-white">
                  Ask NeXus &amp; Connected Memory
                </h2>
                <p className="text-xs text-[#57544D] dark:text-slate-300 mt-0.5">
                  Search permitted history with cited answers beside your live decision graph.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('graph')}
                className="echo-pill-dark px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
              >
                Explore graph
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
              {/* Left mock search form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (quickPrompt.trim()) onQuickAsk(quickPrompt.trim());
                }}
                className="md:col-span-6 bg-white dark:bg-[#1E1E1E] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-[20px] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <label htmlFor="home-quick-ask" className="text-xs font-semibold text-[#141413] dark:text-white">
                    Ask a question about past work
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#78746B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="home-quick-ask"
                      type="text"
                      value={quickPrompt}
                      onChange={(e) => setQuickPrompt(e.target.value)}
                      placeholder="Why did Project Alpha reject EdgeStream?"
                      className="w-full pl-8 pr-3 py-2 text-xs bg-[#F5F4EF] dark:bg-[#121212] border border-[#E6E3DA] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white placeholder:text-[#78746B] dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#78746B] dark:text-neutral-400">Every claim cites a source</span>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-medium hover:opacity-90 whitespace-nowrap"
                  >
                    Ask NeXus
                  </button>
                </div>
              </form>

              {/* Right mini dotted-connection graph preview */}
              <div
                onClick={() => onNavigateTab('graph')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onNavigateTab('graph');
                }}
                className="md:col-span-6 bg-white dark:bg-[#1E1E1E] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-[20px] p-4 cursor-pointer hover:border-[#C9C4B7] dark:hover:border-[#404040] transition-colors flex flex-col justify-between"
              >
                <svg viewBox="0 0 260 120" className="w-full h-28" aria-label="Mini knowledge graph preview">
                  {/* Solid confirmed link */}
                  <line x1="42" y1="36" x2="132" y2="28" stroke="#57544D" strokeWidth="1.4" />
                  <line x1="42" y1="36" x2="112" y2="90" stroke="#57544D" strokeWidth="1.4" />
                  {/* Dotted AI-suggested link */}
                  <line
                    x1="132"
                    y1="28"
                    x2="218"
                    y2="68"
                    stroke="#E5352B"
                    strokeWidth="1.6"
                    strokeDasharray="3 4"
                  />
                  <line
                    x1="112"
                    y1="90"
                    x2="218"
                    y2="68"
                    stroke="#E5352B"
                    strokeWidth="1.4"
                    strokeDasharray="3 4"
                  />
                  {/* Nodes with coral soft halos */}
                  {[
                    { x: 42, y: 36, label: 'Alpha ADR' },
                    { x: 132, y: 28, label: 'Beta Report' },
                    { x: 112, y: 90, label: 'Orion Fix' },
                    { x: 218, y: 68, label: 'Reconsider' },
                  ].map((n) => (
                    <g key={n.label}>
                      <circle cx={n.x} cy={n.y} r="10" fill="#E5352B" fillOpacity="0.14" />
                      <circle cx={n.x} cy={n.y} r="4.2" fill="#E5352B" />
                      <text
                        x={n.x}
                        y={n.y + 19}
                        textAnchor="middle"
                        className="fill-[#57544D] dark:fill-slate-300"
                        fontSize="9"
                        fontFamily="DM Sans, sans-serif"
                      >
                        {n.label}
                      </text>
                    </g>
                  ))}
                </svg>
                <div className="flex items-center justify-between text-[11px] text-[#78746B] dark:text-slate-400 pt-1">
                  <span className="font-mono tabular-nums">
                    {graph?.nodes.length || 0} nodes · {graph?.edges.length || 0} links
                  </span>
                  <span>Solid: confirmed · Dotted: suggested</span>
                </div>
              </div>
            </div>
          </section>

          {/* BENTO 4 (5 cols): Open Contradictions & Recent Activity */}
          <section className="lg:col-span-5 echo-card-lg p-6 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#141413] dark:text-white">
                  Contradictions &amp; Recent Activity
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-slate-400">
                  {openContradictions.length} open
                </span>
              </div>

              {openContradictions[0] && (
                <div className="p-3.5 rounded-2xl bg-[#F5F4EF] dark:bg-white/5 border border-[#E6E3DA] dark:border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E5352B] dark:text-red-400">
                      Possible conflict · {openContradictions[0].topic}
                    </span>
                    <EchoBadge variant="awaiting" label="Possible" />
                  </div>
                  <p className="text-xs text-[#57544D] dark:text-slate-300 line-clamp-2">
                    {openContradictions[0].title_a} vs. {openContradictions[0].title_b}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('contradictions')}
                    className="text-xs font-medium text-[#141413] dark:text-white hover:underline inline-flex items-center gap-1"
                  >
                    Review conflict
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              <DottedConnector label="recent activity" />

              <div className="space-y-2.5">
                {notifications.slice(0, 3).map((n) => (
                  <div key={n.id} className="flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-[#141413] dark:text-white truncate">{n.title}</p>
                      <p className="text-[#78746B] dark:text-slate-400 truncate">{n.body}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[#78746B] dark:text-slate-400 tabular-nums shrink-0">
                      {formatDate(n.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigateTab('premortem')}
                className="echo-pill-dark px-3.5 py-2 text-xs font-medium flex-1 whitespace-nowrap"
              >
                Run Premortem
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('sources')}
                className="px-3.5 py-2 rounded-full border border-[#D4CFC2] dark:border-white/20 text-xs font-medium text-[#141413] dark:text-white hover:bg-[#EFEDE6] dark:hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                All sources
              </button>
            </div>
          </section>

          {/* BENTO 5 (4 cols): Lightweight Memory-Powered CRM */}
          <section className="lg:col-span-4 echo-card-lg p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#E5352B] dark:text-neutral-200" />
                  <h2 className="text-base font-bold text-[#141413] dark:text-white">Customer Memory</h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-neutral-400">
                  {customers.length} profiles
                </span>
              </div>
              <p className="text-xs text-[#57544D] dark:text-neutral-300 leading-relaxed">
                Authorized purchase history, preferences, requirements, and pending complaints ready before a customer
                returns.
              </p>
              {customers[0] && (
                <div className="p-3 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-1">
                  <p className="text-xs font-semibold text-[#141413] dark:text-white truncate">
                    {customers[0].name} · {customers[0].company_or_segment}
                  </p>
                  <p className="text-[11px] text-[#57544D] dark:text-neutral-400 line-clamp-2">
                    {customers[0].pending_complaints[0] || customers[0].last_visit_summary}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('crm')}
              className="echo-pill-dark px-4 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap w-full"
            >
              Open Customer Memory
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* BENTO 6 (4 cols): Employee Continuity Playbooks */}
          <section className="lg:col-span-4 echo-card-lg p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#E5352B] dark:text-neutral-200" />
                  <h2 className="text-base font-bold text-[#141413] dark:text-white">Operations Playbooks</h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-neutral-400">
                  {playbooks.length} saved
                </span>
              </div>
              <p className="text-xs text-[#57544D] dark:text-neutral-300 leading-relaxed">
                Equipment, inventory, customer handling, and recurring fixes preserved even when experienced staff
                transition.
              </p>
              {playbooks[0] && (
                <div className="p-3 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-1">
                  <p className="text-xs font-semibold text-[#141413] dark:text-white truncate">{playbooks[0].title}</p>
                  <p className="text-[11px] text-[#57544D] dark:text-neutral-400">
                    Owner: {playbooks[0].owner_name} ({playbooks[0].owner_status}) · {playbooks[0].dependency_risk} risk
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('playbooks')}
              className="echo-pill-dark px-4 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap w-full"
            >
              View Playbooks
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* BENTO 7 (4 cols): Voice Notes & Business Assistant */}
          <section className="lg:col-span-4 echo-card-lg p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic className="w-4 h-4 text-[#E5352B] dark:text-neutral-200" />
                  <h2 className="text-base font-bold text-[#141413] dark:text-white">Voice Notes &amp; Reminders</h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-neutral-400">
                  {reminders.filter((r) => r.status === 'open').length} open
                </span>
              </div>
              <p className="text-xs text-[#57544D] dark:text-neutral-300 leading-relaxed">
                Speak updates on supplier prices or deliveries. NeXus extracts memory, creates reminders, and answers
                supplier queries with proof.
              </p>
              <button
                type="button"
                onClick={() => onQuickAsk('Which supplier gave us the best deal for flour last month?')}
                className="w-full text-left p-3 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] hover:border-[#141413] dark:hover:border-neutral-400 transition-colors"
              >
                <p className="text-[11px] font-semibold text-[#E5352B] dark:text-neutral-200">Quick Business Query</p>
                <p className="text-xs text-[#141413] dark:text-white mt-0.5">
                  &ldquo;Which supplier gave us the best deal for flour last month?&rdquo;
                </p>
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('voice')}
              className="px-4 py-2 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap w-full"
            >
              <Mic className="w-3.5 h-3.5" />
              Record Voice Note
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
