import React, { useEffect, useState } from 'react';
import {
  apiFetch,
  formatDate,
  formatDateTime,
  type CustomerInteraction,
  type CustomerProfile,
} from '../lib/api';
import { EchoBadge } from './EchoMotifs';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';

interface CrmViewProps {
  isBoss: boolean;
  onOpenDocument: (docId: string) => void;
  onQuickAsk: (query: string) => void;
}

const BUSINESS_TYPES = ['All', 'Retail Store', 'Service Center', 'Small Agency'] as const;

const INTERACTION_TYPE_META: Record<
  CustomerInteraction['interaction_type'],
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  purchase: { label: 'Purchase', icon: ShoppingBag },
  requirement: { label: 'Requirement', icon: CheckCircle2 },
  preference: { label: 'Preference', icon: Sparkles },
  complaint: { label: 'Complaint', icon: AlertTriangle },
  support: { label: 'Support', icon: Wrench },
};

export function CrmView({ isBoss, onOpenDocument, onQuickAsk }: CrmViewProps) {
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [businessFilter, setBusinessFilter] = useState<string>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New Customer form state
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newBizType, setNewBizType] = useState('Retail Store');
  const [newPrefs, setNewPrefs] = useState('');
  const [newReqs, setNewReqs] = useState('');
  const [newComplaints, setNewComplaints] = useState('');
  const [newOrdersSummary, setNewOrdersSummary] = useState('');
  const [newMarkHidden, setNewMarkHidden] = useState(false);

  // Log Interaction form state
  const [showLogInteraction, setShowLogInteraction] = useState(false);
  const [loggingInteraction, setLoggingInteraction] = useState(false);
  const [interType, setInterType] = useState<CustomerInteraction['interaction_type']>('purchase');
  const [interSummary, setInterSummary] = useState('');
  const [interDetails, setInterDetails] = useState('');
  const [interAmount, setInterAmount] = useState('');
  const [interStatus, setInterStatus] = useState<'open' | 'pending' | 'resolved'>('resolved');

  async function loadCustomers(preserveId?: string | null) {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ customers: CustomerProfile[] }>('/api/crm/customers');
      setCustomers(res.customers);
      const targetId = preserveId ?? selectedId;
      if (targetId && res.customers.some((c) => c.id === targetId)) {
        setSelectedId(targetId);
      } else {
        setSelectedId(res.customers[0]?.id ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customer memory');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredCustomers = customers.filter((c) => {
    const matchesBiz = businessFilter === 'All' || c.business_type === businessFilter;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return matchesBiz;
    const haystack = [
      c.name,
      c.company_or_segment,
      c.business_type,
      c.contact_info,
      c.last_visit_summary,
      ...c.preferences,
      ...c.requirements,
      ...c.pending_complaints,
    ]
      .join(' ')
      .toLowerCase();
    return matchesBiz && haystack.includes(q);
  });

  const selectedCustomer =
    filteredCustomers.find((c) => c.id === selectedId) ||
    customers.find((c) => c.id === selectedId) ||
    filteredCustomers[0] ||
    null;

  const pendingComplaintsTotal = customers.reduce((sum, c) => sum + c.pending_complaints.length, 0);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newCompany.trim()) return;
    setCreatingCustomer(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ id: string }>('/api/crm/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          companyOrSegment: newCompany.trim(),
          contactInfo: newContact.trim(),
          businessType: newBizType,
          preferences: newPrefs
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          requirements: newReqs
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          pendingComplaints: newComplaints
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          lifetimeOrdersSummary: newOrdersSummary.trim(),
          markHidden: isBoss ? newMarkHidden : false,
        }),
      });
      setNewName('');
      setNewCompany('');
      setNewContact('');
      setNewPrefs('');
      setNewReqs('');
      setNewComplaints('');
      setNewOrdersSummary('');
      setNewMarkHidden(false);
      setShowNewCustomer(false);
      setNotice('Customer profile saved and indexed into NeXus memory.');
      await loadCustomers(res.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save customer profile');
    } finally {
      setCreatingCustomer(false);
    }
  }

  async function handleLogInteraction(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer || !interSummary.trim() || !interDetails.trim()) return;
    setLoggingInteraction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/crm/customers/${selectedCustomer.id}/interactions`, {
        method: 'POST',
        body: JSON.stringify({
          interactionType: interType,
          summary: interSummary.trim(),
          details: interDetails.trim(),
          amountOrRef: interAmount.trim() || undefined,
          status: interStatus,
        }),
      });
      setInterSummary('');
      setInterDetails('');
      setInterAmount('');
      setShowLogInteraction(false);
      setNotice(`Logged ${interType} interaction for ${selectedCustomer.name} and updated Ask NeXus.`);
      await loadCustomers(selectedCustomer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log interaction');
    } finally {
      setLoggingInteraction(false);
    }
  }

  async function handleResolveInteraction(interactionId: string) {
    setError(null);
    try {
      await apiFetch(`/api/crm/interactions/${interactionId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'resolved' }),
      });
      setNotice('Complaint or support ticket marked resolved.');
      await loadCustomers(selectedCustomer?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update interaction status');
    }
  }

  return (
    <div className="space-y-6 echo-animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#78746B] dark:text-neutral-400">
            Memory-Powered CRM · Retail Stores, Service Centers &amp; Small Agencies
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141413] dark:text-white">
            Customer Memory
          </h1>
          <p className="text-sm text-[#57544D] dark:text-neutral-300">
            Instant context when a customer returns — previous purchases, preferences, requirements, and pending
            complaints without asking everything again.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewCustomer((prev) => !prev)}
          className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium whitespace-nowrap self-start sm:self-auto"
        >
          {showNewCustomer ? <X className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
          {showNewCustomer ? 'Close form' : 'Add customer'}
        </button>
      </div>

      {/* Compact operational bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 echo-card px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[#57544D] dark:text-neutral-300">
            <strong className="text-[#141413] dark:text-white font-mono tabular-nums">{customers.length}</strong>{' '}
            authorized customer profiles
          </span>
          <span className="text-[#D4CFC2] dark:text-neutral-700">|</span>
          <span
            className={
              pendingComplaintsTotal > 0
                ? 'text-[#E5352B] dark:text-red-400 font-medium'
                : 'text-[#57544D] dark:text-neutral-300'
            }
          >
            <strong className="font-mono tabular-nums">{pendingComplaintsTotal}</strong> pending complaint
            {pendingComplaintsTotal === 1 ? '' : 's'} to address on next visit
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFEDE6] dark:bg-[#1C1C1C] rounded-full">
          {BUSINESS_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setBusinessFilter(type)}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                businessFilter === type
                  ? 'bg-white dark:bg-[#2A2A2A] text-[#141413] dark:text-white shadow-xs'
                  : 'text-[#57544D] dark:text-neutral-400 hover:text-[#141413] dark:hover:text-white'
              }`}
            >
              {type}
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

      {/* Add Customer Form */}
      {showNewCustomer && (
        <form onSubmit={handleCreateCustomer} className="echo-card-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141413] dark:text-white">New Customer Memory Profile</h2>
            <span className="text-xs text-[#78746B] dark:text-neutral-400">
              Automatically indexed for Ask NeXus
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Customer Name *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Priya Nair"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Company / Account Segment *
              </label>
              <input
                type="text"
                required
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                placeholder="e.g., Sunrise Bakery & Retail"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Business Type</label>
              <select
                value={newBizType}
                onChange={(e) => setNewBizType(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <option value="Retail Store">Retail Store</option>
                <option value="Service Center">Service Center</option>
                <option value="Small Agency">Small Agency</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">Contact Info</label>
              <input
                type="text"
                value={newContact}
                onChange={(e) => setNewContact(e.target.value)}
                placeholder="email or phone"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Product Preferences (comma separated)
              </label>
              <input
                type="text"
                value={newPrefs}
                onChange={(e) => setNewPrefs(e.target.value)}
                placeholder="e.g., Unbleached bread flour, Kraft boxes"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Customer Requirements (comma separated)
              </label>
              <input
                type="text"
                value={newReqs}
                onChange={(e) => setNewReqs(e.target.value)}
                placeholder="e.g., Delivery before 7 AM, GST invoice"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Pending Complaints (optional, comma separated)
              </label>
              <input
                type="text"
                value={newComplaints}
                onChange={(e) => setNewComplaints(e.target.value)}
                placeholder="e.g., Credit note pending from last invoice"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#57544D] dark:text-neutral-300">
                Order History Summary
              </label>
              <input
                type="text"
                value={newOrdersSummary}
                onChange={(e) => setNewOrdersSummary(e.target.value)}
                placeholder="e.g., 12 orders · $4,200 lifetime"
                className="w-full px-3.5 py-2 text-sm bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#D4CFC2] dark:border-[#2E2E2E] rounded-xl text-[#141413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {isBoss ? (
              <label className="inline-flex items-center gap-2 text-xs text-[#57544D] dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newMarkHidden}
                  onChange={(e) => setNewMarkHidden(e.target.checked)}
                  className="rounded"
                />
                Store in Hidden Vault (Owner-only confidential account)
              </label>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={creatingCustomer}
              className="px-5 py-2 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {creatingCustomer ? 'Saving...' : 'Save Customer Profile'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 echo-card-lg h-96 animate-pulse" />
          <div className="lg:col-span-8 echo-card-lg h-96 animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Customer Directory */}
          <aside className="lg:col-span-4 echo-card-lg p-4 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#78746B] dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search customer, preference, complaint..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F5F4EF] dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white placeholder:text-[#78746B] dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {filteredCustomers.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <Users className="w-5 h-5 mx-auto text-[#78746B] dark:text-neutral-500" />
                <p className="text-xs font-medium text-[#57544D] dark:text-neutral-300">No matching customers</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-0.5">
                {filteredCustomers.map((c) => {
                  const active = selectedCustomer?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-colors space-y-1.5 ${
                        active
                          ? 'bg-[#F5F4EF] dark:bg-[#1E1E1E] border-[#141413] dark:border-neutral-400'
                          : 'bg-transparent border-[#E6E3DA] dark:border-[#262626] hover:bg-[#F5F4EF]/70 dark:hover:bg-[#181818]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#141413] dark:text-white truncate">{c.name}</p>
                          <p className="text-xs text-[#78746B] dark:text-neutral-400 truncate">
                            {c.company_or_segment}
                          </p>
                        </div>
                        {c.pending_complaints.length > 0 && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-50 dark:bg-red-950/60 text-[#E5352B] dark:text-red-300 border border-red-200 dark:border-red-900">
                            {c.pending_complaints.length} alert
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#78746B] dark:text-neutral-400">
                        <span>{c.business_type}</span>
                        {isBoss && c.access_level === 'VAULT' ? (
                          <span className="text-[#E5352B] dark:text-red-400 font-semibold">Vault</span>
                        ) : (
                          <span className="font-mono tabular-nums">{c.interactions.length} logs</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right Returning-Customer Context Briefing + Timeline */}
          <section className="lg:col-span-8 space-y-5">
            {!selectedCustomer ? (
              <div className="echo-card-lg p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-[#141413] dark:text-white">Select a customer profile</p>
                <p className="text-xs text-[#78746B] dark:text-neutral-400">
                  View previous purchases, requirements, preferences, and pending complaints in one place.
                </p>
              </div>
            ) : (
              <>
                <div className="echo-card-lg p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E6E3DA] dark:border-[#262626]">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-[#141413] dark:text-white">{selectedCustomer.name}</h2>
                        <EchoBadge variant="sourced" label={selectedCustomer.business_type} />
                        {isBoss && selectedCustomer.access_level === 'VAULT' && (
                          <EchoBadge variant="vault" label="Hidden Vault" />
                        )}
                      </div>
                      <p className="text-sm text-[#57544D] dark:text-neutral-300">
                        {selectedCustomer.company_or_segment} · {selectedCustomer.contact_info}
                      </p>
                      <p className="text-xs text-[#78746B] dark:text-neutral-400">
                        {selectedCustomer.lifetime_orders_summary} · Updated {formatDate(selectedCustomer.updated_at)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onQuickAsk(
                            `Summarize ${selectedCustomer.name} (${selectedCustomer.company_or_segment}) purchase history, product preferences, requirements, and any pending complaints.`
                          )
                        }
                        className="px-3.5 py-1.5 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Ask NeXus
                      </button>
                      {selectedCustomer.source_document_id && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(selectedCustomer.source_document_id!)}
                          className="echo-pill-dark px-3.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          Open source
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Returning Customer Instant Briefing */}
                  {selectedCustomer.pending_complaints.length > 0 && (
                    <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/80 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#E5352B] dark:text-red-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Pending Complaint — Acknowledge Before Taking New Order
                      </div>
                      <ul className="space-y-1 text-xs text-red-900 dark:text-red-200 list-disc pl-5">
                        {selectedCustomer.pending_complaints.map((comp) => (
                          <li key={comp}>{comp}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-2">
                      <p className="text-xs font-semibold text-[#141413] dark:text-white">Product Preferences</p>
                      {selectedCustomer.preferences.length === 0 ? (
                        <p className="text-xs text-[#78746B] dark:text-neutral-400">No preferences logged yet.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-[#57544D] dark:text-neutral-300">
                          {selectedCustomer.preferences.map((p) => (
                            <li key={p} className="flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E5352B] dark:bg-neutral-400 mt-1.5 shrink-0" />
                              <span>{p}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="p-4 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2A2A2A] space-y-2">
                      <p className="text-xs font-semibold text-[#141413] dark:text-white">Customer Requirements</p>
                      {selectedCustomer.requirements.length === 0 ? (
                        <p className="text-xs text-[#78746B] dark:text-neutral-400">No special requirements logged.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-[#57544D] dark:text-neutral-300">
                          {selectedCustomer.requirements.map((r) => (
                            <li key={r} className="flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#141413] dark:bg-white mt-1.5 shrink-0" />
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                {/* Interaction History & Log New Visit */}
                <div className="echo-card-lg p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-[#141413] dark:text-white">
                        Authorized Interaction History
                      </h3>
                      <p className="text-xs text-[#78746B] dark:text-neutral-400">
                        Previous purchases, requirements, preferences, complaints, and support interactions.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowLogInteraction((prev) => !prev)}
                      className="echo-pill-dark inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
                    >
                      {showLogInteraction ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      {showLogInteraction ? 'Cancel' : 'Log interaction'}
                    </button>
                  </div>

                  {showLogInteraction && (
                    <form
                      onSubmit={handleLogInteraction}
                      className="p-4 rounded-2xl bg-[#F5F4EF] dark:bg-[#1A1A1A] border border-[#E6E3DA] dark:border-[#2E2E2E] space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#57544D] dark:text-neutral-300">Type</label>
                          <select
                            value={interType}
                            onChange={(e) => {
                              const nextType = e.target.value as CustomerInteraction['interaction_type'];
                              setInterType(nextType);
                              setInterStatus(nextType === 'complaint' ? 'pending' : 'resolved');
                            }}
                            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white"
                          >
                            <option value="purchase">Previous Purchase</option>
                            <option value="requirement">Customer Requirement</option>
                            <option value="preference">Product Preference</option>
                            <option value="complaint">Complaint</option>
                            <option value="support">Support Interaction</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#57544D] dark:text-neutral-300">
                            Amount / Ref (optional)
                          </label>
                          <input
                            type="text"
                            value={interAmount}
                            onChange={(e) => setInterAmount(e.target.value)}
                            placeholder="e.g., $280 · INV-904"
                            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#57544D] dark:text-neutral-300">Status</label>
                          <select
                            value={interStatus}
                            onChange={(e) => setInterStatus(e.target.value as 'open' | 'pending' | 'resolved')}
                            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white"
                          >
                            <option value="resolved">Resolved / Completed</option>
                            <option value="pending">Pending Follow-up</option>
                            <option value="open">Open</option>
                          </select>
                        </div>
                      </div>
                      <input
                        type="text"
                        required
                        value={interSummary}
                        onChange={(e) => setInterSummary(e.target.value)}
                        placeholder="Short summary (e.g., Requested gluten-free pastry tray for Saturday)"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white"
                      />
                      <textarea
                        required
                        rows={2}
                        value={interDetails}
                        onChange={(e) => setInterDetails(e.target.value)}
                        placeholder="Full context so the next employee doesn't have to ask again..."
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#121212] border border-[#D4CFC2] dark:border-[#333333] rounded-xl text-[#141413] dark:text-white"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={loggingInteraction}
                          className="px-4 py-1.5 rounded-full bg-[#E5352B] dark:bg-white text-white dark:text-black text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          {loggingInteraction ? 'Saving...' : 'Save to Customer Memory'}
                        </button>
                      </div>
                    </form>
                  )}

                  {selectedCustomer.interactions.length === 0 ? (
                    <p className="text-xs text-[#78746B] dark:text-neutral-400 py-4">
                      No interactions logged for this customer yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E6E3DA] dark:divide-[#262626]">
                      {selectedCustomer.interactions.map((inter) => {
                        const meta = INTERACTION_TYPE_META[inter.interaction_type];
                        const Icon = meta.icon;
                        const isPending = inter.status !== 'resolved';
                        return (
                          <div key={inter.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F5F4EF] dark:bg-[#1E1E1E] border border-[#E6E3DA] dark:border-[#2E2E2E] text-[#141413] dark:text-neutral-200">
                                  <Icon className="w-3 h-3" />
                                  {meta.label}
                                </span>
                                <span className="text-sm font-semibold text-[#141413] dark:text-white">
                                  {inter.summary}
                                </span>
                                {inter.amount_or_ref && (
                                  <span className="text-xs font-mono text-[#78746B] dark:text-neutral-400">
                                    {inter.amount_or_ref}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                                    isPending
                                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900'
                                      : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                                  }`}
                                >
                                  {inter.status}
                                </span>
                                {isPending && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResolveInteraction(inter.id)}
                                    className="text-[11px] font-medium text-[#141413] dark:text-white underline hover:opacity-80"
                                  >
                                    Mark resolved
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="text-xs text-[#57544D] dark:text-neutral-300 leading-relaxed">
                              {inter.details}
                            </p>
                            <p className="text-[11px] text-[#78746B] dark:text-neutral-500">
                              Handled by {inter.handled_by} · {formatDateTime(inter.created_at)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
