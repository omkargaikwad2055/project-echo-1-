import React, { useEffect, useState } from 'react';
import { apiFetch, formatDate, type OperationsPlaybook } from '../lib/api';
import { EchoBadge } from './EchoMotifs';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Plus,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';

interface PlaybooksViewProps {
  onOpenDocument: (docId: string) => void;
  onQuickAsk: (query: string) => void;
}

const CATEGORIES = ['All', 'Equipment', 'Customer Handling', 'Inventory', 'Recurring Problems'] as const;

export function PlaybooksView({ onOpenDocument, onQuickAsk }: PlaybooksViewProps) {
  const [playbooks, setPlaybooks] = useState<OperationsPlaybook[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Playbook Form
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<OperationsPlaybook['category']>('Equipment');
  const [ownerName, setOwnerName] = useState('');
  const [ownerStatus, setOwnerStatus] = useState<OperationsPlaybook['owner_status']>('Active');
  const [backupOwners, setBackupOwners] = useState('');
  const [summary, setSummary] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [tipsText, setTipsText] = useState('');
  const [toolsOrVendors, setToolsOrVendors] = useState('');

  // Inline backup-owner handoff
  const [handoffId, setHandoffId] = useState<string | null>(null);
  const [newBackupName, setNewBackupName] = useState('');

  async function loadPlaybooks() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ playbooks: OperationsPlaybook[] }>('/api/playbooks');
      setPlaybooks(res.playbooks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operations playbooks');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPlaybooks();
  }, []);

  const filtered = playbooks.filter((p) => categoryFilter === 'All' || p.category === categoryFilter);
  const highRiskCount = playbooks.filter(
    (p) => p.dependency_risk === 'High' || p.owner_status !== 'Active'
  ).length;

  async function handleCreatePlaybook(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/playbooks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          ownerName: ownerName.trim() || undefined,
          ownerStatus,
          backupOwners: backupOwners
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          summary: summary.trim(),
          steps: stepsText
            .split('\n')
            .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
            .filter(Boolean),
          troubleshootingTips: tipsText
            .split('\n')
            .map((s) => s.replace(/^[-•]\s*/, '').trim())
            .filter(Boolean),
          toolsOrVendors: toolsOrVendors.trim(),
        }),
      });
      setTitle('');
      setOwnerName('');
      setBackupOwners('');
      setSummary('');
      setStepsText('');
      setTipsText('');
      setToolsOrVendors('');
      setShowForm(false);
      setNotice('Workflow captured into reusable business playbooks and indexed for Ask NeXus.');
      await loadPlaybooks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save operations playbook');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddBackupOwner(playbookId: string) {
    if (!newBackupName.trim()) return;
    setError(null);
    try {
      await apiFetch(`/api/playbooks/${playbookId}`, {
        method: 'PATCH',
        body: JSON.stringify({ addBackupOwner: newBackupName.trim() }),
      });
      setNewBackupName('');
      setHandoffId(null);
      setNotice('Backup owner assigned — employee dependency risk recalculated.');
      await loadPlaybooks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update backup owner');
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#78746B] dark:text-neutral-400">
            Employee Continuity · Eliminating Single-Person Dependency
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Operations Playbooks
          </h1>
          <p className="text-sm text-[#57544D] dark:text-neutral-300">
            Transform experienced employees&apos; workflows — operating equipment, handling customers, managing
            inventory, and fixing recurring problems — into permanent business memory.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((prev) => !prev)}
          className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium whitespace-nowrap self-start sm:self-auto"
        >
          {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showForm ? 'Close form' : 'Capture workflow'}
        </button>
      </div>

      {/* Continuity Banner + Category Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 echo-card px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#141413] dark:text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-mono tabular-nums">{playbooks.length}</span> reusable playbooks preserved
          </span>
          {highRiskCount > 0 && (
            <>
              <span className="text-[#D4CFC2] dark:text-neutral-700">|</span>
              <span className="inline-flex items-center gap-1 text-[#E5352B] dark:text-red-400 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                {highRiskCount} playbook{highRiskCount === 1 ? '' : 's'} tied to transitioning or departed staff
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400 hover:text-[#141413] dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Capture Employee Workflow Form */}
      {showForm && (
        <form onSubmit={handleCreatePlaybook} className="echo-card-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141413] dark:text-white">
              Capture Employee Workflow into Reusable Knowledge
            </h2>
            <span className="text-xs text-[#78746B] dark:text-neutral-400">Indexed immediately for Ask NeXus</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Playbook Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Espresso Machine Descaling & Pressure Calibration"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as OperationsPlaybook['category'])}
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
              >
                <option value="Equipment">Operating Equipment</option>
                <option value="Customer Handling">Handling Customers</option>
                <option value="Inventory">Managing Inventory</option>
                <option value="Recurring Problems">Solving Recurring Problems</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Experienced Employee / Original Owner
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g., Ramesh Patel (Senior Baker)"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Owner Status</label>
                <select
                  value={ownerStatus}
                  onChange={(e) => setOwnerStatus(e.target.value as OperationsPlaybook['owner_status'])}
                  className="w-full px-3 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
                >
                  <option value="Active">Active</option>
                  <option value="Transitioning">Transitioning</option>
                  <option value="Departed">Departed</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                  Backup Owners (comma separated)
                </label>
                <input
                  type="text"
                  value={backupOwners}
                  onChange={(e) => setBackupOwners(e.target.value)}
                  placeholder="e.g., Priya, Sam"
                  className="w-full px-3 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Summary *</label>
            <input
              type="text"
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="What does this procedure ensure and when should staff use it?"
              className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Step-by-Step Procedure (one step per line)
              </label>
              <textarea
                rows={4}
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
                placeholder={'Turn on main power switch\nPreheat for 20 minutes\nCheck pressure gauge reads 9 bar'}
                className="w-full px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Hard-Won Experience &amp; Troubleshooting Tips (one per line)
              </label>
              <textarea
                rows={4}
                value={tipsText}
                onChange={(e) => setTipsText(e.target.value)}
                placeholder={'If valve sticks, cycle power twice before calling technician\nKeep spare gasket in top drawer'}
                className="w-full px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={toolsOrVendors}
              onChange={(e) => setToolsOrVendors(e.target.value)}
              placeholder="Tools, parts, or vendor contacts (optional)"
              className="flex-1 min-w-[240px] px-3.5 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Reusable Playbook'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="echo-card-lg h-72 animate-pulse" />
          <div className="echo-card-lg h-72 animate-pulse" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="echo-card-lg p-10 text-center space-y-2">
          <BookOpen className="w-6 h-6 mx-auto text-[#78746B] dark:text-neutral-500" />
          <p className="text-sm font-semibold text-[#141413] dark:text-white">No playbooks in this category yet</p>
          <p className="text-xs text-[#78746B] dark:text-neutral-400">
            Capture an experienced employee&apos;s workflow so the business remembers how to operate.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((pb) => {
            const riskTone =
              pb.dependency_risk === 'High'
                ? 'bg-red-50 dark:bg-red-950/50 text-[#E5352B] dark:text-red-300 border-red-200 dark:border-red-900'
                : pb.dependency_risk === 'Medium'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900';

            return (
              <article key={pb.id} className="echo-card-lg p-6 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EchoBadge variant="sourced" label={pb.category} />
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${riskTone}`}>
                        {pb.dependency_risk} dependency risk
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#78746B] dark:text-neutral-400">
                      Updated {formatDate(pb.updated_at)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-lg font-bold text-[#141413] dark:text-white leading-snug">{pb.title}</h2>
                    <p className="text-xs text-[#57544D] dark:text-neutral-300 leading-relaxed">{pb.summary}</p>
                  </div>

                  {/* Ownership & Handoff Strip */}
                  <div className="p-3.5 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#57544D] dark:text-neutral-300">
                        Knowledge Owner:{' '}
                        <strong className="text-[#141413] dark:text-white">{pb.owner_name}</strong>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          pb.owner_status === 'Active'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {pb.owner_status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#78746B] dark:text-neutral-400">
                        Trained backups:{' '}
                        <span className="text-[#141413] dark:text-neutral-200 font-medium">
                          {pb.backup_owners.length > 0 ? pb.backup_owners.join(', ') : 'None assigned yet'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setHandoffId(handoffId === pb.id ? null : pb.id);
                          setNewBackupName('');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#141413] dark:text-white underline hover:opacity-80"
                      >
                        <UserCheck className="w-3 h-3" />
                        Add backup
                      </button>
                    </div>

                    {handoffId === pb.id && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={newBackupName}
                          onChange={(e) => setNewBackupName(e.target.value)}
                          placeholder="Employee name trained on this workflow"
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-lg text-[#141413] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddBackupOwner(pb.id)}
                          className="px-3 py-1.5 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-[11px] font-semibold"
                        >
                          Assign
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Reusable Steps */}
                  {pb.steps.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[#141413] dark:text-white">Step-by-Step Procedure</p>
                      <ol className="space-y-1.5 text-xs text-[#57544D] dark:text-neutral-300 list-decimal pl-4">
                        {pb.steps.map((step, i) => (
                          <li key={`${pb.id}-step-${i}`} className="leading-relaxed">
                            {step}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Troubleshooting Tips */}
                  {pb.troubleshooting_tips.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[#141413] dark:text-white inline-flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-[#E5352B] dark:text-neutral-300" />
                        Experience &amp; Troubleshooting Notes
                      </p>
                      <ul className="space-y-1 text-xs text-[#57544D] dark:text-neutral-300 list-disc pl-4">
                        {pb.troubleshooting_tips.map((tip, i) => (
                          <li key={`${pb.id}-tip-${i}`}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pb.tools_or_vendors && (
                    <p className="text-[11px] text-[#78746B] dark:text-neutral-400">
                      <strong className="text-[#141413] dark:text-neutral-200">Tools &amp; Vendors:</strong>{' '}
                      {pb.tools_or_vendors}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E6E3DA] dark:border-[#262626]">
                  <button
                    type="button"
                    onClick={() => onQuickAsk(`Walk me through the ${pb.title} playbook and key troubleshooting tips.`)}
                    className="text-xs font-medium text-[#141413] dark:text-neutral-200 hover:underline inline-flex items-center gap-1"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Ask NeXus
                  </button>
                  {pb.source_document_id && (
                    <button
                      type="button"
                      onClick={() => onOpenDocument(pb.source_document_id!)}
                      className="echo-pill-dark px-3 py-1 text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      Open source
                      <ExternalLink className="w-3 h-3" />
                    </button>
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
