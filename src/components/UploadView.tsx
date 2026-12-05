import React, { useState } from 'react';
import { apiFetch } from '../lib/api';
import { AiHighlight, EchoBadge } from './EchoMotifs';
import { Upload, FileUp, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';

interface UploadViewProps {
  isBoss: boolean;
  onGoToResurrection: () => void;
  onGoToSources: () => void;
}

const DEMO_RELEASE_DOC = {
  title: 'EdgeStream v5.0 & Project Orion Telemetry Benchmark',
  projectName: 'Project Alpha',
  docType: 'Release Notes',
  content: `EdgeStream Serverless Workers v5.0 platform update:
The 5MB payload cap is permanently removed (now supports up to 100MB batch payloads) and multi-region transactions with strong global consistency are now standard across all production regions.

"Benchmarking confirms EdgeStream Serverless Workers eliminates the 5MB payload cap and supports multi-region transactions at 42% lower compute cost than AWS ECS."`,
};

export function UploadView({ isBoss, onGoToResurrection, onGoToSources }: UploadViewProps) {
  const [title, setTitle] = useState('');
  const [projectName, setProjectName] = useState('');
  const [docType, setDocType] = useState('Engineering Report');
  const [content, setContent] = useState('');
  const [markHidden, setMarkHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    document: { id: string; title: string };
    extractedShadow: { selected_option: string; confirmation_status: string } | null;
    resurrections: Array<{ id: string; rejected_option: string; affected_project: string }>;
  } | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
      setContent(text);
    };
    reader.readAsText(file);
  }

  function loadDemoRelease() {
    setTitle(DEMO_RELEASE_DOC.title);
    setProjectName(DEMO_RELEASE_DOC.projectName);
    setDocType(DEMO_RELEASE_DOC.docType);
    setContent(DEMO_RELEASE_DOC.content);
    setResult(null);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch<{
        document: { id: string; title: string };
        extractedShadow: { selected_option: string; confirmation_status: string } | null;
        resurrections: Array<{ id: string; rejected_option: string; affected_project: string }>;
      }>('/api/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          projectName: projectName.trim() || 'General',
          docType,
          content: content.trim(),
          markHidden: isBoss ? markHidden : false,
        }),
      });
      setResult(res);
      setTitle('');
      setProjectName('');
      setContent('');
      setMarkHidden(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload document');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Upload &amp; Extract Memory
          </h1>
          <p className="text-sm text-[#57544D] dark:text-slate-300 max-w-2xl">
            Add meeting notes, architecture records, or release updates. NeXus extracts Decision Shadows as{' '}
            <AiHighlight className="text-xs font-medium">suggested until confirmed</AiHighlight> and checks if any
            abandoned option is newly viable.
          </p>
        </div>

        <button
          type="button"
          onClick={loadDemoRelease}
          className="echo-pill-dark px-4 py-2 text-xs font-medium whitespace-nowrap self-start sm:self-auto"
        >
          Load Demo Release Note
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="echo-card-lg p-6 border-emerald-300 dark:border-emerald-700/70 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#141413] dark:text-white">
                Indexed &ldquo;{result.document.title}&rdquo;
              </h2>
              <p className="text-sm text-[#57544D] dark:text-slate-300">
                {result.extractedShadow
                  ? `Extracted Decision Shadow: "${result.extractedShadow.selected_option}" (status: awaiting review).`
                  : 'Document indexed into searchable organizational memory.'}
              </p>
            </div>
          </div>

          {result.resurrections.length > 0 ? (
            <div className="pt-4 border-t border-[#E6E3DA] dark:border-white/10 space-y-3">
              <div className="flex items-center gap-2">
                <EchoBadge variant="inferred" label="Resurrection triggered" />
                <EchoBadge variant="awaiting" />
              </div>
              <ul className="space-y-1 text-sm text-[#141413] dark:text-slate-200">
                {result.resurrections.map((r) => (
                  <li key={r.id}>
                    <strong>{r.rejected_option}</strong> for {r.affected_project} may now be viable.
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={onGoToResurrection}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-medium hover:opacity-90 whitespace-nowrap"
              >
                Inspect Resurrection Card
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onGoToSources}
              className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium whitespace-nowrap"
            >
              View in Sources &amp; Shadows
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="echo-card-lg p-6 sm:p-7 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="up-title" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
              Document title
            </label>
            <input
              id="up-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. EdgeStream v5.0 Release Notes"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="up-project" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
              Project name
            </label>
            <input
              id="up-project"
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. Project Alpha"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="up-type" className="block text-xs font-medium text-[#57544D] dark:text-slate-300">
              Source type
            </label>
            <select
              id="up-type"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              <option value="Engineering Report">Engineering Report</option>
              <option value="Decision Record">Decision Record</option>
              <option value="Release Notes">Release Notes</option>
              <option value="Meeting Notes">Meeting Notes</option>
              <option value="Incident Report">Incident Report</option>
              <option value="Postmortem">Postmortem</option>
              <option value="Policy">Policy</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="up-content" className="block text-xs font-medium text-[#57544D] dark:text-neutral-300">
              Document content
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E5352B] dark:text-neutral-200 hover:underline cursor-pointer">
              <FileUp className="w-3.5 h-3.5" />
              Import .txt or .md file
              <input type="file" accept=".txt,.md,.markdown" onChange={handleFileChange} className="hidden" />
            </label>
          </div>
          <textarea
            id="up-content"
            rows={10}
            required
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={`Paste report, meeting notes, or decision record.\n\nOptional fields for automatic Decision Shadow extraction:\nDecision: ...\nRejected Alternative: Option Name | Reason: ... | Reconsider if: ...\nAssumption: ... | Review by: YYYY-MM-DD\nConstraints: ...\nExpected Outcome: ...\nAffected Teams: ...`}
            className="w-full px-4 py-3 text-sm bg-[#F5F4EF] dark:bg-white/6 border border-[#D4CFC2] dark:border-white/15 rounded-2xl text-[#141413] dark:text-white placeholder:text-[#78746B] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        {isBoss && (
          <div className="pt-2 border-t border-[#E6E3DA] dark:border-white/10">
            <label className="inline-flex items-center gap-2.5 text-sm text-[#141413] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={markHidden}
                onChange={(e) => setMarkHidden(e.target.checked)}
                className="w-4 h-4 rounded border-[#D4CFC2] text-[#E5352B] focus:ring-[#E5352B]"
              />
              <span>
                Store inside <strong className="text-[#E5352B] dark:text-red-400">Hidden Vault</strong> (completely
                invisible to employees)
              </span>
            </label>
          </div>
        )}

        <div className="flex items-center justify-end pt-1">
          <button
            type="submit"
            disabled={loading || !title.trim() || !content.trim()}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#E5352B] dark:bg-white hover:opacity-90 disabled:opacity-50 text-white dark:text-black text-sm font-medium transition-opacity whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            {loading ? 'Indexing & Checking Assumptions...' : 'Upload & Check Assumptions'}
          </button>
        </div>
      </form>
    </div>
  );
}
