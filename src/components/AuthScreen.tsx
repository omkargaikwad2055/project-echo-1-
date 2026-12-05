import React, { useRef, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, setInMemoryIdToken, type SessionUser } from '../lib/api';
import { LiquidReededGlassBackdrop } from './LiquidReededGlassBackdrop';
import {
  FileText,
  GitBranch,
  User,
  Lock,
  UserPlus,
  KeyRound,
  ShieldCheck,
  AlertCircle,
  BookOpen,
  Shield,
  CheckCircle2,
} from 'lucide-react';

interface AuthScreenProps {
  bossInitialized: boolean;
  noticeMessage: string | null;
  onAuthenticated: (user: SessionUser) => void;
  onSetupCompleted: () => void;
}

type AuthMode = 'login' | 'invite' | 'setup';

export function AuthScreen({
  bossInitialized,
  noticeMessage,
  onAuthenticated,
  onSetupCompleted,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(bossInitialized ? 'login' : 'setup');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const formRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  // Sign-in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);

  // Invite accept state
  const [inviteToken, setInviteToken] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePassword, setInvitePassword] = useState('');

  // Boss setup state
  const [setupEmail, setSetupEmail] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupTotpResult, setSetupTotpResult] = useState<{ secret: string; uri: string } | null>(null);

  function focusForm(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      if (nextMode === 'login') emailInputRef.current?.focus();
    }, 180);
  }

  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleGoogleSignIn() {
    setError(null);
    setSuccessMsg(null);
    setGoogleLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      setInMemoryIdToken(idToken);
      const me = await apiFetch<{ user: SessionUser }>('/api/auth/me', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      onAuthenticated(me.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user?: SessionUser; requiresTotp?: boolean }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          totpCode: totpCode.trim() || undefined,
        }),
      });
      if (res.requiresTotp) {
        setNeedsTotp(true);
        setLoading(false);
        return;
      }
      if (res.user) {
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/invite/accept', {
        method: 'POST',
        body: JSON.stringify({
          token: inviteToken.trim(),
          name: inviteName.trim(),
          password: invitePassword,
        }),
      });
      setSuccessMsg(res.message);
      setInviteToken('');
      setInviteName('');
      setInvitePassword('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate invite');
    } finally {
      setLoading(false);
    }
  }

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string; totpSecret: string; otpauthUri: string }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          email: setupEmail.trim(),
          name: setupName.trim(),
          password: setupPassword,
        }),
      });
      setSetupTotpResult({ secret: res.totpSecret, uri: res.otpauthUri });
      setSuccessMsg(res.message);
      onSetupCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete initial setup');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen fluted-backdrop text-neutral-900 p-3 sm:p-5 flex items-stretch justify-center">
      {/* Single Full-Bleed Rounded Transparent Liquid Glass Container */}
      <main className="fluted-glass-frame w-full max-w-[1440px] flex flex-col justify-between">
        {/* Real-time WebGL colorless transparent liquid-glass display */}
        <LiquidReededGlassBackdrop />

        {/* Subtle transparent clear-glass vertical reed sheen */}
        <div className="fluted-ribs opacity-55" aria-hidden="true" />

        {/* Top Navigation Bar Inside the Transparent Glass Frame */}
        <header className="relative z-10 w-full px-6 sm:px-12 pt-6 sm:pt-8 pb-4 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="24" height="24" rx="8" fill="white" fillOpacity="0.45" stroke="#171717" strokeOpacity="0.28" strokeWidth="1.5" />
              <path d="M9 14H19M14 9L19 14L14 19" stroke="#171717" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-base sm:text-lg font-semibold tracking-tight text-neutral-900 whitespace-nowrap">
              NeXus
            </span>
          </div>

          <nav className="flex items-center gap-5 sm:gap-7 text-sm text-neutral-800">
            <button
              type="button"
              onClick={() => focusForm('login')}
              className="hidden sm:inline hover:text-black font-medium transition-colors whitespace-nowrap"
            >
              Counterfactual Memory
            </button>
            <button
              type="button"
              onClick={() => focusForm('invite')}
              className="hidden sm:inline hover:text-black font-medium transition-colors whitespace-nowrap"
            >
              Accept invite
            </button>
            {!bossInitialized && (
              <button
                type="button"
                onClick={() => focusForm('setup')}
                className="hidden sm:inline hover:text-black font-medium transition-colors whitespace-nowrap"
              >
                First setup
              </button>
            )}
            <button
              type="button"
              onClick={() => focusForm('login')}
              className="px-5 py-2 rounded-full bg-white/75 backdrop-blur-md text-neutral-900 text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap shrink-0 shadow-xs border border-black/10"
            >
              Sign in
            </button>
          </nav>
        </header>

        {/* Centered Hero Content + Transparent Glass Sign-In Card */}
        <div className="relative z-10 px-6 sm:px-12 py-6 sm:py-10 flex flex-col items-center">
          {/* Decorative SVG Laurel Pill Badge */}
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/55 border border-black/10 text-xs font-medium text-neutral-900 backdrop-blur-md mb-6 shadow-xs">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-neutral-700">
              <path
                d="M6.5 13C4 11.4 3 8.8 3.5 5.5C4.8 6.4 5.6 7.5 6 8.8M5 3C5.8 4.4 6.8 5.2 8 5.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
            <span>Every answer cites its source</span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="text-neutral-700 -scale-x-100"
            >
              <path
                d="M6.5 13C4 11.4 3 8.8 3.5 5.5C4.8 6.4 5.6 7.5 6 8.8M5 3C5.8 4.4 6.8 5.2 8 5.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* Centered Two-Line Geometric Sans Headline with Clear Glass Pill Chips */}
          <h1 className="text-center text-3xl sm:text-5xl lg:text-[58px] font-medium tracking-tight leading-[1.1] text-neutral-950 max-w-4xl">
            <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
              <span>The memory of</span>
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-12 h-9 sm:w-16 sm:h-11 rounded-full bg-white/55 border border-black/12 backdrop-blur-md shadow-xs align-middle"
              >
                <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-800" />
              </span>
              <span>decisions</span>
            </span>
            <br />
            <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-2 mt-1.5">
              <span>and the</span>
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-12 h-9 sm:w-16 sm:h-11 rounded-full bg-white/45 border border-black/12 backdrop-blur-md align-middle shadow-xs"
              >
                <GitBranch className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-800" />
              </span>
              <span>roads</span>
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-12 h-9 sm:w-16 sm:h-11 rounded-full bg-white/55 border border-black/12 backdrop-blur-md align-middle shadow-xs"
              >
                <User className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-800" />
              </span>
              <span>not taken</span>
            </span>
          </h1>

          <p className="mt-4 text-center text-sm sm:text-base text-neutral-700 max-w-2xl leading-relaxed">
            Capture rejected alternatives and assumptions, detect when conditions change, and resurface forgotten options with a verifiable evidence trail.
          </p>

          {/* Primary Monochrome Pill & Secondary Transparent Glass Pill */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => focusForm('login')}
              className="px-6 py-2.5 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white text-sm font-medium shadow-sm transition-colors whitespace-nowrap"
            >
              Sign in to workspace
            </button>
            <button
              type="button"
              onClick={() => focusForm('invite')}
              className="px-6 py-2.5 rounded-full bg-white/60 hover:bg-white/85 border border-black/12 text-neutral-900 text-sm font-medium backdrop-blur-md transition-colors whitespace-nowrap shadow-xs"
            >
              Accept organization invite
            </button>
          </div>

          {/* Integrated Authentication Card (Clear Liquid Glass, Zero Color Tint) */}
          <div
            ref={formRef}
            className="mt-10 w-full max-w-md rounded-[22px] bg-white/65 backdrop-blur-2xl border border-white/80 ring-1 ring-black/8 p-6 sm:p-7 shadow-[0_16px_48px_-16px_rgba(0,0,0,0.12)]"
          >
            <div className="flex items-center gap-1 p-1 bg-black/5 border border-black/8 rounded-full mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                  mode === 'login' ? 'bg-neutral-900 text-white shadow-xs' : 'text-neutral-700 hover:text-black'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('invite');
                  setError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                  mode === 'invite' ? 'bg-neutral-900 text-white shadow-xs' : 'text-neutral-700 hover:text-black'
                }`}
              >
                Accept Invite
              </button>
              {!bossInitialized && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup');
                    setError(null);
                  }}
                  className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                    mode === 'setup' ? 'bg-neutral-900 text-white shadow-xs' : 'text-neutral-700 hover:text-black'
                  }`}
                >
                  First Setup
                </button>
              )}
            </div>

            {noticeMessage && (
              <div className="mb-4 p-3 rounded-xl bg-white/80 border border-black/15 text-xs text-neutral-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-neutral-700 shrink-0 mt-0.5" />
                <span>{noticeMessage}</span>
              </div>
            )}

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-white/85 border border-neutral-900/25 text-xs text-neutral-950 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-neutral-900 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="mb-4 p-3 rounded-xl bg-white/85 border border-black/15 text-xs text-neutral-900 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-neutral-800 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {mode === 'login' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading || loading}
                  className="w-full py-2.5 px-4 rounded-full bg-white/90 hover:bg-white disabled:opacity-60 text-neutral-900 border border-black/15 text-sm font-medium transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap shadow-xs"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                  {googleLoading ? 'Connecting Google account...' : 'Continue with Google'}
                </button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-black/12" />
                  <span className="shrink-0 mx-3 text-[11px] font-medium text-neutral-600">
                    or sign in with email
                  </span>
                  <div className="flex-grow border-t border-black/12" />
                </div>

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div className="space-y-1">
                    <label htmlFor="login-email" className="block text-xs font-medium text-neutral-800">
                      Work email
                    </label>
                    <input
                      ref={emailInputRef}
                      id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="boss@echo.local or employee@echo.local"
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="login-password" className="block text-xs font-medium text-neutral-800">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>

                {needsTotp && (
                  <div className="space-y-1">
                    <label htmlFor="login-totp" className="block text-xs font-medium text-neutral-800">
                      Authenticator 6-digit TOTP code
                    </label>
                    <input
                      id="login-totp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="000000"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-1 py-2.5 px-4 rounded-full bg-neutral-900 hover:bg-neutral-800 disabled:opacity-60 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? 'Verifying session...' : needsTotp ? 'Verify Code & Sign In' : 'Sign In'}
                </button>

                <p className="text-[11px] text-neutral-600 text-center pt-1">
                  Demo accounts (demo only): <span className="font-mono text-neutral-950">boss@echo.local</span> ·{' '}
                  <span className="font-mono text-neutral-950">employee@echo.local</span>
                </p>
              </form>
              </div>
            )}

            {mode === 'invite' && (
              <form onSubmit={handleAcceptInvite} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="invite-token" className="block text-xs font-medium text-neutral-800">
                    Invitation token
                  </label>
                  <input
                    id="invite-token"
                    type="text"
                    required
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder="Paste Boss-issued invite token"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="invite-name" className="block text-xs font-medium text-neutral-800">
                    Full name
                  </label>
                  <input
                    id="invite-name"
                    type="text"
                    required
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Jordan Lee"
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="invite-pass" className="block text-xs font-medium text-neutral-800">
                    Choose password (min 10 characters)
                  </label>
                  <input
                    id="invite-pass"
                    type="password"
                    required
                    minLength={10}
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    placeholder="At least 10 characters"
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-full bg-neutral-900 hover:bg-neutral-800 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  <UserPlus className="w-4 h-4" />
                  {loading ? 'Activating...' : 'Activate Employee Account'}
                </button>
              </form>
            )}

            {mode === 'setup' && !bossInitialized && (
              <form onSubmit={handleSetup} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="setup-email" className="block text-xs font-medium text-neutral-800">
                    Organization Owner email
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    required
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="setup-name" className="block text-xs font-medium text-neutral-800">
                    Full name
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="setup-pass" className="block text-xs font-medium text-neutral-800">
                    Password (min 10 characters)
                  </label>
                  <input
                    id="setup-pass"
                    type="password"
                    required
                    minLength={10}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white/75 border border-black/15 rounded-xl text-neutral-950 focus:outline-none focus:border-neutral-900 focus:ring-2 focus:ring-black/10"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-full bg-neutral-900 hover:bg-neutral-800 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  <KeyRound className="w-4 h-4" />
                  {loading ? 'Initializing...' : 'Create Boss Account'}
                </button>
                {setupTotpResult && (
                  <div className="p-3 bg-white/80 border border-black/15 rounded-xl text-xs space-y-1">
                    <p className="font-semibold text-neutral-900">Save your RFC 6238 TOTP Secret</p>
                    <p className="font-mono text-neutral-950 break-all">{setupTotpResult.secret}</p>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>

        {/* Bottom Trust Row with Thin Vertical Dividers inside the transparent glass frame */}
        <footer className="relative z-10 px-6 sm:px-12 pb-7 pt-4">
          <div className="mx-auto w-full max-w-3xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-black/12 text-xs font-medium text-neutral-800">
            <div className="flex items-center justify-center gap-2 py-2.5 sm:py-0 px-4">
              <BookOpen className="w-4 h-4 text-neutral-700 shrink-0" />
              <span>Source-linked answers</span>
            </div>
            <div className="flex items-center justify-center gap-2 py-2.5 sm:py-0 px-4">
              <Shield className="w-4 h-4 text-neutral-700 shrink-0" />
              <span>Permission-aware search</span>
            </div>
            <div className="flex items-center justify-center gap-2 py-2.5 sm:py-0 px-4">
              <CheckCircle2 className="w-4 h-4 text-neutral-700 shrink-0" />
              <span>Human-verified connections</span>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
