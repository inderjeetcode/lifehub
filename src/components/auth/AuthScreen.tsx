import { useState, type FormEvent } from 'react';
import { ArrowLeft, Calendar, CheckCircle2, Eye, EyeOff, Mail, ShieldCheck, TrendingUp, Activity, BookOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest } from '../../lib/api.ts';
import { useToast } from '../ui/Primitives.tsx';

type AuthView = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

export function AuthScreen() {
  const { loginWithEmail, registerWithEmail, loginWithGoogle, enterDemoMode } = useAuth();
  const { pushToast } = useToast();

  const [view, setView] = useState<AuthView>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewToken, setPreviewToken] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      await loginWithEmail(email, password);
      pushToast('Welcome back to Life Hub.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await registerWithEmail({ fullName, email, password, confirmPassword });
      if (res.previewVerificationToken) {
        pushToast('Account created. You can verify your email anytime in Profile.', 'info');
      } else {
        pushToast('Account created! Please check your inbox to verify your email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; previewResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setNotice(res.message);
      if (res.previewResetToken) {
        setPreviewToken(res.previewResetToken);
        setTokenInput(res.previewResetToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput, password }),
      });
      pushToast('Password reset successfully. Sign in with your new password.');
      setView('login');
      setPassword('');
      setPreviewToken(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired reset token.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      await apiRequest('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput }),
      });
      pushToast('Email verified successfully.');
      setView('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification token.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    resetMessages();
    setSubmitting(true);
    try {
      await loginWithGoogle();
      pushToast('Signed in with Google.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or unavailable.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    resetMessages();
    setSubmitting(true);
    try {
      await enterDemoMode();
      pushToast('Entered demo workspace with sample data.', 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo mode.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-2 items-stretch">
      {/* Left Brand Showcase */}
      <div className="hidden lg:flex flex-col justify-between p-12 relative overflow-hidden border-r lh-border">
        <div
          className="absolute inset-0 opacity-40 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--lh-primary) 26%, transparent), transparent 48%), radial-gradient(circle at 80% 70%, color-mix(in srgb, var(--lh-secondary) 24%, transparent), transparent 50%), radial-gradient(circle at 50% 95%, color-mix(in srgb, var(--lh-accent) 22%, transparent), transparent 48%)',
          }}
        />
        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white font-display font-bold text-lg shadow-sm"
              style={{ background: 'linear-gradient(135deg, var(--lh-primary), var(--lh-secondary))' }}
            >
              L
            </div>
            <span className="font-display text-2xl font-bold tracking-tight">Life Hub</span>
          </div>
          <h1 className="text-4xl xl:text-5xl font-bold tracking-tight mt-14 leading-[1.1] max-w-lg">
            Your daily life, organized in one calm space.
          </h1>
          <p className="text-base lh-text-muted mt-4 max-w-md leading-relaxed">
            Plan tasks, schedule your week, manage personal finances in INR, log health habits, and stay on top of your courses — all backed by your private PostgreSQL account.
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-2 gap-4 max-w-lg">
          <div className="lh-glass rounded-2xl p-4">
            <Calendar className="w-5 h-5 text-sky-500 mb-2" />
            <div className="text-sm font-semibold">Tasks & Calendar</div>
            <div className="text-xs lh-text-muted mt-0.5">Kanban, lists, reminders & birthdays</div>
          </div>
          <div className="lh-glass rounded-2xl p-4">
            <TrendingUp className="w-5 h-5 text-emerald-500 mb-2" />
            <div className="text-sm font-semibold">INR Finance</div>
            <div className="text-xs lh-text-muted mt-0.5">Accounts, transfers, budgets & goals</div>
          </div>
          <div className="lh-glass rounded-2xl p-4">
            <Activity className="w-5 h-5 text-cyan-500 mb-2" />
            <div className="text-sm font-semibold">Health & Fitness</div>
            <div className="text-xs lh-text-muted mt-0.5">Diet, workouts, sleep, steps & water</div>
          </div>
          <div className="lh-glass rounded-2xl p-4">
            <BookOpen className="w-5 h-5 text-violet-500 mb-2" />
            <div className="text-sm font-semibold">Study & Focus</div>
            <div className="text-xs lh-text-muted mt-0.5">Courses, Pomodoro & learning files</div>
          </div>
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div
              className="w-9 h-9 rounded-2xl flex items-center justify-center text-white font-display font-bold"
              style={{ background: 'linear-gradient(135deg, var(--lh-primary), var(--lh-secondary))' }}
            >
              L
            </div>
            <span className="font-display text-xl font-bold tracking-tight">Life Hub</span>
          </div>

          <div className="lh-glass rounded-3xl p-6 sm:p-8">
            {view !== 'login' && view !== 'register' && (
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setView('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium lh-text-muted hover:opacity-80 mb-4"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
              </button>
            )}

            <h2 className="text-2xl font-bold tracking-tight">
              {view === 'login' && 'Welcome back'}
              {view === 'register' && 'Create your account'}
              {view === 'forgot' && 'Reset your password'}
              {view === 'reset' && 'Set a new password'}
              {view === 'verify' && 'Verify your email'}
            </h2>
            <p className="text-sm lh-text-muted mt-1">
              {view === 'login' && 'Sign in to access your personalized Life Hub.'}
              {view === 'register' && 'Start tracking tasks, money, health, and study privately.'}
              {view === 'forgot' && 'Enter your account email to prepare a reset token.'}
              {view === 'reset' && 'Paste your reset token and choose a new password.'}
              {view === 'verify' && 'Paste your verification token to confirm your email address.'}
            </p>

            {error && (
              <div className="mt-4 rounded-xl bg-rose-500/10 border border-rose-500/20 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}
            {notice && (
              <div className="mt-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}
            {previewToken && (
              <div className="mt-3 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                <p className="font-semibold mb-1">Email provider not configured in preview</p>
                <p className="break-all opacity-90">Use this token to test reset now: <span className="font-mono-num">{previewToken}</span></p>
                <button
                  type="button"
                  onClick={() => setView('reset')}
                  className="mt-2 font-semibold underline"
                >
                  Open Reset Form
                </button>
              </div>
            )}

            {(view === 'login' || view === 'register') && (
              <>
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={submitting}
                  className="mt-5 w-full min-h-[44px] rounded-xl lh-glass-control text-sm font-medium flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  Continue with Google
                </button>

                <div className="my-5 flex items-center gap-3 text-xs lh-text-muted">
                  <div className="flex-1 h-px bg-slate-500/20" />
                  <span>or with email</span>
                  <div className="flex-1 h-px bg-slate-500/20" />
                </div>
              </>
            )}

            {view === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="login-email">Email</label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium" htmlFor="login-password">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        setView('forgot');
                      }}
                      className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="lh-input w-full rounded-xl px-3.5 py-2.5 pr-11 text-sm min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 lh-text-muted"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="lh-btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold disabled:opacity-60"
                >
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}

            {view === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reg-name">Full Name</label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reg-email">Email</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reg-pass">Password</label>
                  <input
                    id="reg-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reg-confirm">Confirm Password</label>
                  <input
                    id="reg-confirm"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="lh-btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold disabled:opacity-60"
                >
                  {submitting ? 'Creating account...' : 'Create Account'}
                </button>
              </form>
            )}

            {view === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4 mt-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="forgot-email">Email</label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="lh-btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Mail className="w-4 h-4" /> Request Reset Link
                </button>
              </form>
            )}

            {view === 'reset' && (
              <form onSubmit={handleReset} className="space-y-4 mt-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reset-token">Reset Token</label>
                  <input
                    id="reset-token"
                    type="text"
                    required
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="reset-pass">New Password</label>
                  <input
                    id="reset-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="lh-btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4" /> Reset Password
                </button>
              </form>
            )}

            {view === 'verify' && (
              <form onSubmit={handleVerify} className="space-y-4 mt-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5" htmlFor="verify-token">Verification Token</label>
                  <input
                    id="verify-token"
                    type="text"
                    required
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num min-h-[44px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="lh-btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" /> Verify Email
                </button>
              </form>
            )}

            {(view === 'login' || view === 'register') && (
              <div className="mt-5 pt-4 border-t lh-border space-y-3 text-center">
                <p className="text-xs lh-text-muted">
                  {view === 'login' ? "Don't have an account? " : 'Already have an account? '}
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setView(view === 'login' ? 'register' : 'login');
                    }}
                    className="font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    {view === 'login' ? 'Create Account' : 'Sign In'}
                  </button>
                </p>
                <div className="flex items-center justify-center gap-4 text-xs lh-text-muted">
                  <button type="button" onClick={() => { resetMessages(); setView('verify'); }} className="hover:underline">
                    Verify email token
                  </button>
                  <span aria-hidden="true">·</span>
                  <button type="button" onClick={handleDemo} disabled={submitting} className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline">
                    Try Demo Workspace
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
