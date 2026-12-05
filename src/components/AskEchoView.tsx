import React, { useEffect, useState } from 'react';
import { apiFetch, type AskEchoResponse, type SearchChunk } from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import { Search, ExternalLink, AlertCircle } from 'lucide-react';

interface AskEchoViewProps {
  isBoss: boolean;
  initialQuery?: string;
  onOpenDocument: (docId: string) => void;
}

const SUGGESTED_QUERIES = [
  'Which supplier gave us the best deal for flour last month?',
  'What are Aarav Mehta’s preferences and pending complaints before he returns?',
  'How do we start the commercial deck oven and fix a stuck steam valve?',
  'What happened with PackRight packaging prices and what alternative suppliers do we have?',
  'Why did Project Alpha reject EdgeStream Serverless Workers, and has anything changed?',
  'Have we seen database connection pool exhaustion like Project Orion before?',
];

export function AskEchoView({ isBoss, initialQuery = '', onOpenDocument }: AskEchoViewProps) {
  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState<'ask' | 'search'>('ask');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askResult, setAskResult] = useState<AskEchoResponse | null>(null);
  const [searchResults, setSearchResults] = useState<{ results: SearchChunk[]; includes_vault_content: boolean } | null>(
    null
  );

  async function runQuery(e?: React.FormEvent, overrideText?: string, overrideMode?: 'ask' | 'search') {
    if (e) e.preventDefault();
    const activeQuery = (overrideText ?? query).trim();
    const activeMode = overrideMode ?? mode;
    if (!activeQuery) return;

    setLoading(true);
    setError(null);
    try {
      if (activeMode === 'ask') {
        const res = await apiFetch<AskEchoResponse>('/api/ask', {
          method: 'POST',
          body: JSON.stringify({ question: activeQuery }),
        });
        setAskResult(res);
        setSearchResults(null);
      } else {
        const res = await apiFetch<{ results: SearchChunk[]; includes_vault_content: boolean }>(
          `/api/search?q=${encodeURIComponent(activeQuery)}`
        );
        setSearchResults(res);
        setAskResult(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query organizational memory');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialQuery && initialQuery.trim()) {
      setQuery(initialQuery);
      void runQuery(undefined, initialQuery, 'ask');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="space-y-1.5 pb-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
          Ask NeXus
        </h1>
        <p className="text-sm text-[#57544D] dark:text-neutral-300">
          Ask naturally about supplier deals, historical purchases, returning customers, operating playbooks, voice
          notes, or past decisions — every answer cites authorized sources.
        </p>
      </div>

      <form onSubmit={runQuery} className="echo-card-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#78746B] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g., Which supplier gave us the best deal for flour last month?"
              className="w-full pl-11 pr-4 py-2.5 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white placeholder:text-[#78746B] dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full shrink-0 self-start">
            <button
              type="button"
              onClick={() => setMode('ask')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                mode === 'ask'
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400'
              }`}
            >
              Ask NeXus
            </button>
            <button
              type="button"
              onClick={() => setMode('search')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                mode === 'search'
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400'
              }`}
            >
              Source Search
            </button>
          </div>

          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="px-5 py-2.5 rounded-full bg-[#E5352B] dark:bg-white hover:opacity-90 disabled:opacity-50 text-white dark:text-black text-sm font-medium transition-opacity whitespace-nowrap shrink-0"
          >
            {loading ? 'Searching...' : mode === 'ask' ? 'Ask NeXus' : 'Search'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#78746B] dark:text-neutral-400 pt-1">
          <span className="font-semibold text-[#141413] dark:text-neutral-200">Suggested questions:</span>
          {SUGGESTED_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuery(q);
                setMode('ask');
                void runQuery(undefined, q, 'ask');
              }}
              className="text-left text-[#57544D] dark:text-neutral-300 hover:text-[#E5352B] dark:hover:text-white underline decoration-dotted underline-offset-4 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && <div className="echo-card-lg p-6 h-40 animate-pulse" />}

      {!loading && askResult && (
        <div className="echo-card-lg p-6 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E6E3DA] dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <EchoBadge variant="inferred" label="Interpretation" />
              <EchoBadge variant="sourced" label={`${askResult.citations.length} Sourced`} />
              {isBoss && askResult.includes_vault_content && <EchoBadge variant="vault" />}
            </div>
            <AiHighlight className="text-xs font-medium">AI-synthesized from permitted sources</AiHighlight>
          </div>

          <div className="text-sm text-[#141413] dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
            {askResult.answer}
          </div>

          {askResult.citations.length > 0 && (
            <div className="pt-5 border-t border-[#E6E3DA] dark:border-white/10 space-y-3">
              <h2 className="text-xs font-semibold text-[#78746B] dark:text-slate-400">
                Cited Evidence (click to inspect original source)
              </h2>
              <div className="divide-y divide-[#E6E3DA] dark:divide-white/10">
                {askResult.citations.map((c, i) => (
                  <div key={c.document_id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-semibold text-[#141413] dark:text-white flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#E5352B] dark:text-neutral-300">[{i + 1}]</span>
                        <span>{c.title}</span>
                        {isBoss && c.access_level === 'VAULT' && (
                          <EchoBadge variant="vault" label="Hidden Vault" />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(c.document_id)}
                        className="echo-pill-dark inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium whitespace-nowrap shrink-0"
                      >
                        Open source
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xs text-[#57544D] dark:text-slate-300 italic">
                      &ldquo;{c.quoted_passage}&rdquo;
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {!loading && searchResults && (
        <div className="echo-card-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[#E6E3DA] dark:border-white/10">
            <EchoBadge variant="sourced" label={`${searchResults.results.length} matching passage(s)`} />
            {isBoss && searchResults.includes_vault_content && <EchoBadge variant="vault" />}
          </div>

          {searchResults.results.length === 0 ? (
            <p className="text-sm text-[#57544D] dark:text-slate-300 py-4">
              No matching passages found in your permitted sources.
            </p>
          ) : (
            <div className="divide-y divide-[#E6E3DA] dark:divide-white/10">
              {searchResults.results.map((r) => (
                <div key={r.chunk_id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#141413] dark:text-white">{r.title}</span>
                      <span className="text-xs text-[#78746B] dark:text-slate-400">
                        · {r.project_name || 'General'}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#78746B] dark:text-slate-400">
                        · Match {r.score.toFixed(2)}
                      </span>
                      {isBoss && r.access_level === 'VAULT' && <EchoBadge variant="vault" label="Hidden Vault" />}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(r.document_id)}
                      className="echo-pill-dark inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-sm text-[#57544D] dark:text-slate-300 whitespace-pre-wrap">{r.chunk_content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
