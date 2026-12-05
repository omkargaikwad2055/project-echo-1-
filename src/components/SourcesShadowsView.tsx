import React, { useEffect, useState } from 'react';
import { apiFetch, formatDate, type DecisionShadow, type DocumentSummary } from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import { Search, ExternalLink, Check, AlertCircle } from 'lucide-react';

interface SourcesShadowsViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
}

export function SourcesShadowsView({ isBoss, onOpenDocument }: SourcesShadowsViewProps) {
  const [subTab, setSubTab] = useState<'sources' | 'shadows'>('sources');
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [shadows, setShadows] = useState<DecisionShadow[]>([]);
  const [filterText, setFilterText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outcomeEditId, setOutcomeEditId] = useState<string | null>(null);
  const [outcomeInput, setOutcomeInput] = useState('');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [docsRes, shRes] = await Promise.all([
        apiFetch<{ documents: DocumentSummary[] }>('/api/documents'),
        apiFetch<{ shadows: DecisionShadow[] }>('/api/shadows'),
      ]);
      setDocs(docsRes.documents);
      setShadows(shRes.shadows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sources and shadows');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function confirmShadow(id: string) {
    try {
      await apiFetch(`/api/shadows/${id}/confirm`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm decision shadow');
    }
  }

  async function saveActualOutcome(id: string) {
    if (!outcomeInput.trim()) return;
    try {
      await apiFetch(`/api/shadows/${id}/outcome`, {
        method: 'PATCH',
        body: JSON.stringify({ actualOutcome: outcomeInput.trim() }),
      });
      setOutcomeEditId(null);
      setOutcomeInput('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record outcome');
    }
  }

  const q = filterText.trim().toLowerCase();
  const filteredDocs = docs.filter(
    (d) =>
      !q ||
      d.title.toLowerCase().includes(q) ||
      (d.project_name || '').toLowerCase().includes(q) ||
      d.doc_type.toLowerCase().includes(q)
  );
  const filteredShadows = shadows.filter(
    (s) =>
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.project_name.toLowerCase().includes(q) ||
      s.selected_option.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#78746B] dark:text-slate-400">Demo data included</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Sources &amp; Decision Shadows
          </h1>
          <p className="text-sm text-[#57544D] dark:text-slate-300">
            Browse permitted documents and structured Decision Shadows capturing rejected alternatives, assumptions,
            and outcomes.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('sources')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              subTab === 'sources'
                ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                : 'text-[#57544D] dark:text-neutral-400'
            }`}
          >
            Sources ({docs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('shadows')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              subTab === 'shadows'
                ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                : 'text-[#57544D] dark:text-neutral-400'
            }`}
          >
            Decision Shadows ({shadows.length})
          </button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#78746B] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter by title, project, or type..."
          className="w-full pl-11 pr-4 py-2 text-sm bg-white dark:bg-white/6 border border-[#E6E3DA] dark:border-white/15 rounded-full text-[#141413] dark:text-white placeholder:text-[#78746B] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="echo-card-lg p-6 h-56 animate-pulse" />
      ) : subTab === 'sources' ? (
        <div className="echo-card-lg overflow-hidden">
          {filteredDocs.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#57544D] dark:text-slate-300">
              No matching sources found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E3DA] dark:border-white/10 bg-[#F5F4EF]/70 dark:bg-white/5 text-xs font-medium text-[#78746B] dark:text-slate-400">
                    <th className="py-3.5 px-5">Title</th>
                    <th className="py-3.5 px-4">Project</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-4">Author</th>
                    <th className="py-3.5 px-4 text-right">Date</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E3DA] dark:divide-white/10 text-sm">
                  {filteredDocs.map((d) => (
                    <tr key={d.id} className="hover:bg-[#F5F4EF]/60 dark:hover:bg-white/5 transition-colors">
                      <td className="py-3.5 px-5 font-medium text-[#141413] dark:text-white">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{d.title}</span>
                          {isBoss && d.access_level === 'VAULT' && (
                            <EchoBadge variant="vault" label="Hidden Vault" />
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[#57544D] dark:text-slate-300">
                        {d.project_name || 'General'}
                      </td>
                      <td className="py-3.5 px-4 text-[#57544D] dark:text-slate-300">{d.doc_type}</td>
                      <td className="py-3.5 px-4 text-[#57544D] dark:text-slate-300">{d.author_name}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-[#78746B] dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatDate(d.created_at)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(d.id)}
                          className="echo-pill-dark inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                        >
                          Open source
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredShadows.length === 0 ? (
            <div className="echo-card-lg p-10 text-center text-sm text-[#57544D] dark:text-slate-300">
              No Decision Shadows match this filter.
            </div>
          ) : (
            filteredShadows.map((s) => (
              <article key={s.id} className="echo-card-lg p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {s.confirmation_status === 'suggested' ? (
                        <EchoBadge variant="awaiting" label="Awaiting review" />
                      ) : (
                        <EchoBadge
                          variant="sourced"
                          label={s.confirmation_status === 'reopened' ? 'Reopened' : 'Confirmed'}
                        />
                      )}
                      {isBoss && s.access_level === 'VAULT' && (
                        <EchoBadge variant="vault" label="Hidden Vault" />
                      )}
                      <span className="text-xs text-[#78746B] dark:text-slate-400">
                        {s.project_name} · Teams: {s.affected_teams.join(', ') || 'Unassigned'}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-[#141413] dark:text-white">
                      {s.confirmation_status === 'suggested' ? (
                        <AiHighlight>{s.title}</AiHighlight>
                      ) : (
                        s.title
                      )}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {s.confirmation_status === 'suggested' && (
                      <button
                        type="button"
                        onClick={() => confirmShadow(s.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Confirm
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDocument(s.document_id)}
                      className="echo-pill-dark inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-[#E6E3DA] dark:border-white/10 text-sm">
                  <div>
                    <p className="text-xs font-medium text-[#78746B] dark:text-slate-400 mb-1">Selected Option</p>
                    <p className="font-semibold text-[#141413] dark:text-white">{s.selected_option}</p>
                    {s.constraints_text && (
                      <p className="text-xs text-[#57544D] dark:text-slate-300 mt-1.5">
                        <strong>Constraints:</strong> {s.constraints_text}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-medium text-[#78746B] dark:text-slate-400 mb-1">
                      Rejected Alternatives
                    </p>
                    {s.rejected_alternatives.length === 0 ? (
                      <p className="text-[#78746B] dark:text-slate-400 italic">None recorded</p>
                    ) : (
                      <ul className="space-y-2">
                        {s.rejected_alternatives.map((rej, idx) => (
                          <li key={idx} className="text-[#57544D] dark:text-slate-300">
                            <span className="font-semibold text-[#141413] dark:text-white">{rej.option}</span> —{' '}
                            {rej.rejection_reason}.
                            <div className="text-xs text-[#E5352B] dark:text-neutral-300 mt-0.5">
                              Reconsider if: {rej.reconsideration_conditions}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-[#E6E3DA] dark:border-white/10 text-sm">
                  <div>
                    <p className="text-xs font-medium text-[#78746B] dark:text-slate-400 mb-1">
                      Original Assumptions
                    </p>
                    {s.original_assumptions.length === 0 ? (
                      <p className="text-[#78746B] dark:text-slate-400 italic">None recorded</p>
                    ) : (
                      <ul className="space-y-1.5 text-[#141413] dark:text-slate-200">
                        {s.original_assumptions.map((a) => (
                          <li key={a.id}>
                            {a.statement}{' '}
                            <span className="text-xs font-mono text-[#78746B] dark:text-slate-400 tabular-nums">
                              (review {a.review_date} · {a.current_status})
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#78746B] dark:text-slate-400">
                      Expected vs. Actual Outcome
                    </p>
                    <p className="text-[#57544D] dark:text-slate-300">
                      <strong className="text-[#141413] dark:text-white">Expected:</strong>{' '}
                      {s.expected_outcome || 'Not specified'}
                    </p>
                    {s.actual_outcome ? (
                      <p className="text-[#141413] dark:text-white">
                        <strong>Actual:</strong> {s.actual_outcome}
                      </p>
                    ) : outcomeEditId === s.id ? (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={outcomeInput}
                          onChange={(e) => setOutcomeInput(e.target.value)}
                          placeholder="Record observed outcome..."
                          className="flex-1 px-3 py-1.5 text-xs bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => saveActualOutcome(s.id)}
                          className="echo-pill-dark px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setOutcomeEditId(null)}
                          className="px-2 py-1.5 text-xs text-[#57544D] dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-amber-700 dark:text-amber-300 font-medium">
                          Outcome not yet compared
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setOutcomeEditId(s.id);
                            setOutcomeInput('');
                          }}
                          className="text-[#E5352B] dark:text-neutral-200 font-medium hover:underline"
                        >
                          Record actual outcome
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}
