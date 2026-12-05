import React, { useState } from 'react';
import { apiFetch, type PremortemResponse } from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import { ShieldAlert, ExternalLink, AlertCircle } from 'lucide-react';

interface PremortemViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
}

const SAMPLE_PROPOSAL = {
  title: 'Project Vega Real-Time Analytics Pipeline on ECS',
  teams: 'Core Platform, Data Platform',
  text: 'We propose building a custom in-house streaming consumer on the Project Alpha AWS ECS cluster to process checkout events and billing metrics. We assume ECS capacity will always handle burst retries without connection pool saturation, and we expect to save $50k/year compared to managed serverless workers.',
};

const LENS_META: Array<{
  key: keyof PremortemResponse['lenses'];
  title: string;
  role: string;
}> = [
  { key: 'historian', title: 'Historian', role: 'Similar earlier initiatives & precedents' },
  { key: 'skeptic', title: 'Skeptic', role: 'Past failures, variances & policy contradictions' },
  { key: 'advocate', title: 'Advocate', role: 'Supporting evidence & new platform capabilities' },
  { key: 'assumption_auditor', title: 'Assumption Auditor', role: 'Unsupported or unverified assumptions' },
  { key: 'missing_voice', title: 'Missing Voice', role: 'Affected teams absent from the discussion' },
];

export function PremortemView({ isBoss, onOpenDocument }: PremortemViewProps) {
  const [title, setTitle] = useState('');
  const [teams, setTeams] = useState('');
  const [proposalText, setProposalText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PremortemResponse | null>(null);

  function loadSample() {
    setTitle(SAMPLE_PROPOSAL.title);
    setTeams(SAMPLE_PROPOSAL.teams);
    setProposalText(SAMPLE_PROPOSAL.text);
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PremortemResponse>('/api/premortem', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          proposalText: proposalText.trim(),
          proposedTeams: teams
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate premortem');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Organizational Premortem
          </h1>
          <p className="text-sm text-[#57544D] dark:text-slate-300 max-w-2xl">
            Before approving a proposal, review five cited perspectives drawn from comparable past initiatives.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSample}
          className="echo-pill-dark px-4 py-2 text-xs font-medium whitespace-nowrap self-start sm:self-auto"
        >
          Load Sample Proposal
        </button>
      </div>

      <form onSubmit={handleRun} className="echo-card-lg p-6 sm:p-7 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="pm-title" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
              Proposal title
            </label>
            <input
              id="pm-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Project Vega Streaming Pipeline"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pm-teams" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
              Teams currently in the review (comma-separated)
            </label>
            <input
              id="pm-teams"
              type="text"
              value={teams}
              onChange={(e) => setTeams(e.target.value)}
              placeholder="e.g. Core Platform, Mobile"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pm-text" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
            Proposal summary, architecture, and key assumptions
          </label>
          <textarea
            id="pm-text"
            rows={4}
            required
            value={proposalText}
            onChange={(e) => setProposalText(e.target.value)}
            placeholder="Describe what is being proposed, expected savings or gains, and technical assumptions..."
            className="w-full px-4 py-3 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-2xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || !title.trim() || !proposalText.trim()}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#E5352B] dark:bg-white hover:opacity-90 disabled:opacity-50 text-white dark:text-black text-sm font-medium transition-opacity whitespace-nowrap"
          >
            <ShieldAlert className="w-4 h-4" />
            {loading ? 'Analyzing Precedents...' : 'Run 5-Lens Premortem'}
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {report && (
        <div className="space-y-5">
          <div className="rounded-[24px] bg-[var(--bg-lavender)] border border-[#DFDCF2] dark:border-[#262626] p-6 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <EchoBadge variant="inferred" label="AI Interpretation" />
              {isBoss && report.includes_vault_content && <EchoBadge variant="vault" />}
              <span className="text-xs text-[#57544D] dark:text-slate-300">{report.proposal_title}</span>
            </div>
            <p className="text-base font-semibold text-[#141413] dark:text-white">
              Historical Similarity — <AiHighlight className="font-normal text-sm">{report.similarity_band}</AiHighlight>
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {LENS_META.map((lensInfo, idx) => {
              const lens = report.lenses[lensInfo.key];
              return (
                <section
                  key={lensInfo.key}
                  className={`echo-card p-6 space-y-3 ${idx === 4 ? 'md:col-span-2' : ''}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-base font-bold text-[#141413] dark:text-white">{lensInfo.title}</h2>
                    <span className="text-xs text-[#78746B] dark:text-slate-400">{lensInfo.role}</span>
                  </div>
                  <p className="text-sm text-[#141413] dark:text-slate-200 leading-relaxed">{lens.summary}</p>
                  {lens.evidence.length > 0 && (
                    <ul className="space-y-2 pt-2">
                      {lens.evidence.map((ev, eIdx) => (
                        <li
                          key={eIdx}
                          className="text-xs text-[#57544D] dark:text-slate-300 bg-[#F5F4EF] dark:bg-white/5 px-3.5 py-2.5 rounded-xl border border-[#E6E3DA] dark:border-white/10"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-semibold text-[#141413] dark:text-white">{ev.title}</span>
                            {ev.document_id && (
                              <button
                                type="button"
                                onClick={() => onOpenDocument(ev.document_id!)}
                                className="inline-flex items-center gap-1 text-[#E5352B] dark:text-neutral-200 font-medium hover:underline whitespace-nowrap shrink-0"
                              >
                                Open source
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <p className="italic">&ldquo;{ev.quote}&rdquo;</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
