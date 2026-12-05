import React, { useEffect, useState } from 'react';
import { apiFetch, formatDate, type ResurrectionAlert } from '../lib/api';
import {
  AiHighlight,
  DottedConnector,
  EchoBadge,
  FloatingResurrectionSnippet,
  HandwrittenAnnotation,
} from './EchoMotifs';
import { ExternalLink, RotateCcw, Bookmark, XCircle, Edit3, AlertCircle, Upload } from 'lucide-react';

interface ResurrectionViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
  onGoToUpload: () => void;
}

type StatusFilter = 'all' | 'open' | 'reopened' | 'saved' | 'dismissed';

export function ResurrectionView({ isBoss, onOpenDocument, onGoToUpload }: ResurrectionViewProps) {
  const [items, setItems] = useState<ResurrectionAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctionText, setCorrectionText] = useState('');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ resurrections: ResurrectionAlert[] }>('/api/resurrections');
      setItems(data.resurrections);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load resurrections');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleAction(id: string, action: 'reopened' | 'saved' | 'dismissed' | 'corrected', note?: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/api/resurrections/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, correctionNote: note }),
      });
      setCorrectingId(null);
      setCorrectionText('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update resurrection status');
    } finally {
      setBusyId(null);
    }
  }

  const visible = items.filter((it) => (filter === 'all' ? true : it.status === filter));
  const openCount = items.filter((it) => it.status === 'open').length;

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
              Discovery &amp; <AiHighlight>Decision Resurrection</AiHighlight>
            </h1>
            <HandwrittenAnnotation text="Never auto-reopened" />
          </div>
          <p className="text-sm text-[#57544D] dark:text-slate-300 max-w-2xl">
            When new evidence changes the assumptions behind an earlier rejection, NeXus surfaces the abandoned option
            with an auditable trail back to original sources.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-white/8 rounded-full self-start sm:self-auto">
          {(['all', 'open', 'reopened', 'saved', 'dismissed'] as StatusFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors capitalize whitespace-nowrap ${
                filter === key
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400 hover:text-[#141413] dark:hover:text-white'
              }`}
            >
              {key === 'open' ? `Open (${openCount})` : key}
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
          {[1, 2].map((n) => (
            <div key={n} className="echo-card-lg p-6 h-56 animate-pulse" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="echo-card-lg p-12 text-center space-y-3">
          <p className="text-base font-semibold text-[#141413] dark:text-white">
            {filter === 'all' ? 'No resurrected options yet' : `No ${filter} resurrection cards`}
          </p>
          <p className="text-sm text-[#57544D] dark:text-slate-300 max-w-md mx-auto">
            Upload a new project report, release note, or incident summary to automatically check whether assumptions
            behind earlier rejected alternatives have changed.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onGoToUpload}
              className="echo-pill-dark inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Upload Source Document
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {visible.map((alert, idx) => (
            <article key={alert.id} className="echo-card-lg p-6 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <EchoBadge variant="inferred" label="Inferred" />
                  <EchoBadge
                    variant={alert.status === 'reopened' ? 'sourced' : 'awaiting'}
                    label={
                      alert.status === 'open'
                        ? 'Awaiting review'
                        : alert.status === 'reopened'
                          ? 'Reopened by human'
                          : alert.status
                    }
                  />
                  {isBoss && alert.access_level === 'VAULT' && <EchoBadge variant="vault" />}
                </div>
                <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-slate-400">
                  {alert.affected_project} · {formatDate(alert.created_at)}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 space-y-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#E5352B] dark:text-neutral-300">
                      A previously rejected option may now be viable
                    </p>
                    <h2 className="text-2xl font-bold text-[#141413] dark:text-white">{alert.rejected_option}</h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-sm">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-[#78746B] dark:text-neutral-400">Original Decision</p>
                      <p className="font-medium text-[#141413] dark:text-white">{alert.original_decision}</p>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(alert.shadow_document_id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#E5352B] dark:text-neutral-200 hover:underline pt-0.5"
                      >
                        Open original decision
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-[#78746B] dark:text-slate-400">Why It Was Rejected</p>
                      <p className="text-[#57544D] dark:text-slate-300">{alert.rejection_reason}</p>
                    </div>
                  </div>

                  <DottedConnector label="assumption shift detected" />

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs font-medium text-[#78746B] dark:text-slate-400 mb-1.5">
                        Changed Assumptions
                      </p>
                      <ul className="list-disc pl-5 space-y-1 text-[#141413] dark:text-slate-200">
                        {alert.changed_assumptions.map((assumption, aIdx) => (
                          <li key={aIdx}>{assumption}</li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <p className="text-xs font-medium text-[#78746B] dark:text-slate-400">
                          Evidence — {alert.trigger_title}
                        </p>
                        <button
                          type="button"
                          onClick={() => onOpenDocument(alert.trigger_document_id)}
                          className="echo-pill-dark inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                        >
                          Open source
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                      <blockquote className="text-sm text-[#141413] dark:text-slate-200 bg-[#F5F4EF] dark:bg-white/5 px-4 py-3 rounded-2xl border border-[#E6E3DA] dark:border-white/10 italic">
                        &ldquo;{alert.evidence_quote}&rdquo;
                      </blockquote>
                    </div>

                    <p className="text-sm text-[#57544D] dark:text-slate-300">
                      <AiHighlight className="mr-1.5 text-xs font-medium">Suggested next step:</AiHighlight>
                      {alert.recommendation}
                    </p>

                    {alert.correction_note && (
                      <p className="text-xs text-[#57544D] dark:text-slate-300 bg-[#EFEDE6] dark:bg-white/5 px-3 py-2 rounded-xl">
                        <strong className="text-[#141413] dark:text-white">Correction note:</strong>{' '}
                        {alert.correction_note}
                      </p>
                    )}
                  </div>
                </div>

                {/* Floating Preview Selector on first card for signature Warm Paper Bento motif */}
                <div className="lg:col-span-4 flex lg:justify-end">
                  {idx === 0 && (
                    <FloatingResurrectionSnippet
                      optionName={alert.rejected_option.split(' ')[0]}
                      status={alert.status}
                      onSelectReopen={() => void handleAction(alert.id, 'reopened')}
                      onSelectSave={() => void handleAction(alert.id, 'saved')}
                    />
                  )}
                </div>
              </div>

              {correctingId === alert.id && (
                <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 space-y-2">
                  <label
                    htmlFor={`corr-${alert.id}`}
                    className="block text-xs font-medium text-[#57544D] dark:text-slate-300"
                  >
                    Record a human correction note
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id={`corr-${alert.id}`}
                      type="text"
                      value={correctionText}
                      onChange={(e) => setCorrectionText(e.target.value)}
                      placeholder="Clarify which constraint still applies..."
                      className="flex-1 px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                    <button
                      type="button"
                      disabled={!correctionText.trim() || busyId === alert.id}
                      onClick={() => handleAction(alert.id, 'corrected', correctionText.trim())}
                      className="echo-pill-dark px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      Save Correction
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCorrectingId(null);
                        setCorrectionText('');
                      }}
                      className="px-3 py-2 text-xs font-medium text-[#57544D] dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={busyId === alert.id || alert.status === 'reopened'}
                  onClick={() => handleAction(alert.id, 'reopened')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#E5352B] dark:bg-white hover:opacity-90 disabled:opacity-50 text-white dark:text-black text-xs font-medium transition-opacity whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reopen decision
                </button>
                <button
                  type="button"
                  disabled={busyId === alert.id || alert.status === 'saved'}
                  onClick={() => handleAction(alert.id, 'saved')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#D4CFC2] dark:border-white/20 hover:bg-[#EFEDE6] dark:hover:bg-white/10 disabled:opacity-50 text-[#141413] dark:text-white text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  disabled={busyId === alert.id || alert.status === 'dismissed'}
                  onClick={() => handleAction(alert.id, 'dismissed')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#D4CFC2] dark:border-white/20 hover:bg-[#EFEDE6] dark:hover:bg-white/10 disabled:opacity-50 text-[#141413] dark:text-white text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={busyId === alert.id}
                  onClick={() => {
                    setCorrectingId(alert.id);
                    setCorrectionText(alert.correction_note || '');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#D4CFC2] dark:border-white/20 hover:bg-[#EFEDE6] dark:hover:bg-white/10 disabled:opacity-50 text-[#141413] dark:text-white text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Correct
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
