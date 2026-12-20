import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Loader2,
  Mail,
  ShieldCheck,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import {
  createProfileWithUniqueUsername,
  formatFirebaseAuthError,
  isUsernameAvailable,
  loginWithEmail,
  normalizeUsername,
  registerWithEmail,
  requestPasswordReset,
  signInWithGoogle,
  validateUsernameFormat,
} from '../services/authService';
import { UserProfile } from '../types/models';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface AuthPageProps {
  pendingGoogleUser: User | null;
  onAuthComplete: (profile: UserProfile) => void;
  onCancelPendingGoogle: () => void;
  onRegistrationBusy?: (busy: boolean) => void;
}

type AuthMode = 'login' | 'register' | 'forgot';

export const AuthPage: React.FC<AuthPageProps> = ({
  pendingGoogleUser,
  onAuthComplete,
  onCancelPendingGoogle,
  onRegistrationBusy,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('js_last_email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState(pendingGoogleUser?.displayName || '');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameMsg, setUsernameMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (pendingGoogleUser) {
      setDisplayName(pendingGoogleUser.displayName || '');
      const suggested = (pendingGoogleUser.email?.split('@')[0] || 'member')
        .toLowerCase()
        .replace(/[^a-z0-9_.]/g, '')
        .replace(/^[_.]+/, '')
        .slice(0, 20);
      if (!username) {
        setUsername(suggested.length >= 3 ? suggested : `${suggested}user`.slice(0, 20));
      }
    }
  }, [pendingGoogleUser]);

  // Debounced live username uniqueness check
  useEffect(() => {
    const clean = normalizeUsername(username);
    if (!clean) {
      setUsernameStatus('idle');
      setUsernameMsg('');
      return;
    }
    const formatErr = validateUsernameFormat(clean);
    if (formatErr) {
      setUsernameStatus('invalid');
      setUsernameMsg(formatErr);
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const available = await isUsernameAvailable(clean);
        if (cancelled) return;
        if (available) {
          setUsernameStatus('available');
          setUsernameMsg(`@${clean} is available`);
        } else {
          setUsernameStatus('taken');
          setUsernameMsg(`@${clean} is already taken`);
        }
      } catch {
        if (!cancelled) {
          setUsernameStatus('idle');
          setUsernameMsg('');
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);

    try {
      if (pendingGoogleUser) {
        const profile = await createProfileWithUniqueUsername({
          user: pendingGoogleUser,
          username,
          displayName,
          bio,
          isPrivate,
        });
        onAuthComplete(profile);
        return;
      }

      if (mode === 'login') {
        const cleanEmail = email.trim();
        await loginWithEmail(cleanEmail, password);
        try {
          localStorage.setItem('js_last_email', cleanEmail);
        } catch {
          // Ignore storage quota errors
        }
      } else if (mode === 'register') {
        if (usernameStatus === 'checking') {
          throw new Error('Checking username availability — please wait a second and try again.');
        }
        if (usernameStatus === 'taken' || usernameStatus === 'invalid') {
          throw new Error(usernameMsg || 'Please choose a valid, available username.');
        }
        onRegistrationBusy?.(true);
        try {
          const cleanEmail = email.trim();
          const profile = await registerWithEmail({
            email: cleanEmail,
            password,
            username,
            displayName,
          });
          try {
            localStorage.setItem('js_last_email', cleanEmail);
          } catch {
            // Ignore storage quota errors
          }
          onAuthComplete(profile);
        } finally {
          onRegistrationBusy?.(false);
        }
      } else {
        await requestPasswordReset(email);
        setNotice('Password reset instructions have been sent to your email address.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const { profile } = await signInWithGoogle();
      if (profile) {
        onAuthComplete(profile);
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  return (
    <div className="min-h-[100dvh] bg-[#F8F7FC] dark:bg-[#080C18] text-slate-900 dark:text-slate-100 flex items-center justify-center px-4 py-3 lg:px-8">
      <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 items-center gap-6 lg:gap-10">
        {/* Desktop Editorial Intro (hidden on mobile so auth form requires zero scrolling) */}
        <div className="hidden lg:block lg:col-span-6 space-y-5">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="JivanSathi logo" className="h-10 w-10 rounded-xl shadow-md" />
            <span className="font-display text-2xl font-extrabold tracking-tight">JivanSathi</span>
          </div>

          <h1 className="font-display text-4xl xl:text-5xl font-extrabold tracking-tight leading-[1.1] max-w-xl">
            Share moments with the circles you actually trust.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-lg leading-relaxed">
            Post multi-photo galleries, 24-hour stories, vertical reels, and real-time private chats — with granular public, follower, and close-friend privacy controls.
          </p>

          <div className="grid grid-cols-3 gap-3.5 pt-1 max-w-lg">
            <div className="rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-3.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Private Circles</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Approve followers and mutual friends before sharing.
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-3.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">24h Stories &amp; Reels</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Vertical video streams and expiring photo stories.
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-3.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Live Messaging</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Instant 1-to-1 threads with read receipts and media.
              </p>
            </div>
          </div>

          <div className="max-w-[190px]">
            <PWAInstallButton />
          </div>
        </div>

        {/* Auth Card (fits cleanly in a single viewport without scrolling) */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto">
          {/* Compact mobile brand header */}
          <div className="lg:hidden flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="JivanSathi logo" className="h-8 w-8 rounded-xl shadow-md" />
              <span className="font-display text-xl font-extrabold tracking-tight">JivanSathi</span>
            </div>
            <PWAInstallButton compact />
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-5 sm:p-6 shadow-xl shadow-violet-950/10">
            {pendingGoogleUser ? (
              <div className="mb-3">
                <button
                  type="button"
                  onClick={onCancelPendingGoogle}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white mb-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Use a different account
                </button>
                <h2 className="font-display text-xl font-bold">Finish your profile</h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                  Choose a unique handle for {pendingGoogleUser.email}.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {mode !== 'forgot' ? (
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                        mode === 'login'
                          ? 'brand-gradient text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                        mode === 'register'
                          ? 'brand-gradient text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Sign Up
                    </button>
                  </div>
                ) : (
                  <div>
                    <h2 className="font-display text-xl font-bold">Reset your password</h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Enter your email to receive a password reset link.
                    </p>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300"
              >
                {error}
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mt-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
              >
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
              {(mode === 'register' || pendingGoogleUser) && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      name="displayName"
                      autoComplete="name"
                      required
                      maxLength={50}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Aarav Mehta"
                      className="w-full min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3 text-sm outline-none focus:border-violet-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Username
                    </label>
                    <div className="relative">
                      <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        name="username"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        maxLength={24}
                        value={username}
                        onChange={(e) => setUsername(e.target.value.toLowerCase())}
                        placeholder="aarav.mehta"
                        className="w-full min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 pl-8 pr-8 text-sm outline-none focus:border-violet-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
                        {usernameStatus === 'checking' && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                        )}
                        {usernameStatus === 'available' && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        )}
                        {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                          <XCircle className="h-3.5 w-3.5 text-rose-500" />
                        )}
                      </span>
                    </div>
                  </div>
                  {usernameMsg && (
                    <p
                      className={`col-span-2 text-[11px] -mt-1 ${
                        usernameStatus === 'available'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {usernameMsg}
                    </p>
                  )}
                </div>
              )}

              {pendingGoogleUser && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Bio (optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={200}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Design, photography, and late-night coffee."
                      className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 p-2.5 text-sm outline-none focus:border-violet-500 resize-none"
                    />
                  </div>
                  <label className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3 py-2.5 cursor-pointer">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="h-4 w-4 text-violet-500" />
                      <div>
                        <p className="text-xs font-semibold">Private Account</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Only approved followers see your posts
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={isPrivate}
                      onChange={(e) => setIsPrivate(e.target.checked)}
                      className="h-4 w-4 accent-violet-600"
                    />
                  </label>
                </>
              )}

              {!pendingGoogleUser && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 pl-9 pr-3 text-sm outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              )}

              {!pendingGoogleUser && mode !== 'forgot' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 pl-9 pr-10 text-sm outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] rounded-xl brand-gradient text-sm font-semibold text-white shadow-lg shadow-violet-600/25 flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {pendingGoogleUser
                    ? 'Complete Profile'
                    : mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : 'Send Reset Link'}
                </span>
              </button>
            </form>

            {!pendingGoogleUser && mode !== 'forgot' && (
              <>
                <div className="my-3.5 flex items-center gap-3 text-xs text-slate-400">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                  <span>or</span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5 text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>
              </>
            )}

            {!pendingGoogleUser && mode === 'forgot' && (
              <div className="mt-4 text-center text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Back to sign in
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
