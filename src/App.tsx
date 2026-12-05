import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  apiFetch,
  registerSessionExpiredHandler,
  setInMemoryIdToken,
  type SessionUser,
} from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { HomeBentoView } from './components/HomeBentoView';
import { ResurrectionView } from './components/ResurrectionView';
import { AskEchoView } from './components/AskEchoView';
import { UploadView } from './components/UploadView';
import { SourcesShadowsView } from './components/SourcesShadowsView';
import { PremortemView } from './components/PremortemView';
import { MemoryDebtView } from './components/MemoryDebtView';
import { ContradictionsView, KnowledgeGraphView } from './components/ContradictionsGraphView';
import { HiddenVaultView, NotificationsView, SettingsAdminView } from './components/VaultAdminViews';
import { CrmView } from './components/CrmView';
import { PlaybooksView } from './components/PlaybooksView';
import { VoiceNotesView } from './components/VoiceNotesView';
import { DocumentDrawer } from './components/DocumentDrawer';
import {
  Home,
  RotateCcw,
  MessageSquare,
  Upload,
  FileText,
  ShieldAlert,
  Scale,
  GitCompare,
  Network,
  Bell,
  Lock,
  Settings,
  LogOut,
  Menu,
  X,
  Search,
  Sun,
  Moon,
  Users,
  BookOpen,
  Mic,
} from 'lucide-react';

type TabId =
  | 'home'
  | 'resurrection'
  | 'ask'
  | 'crm'
  | 'playbooks'
  | 'voice'
  | 'upload'
  | 'sources'
  | 'premortem'
  | 'debt'
  | 'contradictions'
  | 'graph'
  | 'notifications'
  | 'vault'
  | 'settings';

