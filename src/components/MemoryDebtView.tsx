import React, { useEffect, useState } from 'react';
import { apiFetch, type MemoryDebtItem } from '../lib/api';
import { EchoBadge } from './EchoMotifs';
import { ExternalLink, AlertCircle } from 'lucide-react';

interface MemoryDebtViewProps {
  onOpenDocument: (docId: string) => void;
  onNavigateTab: (tab: string) => void;
}

export function MemoryDebtView({ onOpenDocument, onNavigateTab }: MemoryDebtViewProps) {
  const [items, setItems] = useState<MemoryDebtItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ratingFilter, setRatingFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');

  useEffect(() => {
    setLoading(true);
    apiFetch<{ items: MemoryDebtItem[] }>('/api/memory-debt')
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to compute memory debt'))
      .finally(() => setLoading(false));
  }, []);

  const visible = items.filter((it) => (ratingFilter === 'All' ? true : it.rating === ratingFilter));

  function handleReasonClick(reason: MemoryDebtItem['reasons'][number], fallbackDocId: string) {
    if (reason.link_type === 'document') {
      onOpenDocument(reason.link_id);
    } else if (reason.link_type === 'resurrection') {
      onNavigateTab('resurrection');
    } else if (reason.link_type === 'contradiction') {
      onNavigateTab('contradictions');
    } else {
      onOpenDocument(fallbackDocId);
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Memory Debt Audit
          </h1>
          <p className="text-sm text-[#57544D] dark:text-slate-300 max-w-2xl">
            Transparent institutional risk ratings for every decision. Every rating lists its exact clickable
            contributing reasons—never an unexplained score.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full self-start sm:self-auto">
          {(['All', 'High', 'Medium', 'Low'] as const).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setRatingFilter(level)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                ratingFilter === level
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400'
              }`}
            >
              {level}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="echo-card-lg h-36 animate-pulse" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="echo-card-lg p-10 text-center text-sm text-[#57544D] dark:text-slate-300">
          No decisions match this Memory Debt rating.
        </div>
      ) : (
        <div className="space-y-5">
          {visible.map((item) => {
            const ratingTone =
              item.rating === 'High'
                ? 'text-[#E5352B] dark:text-red-400'
                : item.rating === 'Medium'
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300';

            return (
              <article key={item.shadow_id} className="echo-card-lg p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#78746B] dark:text-slate-400">
                      <EchoBadge variant="sourced" label={item.project_name} />
                      <span className={`font-semibold ${ratingTone}`}>
                        Memory Debt: {item.rating}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#141413] dark:text-slate-200">
                        {item.total_score} risk pts ({item.reasons.length} factor
                        {item.reasons.length === 1 ? '' : 's'})
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-[#141413] dark:text-white">{item.title}</h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenDocument(item.document_id)}
                    className="echo-pill-dark inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 self-start"
                  >
                    Open source
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                <div className="border-t border-[#E6E3DA] dark:border-white/10 pt-3">
                  {item.reasons.length === 0 ? (
                    <p className="text-sm text-emerald-700 dark:text-emerald-300">
                      All tracked rationale, evidence citations, review dates, and outcome comparisons are healthy.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E6E3DA] dark:divide-white/10">
                      {item.reasons.map((reason, idx) => (
                        <li
                          key={`${reason.code}-${idx}`}
                          className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                        >
                          <div className="space-y-0.5">
                            <p className="font-medium text-[#141413] dark:text-white">
                              {reason.label}{' '}
                              <span className="font-mono text-xs text-[#78746B] dark:text-slate-400 tabular-nums">
                                (+{reason.weight} pts)
                              </span>
                            </p>
                            <p className="text-xs text-[#57544D] dark:text-slate-300">{reason.detail}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleReasonClick(reason, item.document_id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#E5352B] dark:text-neutral-200 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center"
                          >
                            Inspect item
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
