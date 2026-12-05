import React, { useEffect, useState } from 'react';
import { apiFetch, formatDate, type ContradictionItem, type GraphData } from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import { ExternalLink, CheckCircle2, AlertCircle, Search } from 'lucide-react';

interface ContradictionsViewProps {
  onOpenDocument: (docId: string) => void;
}

export function ContradictionsView({ onOpenDocument }: ContradictionsViewProps) {
  const [items, setItems] = useState<ContradictionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ contradictions: ContradictionItem[] }>('/api/contradictions');
      setItems(res.contradictions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load contradictions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function resolve(id: string) {
    try {
      await apiFetch(`/api/contradictions/${id}/resolve`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resolve contradiction');
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
          Possible Contradictions
        </h1>
        <p className="text-sm text-[#57544D] dark:text-slate-300">
          Conflicting claims across policies, RFCs, and engineering records stay marked as possible until reviewed by a
          human.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="echo-card-lg h-40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="echo-card-lg p-10 text-center text-sm text-[#57544D] dark:text-slate-300">
          No contradictions detected in your permitted sources.
        </div>
      ) : (
        <div className="space-y-5">
          {items.map((c) => (
            <article key={c.id} className="echo-card-lg p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#78746B] dark:text-slate-400">
                    <EchoBadge
                      variant={c.status === 'open' ? 'awaiting' : 'sourced'}
                      label={c.status === 'open' ? 'Possible conflict' : 'Resolved'}
                    />
                    <span className="font-semibold text-[#E5352B] dark:text-red-400">
                      Severity: {c.severity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatDate(c.created_at)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-[#141413] dark:text-white">{c.topic}</h2>
                </div>

                {c.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => resolve(c.id)}
                    className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    Mark Resolved
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[#E6E3DA] dark:border-white/10 text-sm">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141413] dark:text-white">{c.title_a}</span>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(c.doc_a_id)}
                      className="inline-flex items-center gap-1 text-xs text-[#E5352B] dark:text-neutral-200 font-medium hover:underline whitespace-nowrap"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[#141413] dark:text-neutral-200 bg-[#F5F4EF] dark:bg-[#1C1C1C] p-3.5 rounded-2xl border border-[#E6E3DA] dark:border-[#2E2E2E]">
                    &ldquo;{c.claim_a}&rdquo;
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141413] dark:text-white">{c.title_b}</span>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(c.doc_b_id)}
                      className="inline-flex items-center gap-1 text-xs text-[#E5352B] dark:text-neutral-200 font-medium hover:underline whitespace-nowrap"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[#141413] dark:text-slate-200 bg-[#F5F4EF] dark:bg-white/5 p-3.5 rounded-2xl border border-[#E6E3DA] dark:border-white/10">
                    &ldquo;{c.claim_b}&rdquo;
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

interface KnowledgeGraphViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
}

export function KnowledgeGraphView({ isBoss, onOpenDocument }: KnowledgeGraphViewProps) {
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph');
  const [relFilter, setRelFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [nodeSearch, setNodeSearch] = useState('');
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<GraphData>('/api/graph')
      .then((res) => {
        setGraph(res);
        if (res.nodes.length > 0) setSelectedNodeKey(res.nodes[0].key);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load knowledge graph'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="echo-card-lg h-96 animate-pulse" />;
  }

  if (error || !graph) {
    return (
      <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200">
        {error || 'Unable to load graph'}
      </div>
    );
  }

  const projects = Array.from(new Set(graph.nodes.map((n) => n.project))).sort();
  const relTypes = Array.from(new Set(graph.edges.map((e) => e.rel_type)));

  const q = nodeSearch.trim().toLowerCase();
  const visibleNodes = graph.nodes.filter(
    (n) =>
      (projectFilter === 'all' || n.project === projectFilter) &&
      (!q || n.label.toLowerCase().includes(q) || n.project.toLowerCase().includes(q))
  );
  const visibleNodeKeys = new Set(visibleNodes.map((n) => n.key));

  const filteredEdges = graph.edges.filter(
    (e) =>
      (relFilter === 'all' || e.rel_type === relFilter) &&
      visibleNodeKeys.has(`${e.source_type}:${e.source_id}`) &&
      visibleNodeKeys.has(`${e.target_type}:${e.target_id}`)
  );

  const nodeMap = new Map(graph.nodes.map((n) => [n.key, n]));

  const width = 760;
  const height = 460;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 275;
  const ry = 175;
  const positions = new Map<string, { x: number; y: number }>();

  visibleNodes.forEach((n, idx) => {
    const angle = (2 * Math.PI * idx) / Math.max(visibleNodes.length, 1) - Math.PI / 2;
    positions.set(n.key, {
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    });
  });

  const selectedNode = selectedNodeKey ? nodeMap.get(selectedNodeKey) : null;
  const selectedConnections = selectedNode
    ? graph.edges.filter(
        (e) =>
          `${e.source_type}:${e.source_id}` === selectedNode.key ||
          `${e.target_type}:${e.target_id}` === selectedNode.key
      )
    : [];

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Knowledge Graph
          </h1>
          <p className="text-sm text-[#57544D] dark:text-slate-300">
            Confirmed links appear <strong className="text-[#141413] dark:text-white">solid</strong>; AI-suggested
            links appear <AiHighlight className="text-xs">dotted &amp; labeled</AiHighlight>. Showing{' '}
            <span className="font-mono tabular-nums">{visibleNodes.length}</span> nodes and{' '}
            <span className="font-mono tabular-nums">{filteredEdges.length}</span> connections.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('graph')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              viewMode === 'graph'
                ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                : 'text-[#57544D] dark:text-neutral-400'
            }`}
          >
            Graph View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              viewMode === 'table'
                ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                : 'text-[#57544D] dark:text-neutral-400'
            }`}
          >
            Table View
          </button>
        </div>
      </div>

      {/* Filters Row (Section 8.7) */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[#78746B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={nodeSearch}
            onChange={(e) => setNodeSearch(e.target.value)}
            placeholder="Find a node..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <select
          aria-label="Filter by project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-3.5 py-1.5 text-xs bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white"
        >
          <option value="all">All projects</option>
          {projects.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by relationship"
          value={relFilter}
          onChange={(e) => setRelFilter(e.target.value)}
          className="px-3.5 py-1.5 text-xs bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white"
        >
          <option value="all">All link types</option>
          {relTypes.map((rt) => (
            <option key={rt} value={rt}>
              {rt}
            </option>
          ))}
        </select>
      </div>

      {viewMode === 'graph' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Graph Canvas */}
          <div className="lg:col-span-8 echo-card-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#57544D] dark:text-slate-300 px-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="echo-dot-node" />
                Node
              </span>
              <span>— Solid: Confirmed link</span>
              <span>┄ Dotted: AI-suggested link</span>
            </div>

            <div className="overflow-x-auto flex-1">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full min-w-[560px] h-[420px] rounded-2xl bg-[#F5F4EF] dark:bg-[#0A0A0A] border border-[#E6E3DA] dark:border-[#262626]"
              >
                {filteredEdges.map((edge) => {
                  const p1 = positions.get(`${edge.source_type}:${edge.source_id}`);
                  const p2 = positions.get(`${edge.target_type}:${edge.target_id}`);
                  if (!p1 || !p2) return null;
                  const isSuggested = edge.rel_type === 'reconsider_if' || edge.rel_type === 'similar_to';
                  const isConflict = edge.rel_type === 'contradicts';
                  const stroke = isConflict ? '#E5352B' : isSuggested ? '#A3A3A3' : '#737373';
                  const mx = (p1.x + p2.x) / 2;
                  const my = (p1.y + p2.y) / 2;

                  return (
                    <g key={edge.id}>
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={stroke}
                        strokeWidth={isSuggested ? 1.7 : 1.4}
                        strokeDasharray={isSuggested ? '4 4' : undefined}
                        strokeOpacity={0.78}
                      />
                      <text
                        x={mx}
                        y={my - 5}
                        textAnchor="middle"
                        fill={stroke}
                        fontSize="9.5"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {edge.rel_type} ({isSuggested ? 'suggested' : 'confirmed'})
                      </text>
                    </g>
                  );
                })}

                {visibleNodes.map((node) => {
                  const p = positions.get(node.key);
                  if (!p) return null;
                  const isSelected = selectedNodeKey === node.key;
                  const dotFill =
                    isBoss && node.access_level === 'VAULT'
                      ? '#B91C1C'
                      : node.kind === 'shadow'
                        ? '#E5352B'
                        : '#737373';
                  const shortLabel = node.label.length > 22 ? `${node.label.slice(0, 22)}…` : node.label;
                  const textAnchor = p.x < cx - 30 ? 'end' : p.x > cx + 30 ? 'start' : 'middle';
                  const dx = p.x < cx - 30 ? -14 : p.x > cx + 30 ? 14 : 0;
                  const dy = p.x >= cx - 30 && p.x <= cx + 30 ? (p.y < cy ? -15 : 22) : 4;

                  return (
                    <g
                      key={node.key}
                      onClick={() => setSelectedNodeKey(node.key)}
                      className="cursor-pointer"
                    >
                      {/* Soft coral/accent halo per Section 12.2 */}
                      <circle cx={p.x} cy={p.y} r={isSelected ? 15 : 11} fill={dotFill} fillOpacity={isSelected ? 0.24 : 0.13} />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={isSelected ? 6.5 : 5}
                        fill={dotFill}
                        stroke="#FFFFFF"
                        strokeWidth={1.8}
                      />
                      <text
                        x={p.x + dx}
                        y={p.y + dy}
                        textAnchor={textAnchor}
                        className="fill-[#141413] dark:fill-slate-100"
                        fontSize="10.5"
                        fontWeight={isSelected ? 700 : 500}
                      >
                        {shortLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Interactive Node Side Panel (Section 8.7) */}
          <aside className="lg:col-span-4 echo-card-lg p-6 flex flex-col justify-between gap-4">
            {selectedNode ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <EchoBadge
                    variant={selectedNode.kind === 'shadow' ? 'inferred' : 'sourced'}
                    label={selectedNode.kind === 'shadow' ? 'Decision Shadow' : 'Document'}
                  />
                  {isBoss && selectedNode.access_level === 'VAULT' && (
                    <EchoBadge variant="vault" label="Hidden Vault" />
                  )}
                </div>

                <div>
                  <h2 className="text-lg font-bold text-[#141413] dark:text-white leading-snug">
                    {selectedNode.label}
                  </h2>
                  <p className="text-xs text-[#78746B] dark:text-slate-400 mt-1">
                    Project: {selectedNode.project}
                    {selectedNode.status ? ` · Status: ${selectedNode.status}` : ''}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#E6E3DA] dark:border-white/10 space-y-2.5">
                  <p className="text-xs font-semibold text-[#78746B] dark:text-slate-400">
                    Connected Links ({selectedConnections.length})
                  </p>
                  {selectedConnections.length === 0 ? (
                    <p className="text-xs text-[#78746B] dark:text-slate-400">No direct links recorded yet.</p>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {selectedConnections.map((e) => (
                        <li
                          key={e.id}
                          className="p-2.5 rounded-xl bg-[#F5F4EF] dark:bg-white/5 border border-[#E6E3DA] dark:border-white/10"
                        >
                          <span className="font-mono font-semibold text-[#E5352B] dark:text-neutral-200">
                            {e.rel_type}
                          </span>
                          <p className="text-[#57544D] dark:text-slate-300 mt-0.5">{e.reason}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#57544D] dark:text-slate-300">Select a node on the canvas to inspect it.</p>
            )}

            {selectedNode && (
              <button
                type="button"
                onClick={() =>
                  onOpenDocument(
                    selectedNode.kind === 'shadow' ? selectedNode.document_id || selectedNode.id : selectedNode.id
                  )
                }
                className="echo-pill-dark w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium whitespace-nowrap"
              >
                Open original source
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </aside>
        </div>
      ) : (
        <div className="echo-card-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6E3DA] dark:border-white/10 bg-[#F5F4EF]/70 dark:bg-white/5 text-xs font-medium text-[#78746B] dark:text-slate-400">
                  <th className="py-3.5 px-5">Source Node</th>
                  <th className="py-3.5 px-4">Relationship</th>
                  <th className="py-3.5 px-4">Link Status</th>
                  <th className="py-3.5 px-4">Target Node</th>
                  <th className="py-3.5 px-5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E3DA] dark:divide-white/10 text-sm">
                {filteredEdges.map((edge) => {
                  const src = nodeMap.get(`${edge.source_type}:${edge.source_id}`);
                  const tgt = nodeMap.get(`${edge.target_type}:${edge.target_id}`);
                  const isSuggested = edge.rel_type === 'reconsider_if' || edge.rel_type === 'similar_to';
                  return (
                    <tr key={edge.id} className="hover:bg-[#F5F4EF]/60 dark:hover:bg-white/5">
                      <td className="py-3.5 px-5 font-medium text-[#141413] dark:text-white">
                        {src?.label || edge.source_id}
                        {isBoss && edge.access_level === 'VAULT' && (
                          <span className="ml-2">
                            <EchoBadge variant="vault" label="Vault" />
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#E5352B] dark:text-neutral-200 whitespace-nowrap">
                        {edge.rel_type}
                      </td>
                      <td className="py-3.5 px-4">
                        <EchoBadge
                          variant={isSuggested ? 'inferred' : 'sourced'}
                          label={isSuggested ? 'Suggested' : 'Confirmed'}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-[#57544D] dark:text-slate-300">
                        {tgt?.label || edge.target_id}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-[#57544D] dark:text-slate-300">{edge.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