const TAB_LABELS: Record<TabId, string> = {
  home: 'Home',
  resurrection: 'Discovery',
  ask: 'Ask NeXus',
  crm: 'Customer Memory',
  playbooks: 'Operations Playbooks',
  voice: 'Voice Notes',
  upload: 'Upload',
  sources: 'Sources',
  premortem: 'Premortem',
  debt: 'Memory Debt',
  contradictions: 'Contradictions',
  graph: 'Knowledge Graph',
  notifications: 'Activity',
  vault: 'Hidden Vault',
  settings: 'Settings',
};

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bossInitialized, setBossInitialized] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [openDocId, setOpenDocId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [askInitialQuery, setAskInitialQuery] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('echo_theme') === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('echo_theme', theme);
  }, [theme]);

  useEffect(() => {
    registerSessionExpiredHandler((msg) => {
      setInMemoryIdToken(null);
      setUser(null);
      setOpenDocId(null);
      setAuthNotice(msg);
    });

    let active = true;
    let initialResolved = false;

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      try {
        const setup = await fetch('/api/auth/setup-status').then((r) => r.json());
        if (active) setBossInitialized(Boolean(setup.bossInitialized));
      } catch {
        // default to true
      }

      try {
        if (firebaseUser) {
          const idToken = await firebaseUser.getIdToken();
          setInMemoryIdToken(idToken);
          const me = await apiFetch<{ user: SessionUser }>('/api/auth/me', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (active) setUser(me.user);
        } else {
          setInMemoryIdToken(null);
          const me = await apiFetch<{ user: SessionUser }>('/api/auth/me');
          if (active) setUser(me.user);
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active && !initialResolved) {
          initialResolved = true;
          setBooting(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function handleLogout() {
    setInMemoryIdToken(null);
    await Promise.allSettled([
      signOut(auth),
      apiFetch('/api/auth/logout', { method: 'POST' }),
    ]);
    setUser(null);
    setOpenDocId(null);
    setActiveTab('home');
    setAuthNotice('You have signed out cleanly.');
  }

  function handleGlobalSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    setAskInitialQuery(globalSearch.trim());
    setActiveTab('ask');
  }

  if (booting) {
    return (
      <div className="min-h-screen fluted-backdrop flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm font-medium text-neutral-700">
          <span className="w-2.5 h-2.5 rounded-full bg-neutral-900 animate-pulse" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        bossInitialized={bossInitialized}
        noticeMessage={authNotice}
        onSetupCompleted={() => setBossInitialized(true)}
        onAuthenticated={(u) => {
          setAuthNotice(null);
          setUser(u);
          setActiveTab('home');
        }}
      />
    );
  }

  const isBoss = user.role === 'BOSS';

  // Employee navigation has ZERO reference to Hidden Vault
  const navItems: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    section: string;
  }> = [
    { id: 'home', label: 'Home', icon: Home, section: 'Workspace' },
    { id: 'resurrection', label: 'Discovery', icon: RotateCcw, section: 'Workspace' },
    { id: 'ask', label: 'Ask NeXus', icon: MessageSquare, section: 'Workspace' },
    { id: 'graph', label: 'Knowledge Graph', icon: Network, section: 'Workspace' },
    { id: 'sources', label: 'Sources', icon: FileText, section: 'Workspace' },
    { id: 'crm', label: 'Customer Memory', icon: Users, section: 'Operations' },
    { id: 'playbooks', label: 'Playbooks', icon: BookOpen, section: 'Operations' },
    { id: 'voice', label: 'Voice Notes', icon: Mic, section: 'Operations' },
    { id: 'premortem', label: 'Premortem', icon: ShieldAlert, section: 'Analysis' },
    { id: 'debt', label: 'Memory Debt', icon: Scale, section: 'Analysis' },
    { id: 'contradictions', label: 'Contradictions', icon: GitCompare, section: 'Analysis' },
    { id: 'upload', label: 'Upload', icon: Upload, section: 'System' },
    { id: 'notifications', label: 'Activity', icon: Bell, section: 'System' },
    ...(isBoss ? [{ id: 'vault' as TabId, label: 'Hidden Vault', icon: Lock, section: 'System' }] : []),
    { id: 'settings', label: isBoss ? 'Users & Settings' : 'Settings', icon: Settings, section: 'System' },
  ];

  const sections = ['Workspace', 'Operations', 'Analysis', 'System'];

  function selectTab(id: TabId) {
    setActiveTab(id);
    setMobileNavOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#FBFBF8] dark:bg-[#0A0A0A] border-r border-[#E6E3DA] dark:border-[#262626] backdrop-blur-xl">
      <div className="h-16 px-5 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => selectTab('home')}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="echo-dot-node" aria-hidden="true" />
          <span className="font-bold text-base tracking-tight text-[#141413] dark:text-white whitespace-nowrap">
            NeXus
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 text-[#57544D] dark:text-neutral-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
        {sections.map((section) => {
          const items = navItems.filter((item) => item.section === section);
          return (
            <div key={section} className="space-y-1">
              <p className="px-3.5 text-[11px] font-medium text-[#78746B] dark:text-neutral-500">{section}</p>
              {items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-sm rounded-full transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[#E5352B] dark:text-white font-semibold'
                        : 'text-[#57544D] dark:text-neutral-400 hover:bg-[#EFEDE6] dark:hover:bg-[#1C1C1C] hover:text-[#141413] dark:hover:text-white font-medium'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        item.id === 'vault'
                          ? 'text-[#E5352B] dark:text-red-400'
                          : active
                            ? 'text-[#E5352B] dark:text-white'
                            : 'text-[#78746B] dark:text-neutral-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#E6E3DA] dark:border-[#262626] space-y-3 shrink-0">
        <div className="px-2">
          <p className="text-sm font-semibold text-[#141413] dark:text-white truncate">{user.name}</p>
          <p className="text-xs text-[#78746B] dark:text-neutral-400 truncate">
            {user.email} · {user.role === 'BOSS' ? 'Owner' : 'Member'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#57544D] dark:text-neutral-300 hover:text-[#E5352B] dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex pb-16 lg:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/40 backdrop-blur-xs" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Global Search + Theme Toggle + Primary CTA (Sections 9 & 12.3) */}
        <header className="h-16 bg-[#F5F4EF]/85 dark:bg-black/90 backdrop-blur-md border-b border-[#E6E3DA] dark:border-[#262626] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-[#57544D] dark:text-neutral-300 rounded-full hover:bg-[#EFEDE6] dark:hover:bg-[#1C1C1C]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-[#141413] dark:text-white whitespace-nowrap">
              {TAB_LABELS[activeTab]}
            </span>
          </div>

          <form onSubmit={handleGlobalSearchSubmit} className="hidden md:flex items-center flex-1 max-w-md">
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 text-[#78746B] dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search memory or ask NeXus..."
                aria-label="Global memory search"
                className="w-full pl-9 pr-4 py-1.5 text-xs bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] rounded-full text-[#141413] dark:text-white placeholder:text-[#78746B] dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </form>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] text-xs font-medium text-[#141413] dark:text-white hover:bg-[#EFEDE6] dark:hover:bg-[#262626] transition-colors whitespace-nowrap"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-neutral-200" />}
              <span className="hidden sm:inline">{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('voice')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E6E3DA] dark:border-[#2E2E2E] text-xs font-medium text-[#141413] dark:text-white hover:bg-[#EFEDE6] dark:hover:bg-[#262626] transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 text-[#E5352B] dark:text-neutral-200" />
              <span className="hidden sm:inline">Voice Note</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('upload')}
              className="echo-pill-dark inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upload</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8">
          <div className="max-w-6xl mx-auto">
            {activeTab === 'home' && (
              <HomeBentoView
                userName={user.name}
                isBoss={isBoss}
                onOpenDocument={(id) => setOpenDocId(id)}
                onNavigateTab={(t) => selectTab(t as TabId)}
                onQuickAsk={(q) => {
                  setAskInitialQuery(q);
                  selectTab('ask');
                }}
              />
            )}
            {activeTab === 'resurrection' && (
              <ResurrectionView
                isBoss={isBoss}
                onOpenDocument={(id) => setOpenDocId(id)}
                onGoToUpload={() => selectTab('upload')}
              />
            )}
            {activeTab === 'ask' && (
              <AskEchoView
                isBoss={isBoss}
                initialQuery={askInitialQuery}
                onOpenDocument={(id) => setOpenDocId(id)}
              />
            )}
            {activeTab === 'crm' && (
              <CrmView
                isBoss={isBoss}
                onOpenDocument={(id) => setOpenDocId(id)}
                onQuickAsk={(q) => {
                  setAskInitialQuery(q);
                  selectTab('ask');
                }}
              />
            )}
            {activeTab === 'playbooks' && (
              <PlaybooksView
                onOpenDocument={(id) => setOpenDocId(id)}
                onQuickAsk={(q) => {
                  setAskInitialQuery(q);
                  selectTab('ask');
                }}
              />
            )}
            {activeTab === 'voice' && (
              <VoiceNotesView
                isBoss={isBoss}
                onOpenDocument={(id) => setOpenDocId(id)}
                onQuickAsk={(q) => {
                  setAskInitialQuery(q);
                  selectTab('ask');
                }}
              />
            )}
            {activeTab === 'upload' && (
              <UploadView
                isBoss={isBoss}
                onGoToResurrection={() => selectTab('resurrection')}
                onGoToSources={() => selectTab('sources')}
              />
            )}
            {activeTab === 'sources' && (
              <SourcesShadowsView isBoss={isBoss} onOpenDocument={(id) => setOpenDocId(id)} />
            )}
            {activeTab === 'premortem' && (
              <PremortemView isBoss={isBoss} onOpenDocument={(id) => setOpenDocId(id)} />
            )}
            {activeTab === 'debt' && (
              <MemoryDebtView
                onOpenDocument={(id) => setOpenDocId(id)}
                onNavigateTab={(t) => selectTab(t as TabId)}
              />
            )}
            {activeTab === 'contradictions' && (
              <ContradictionsView onOpenDocument={(id) => setOpenDocId(id)} />
            )}
            {activeTab === 'graph' && (
              <KnowledgeGraphView isBoss={isBoss} onOpenDocument={(id) => setOpenDocId(id)} />
            )}
            {activeTab === 'notifications' && (
              <NotificationsView
                onOpenDocument={(id) => setOpenDocId(id)}
                onNavigateTab={(t) => selectTab(t as TabId)}
              />
            )}
            {activeTab === 'vault' && isBoss && (
              <HiddenVaultView onOpenDocument={(id) => setOpenDocId(id)} />
            )}
            {activeTab === 'settings' && (
              <SettingsAdminView user={user} onUserUpdated={(u) => setUser(u)} />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Section 12.4) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-[#FBFBF8]/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md border-t border-[#E6E3DA] dark:border-[#262626] grid grid-cols-5"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'resurrection', label: 'Discover', icon: RotateCcw },
            { id: 'ask', label: 'Ask', icon: MessageSquare },
            { id: 'graph', label: 'Graph', icon: Network },
            { id: 'sources', label: 'Sources', icon: FileText },
          ] as Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-[#E5352B] dark:text-white' : 'text-[#78746B] dark:text-neutral-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <DocumentDrawer
        documentId={openDocId}
        isBoss={isBoss}
        onClose={() => setOpenDocId(null)}
      />
    </div>
  );
}
