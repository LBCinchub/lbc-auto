import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import LbcAutoLogo from '@/components/brand/LbcAutoLogo';
import { safeFromUrl, validateEmail, validatePassword, authErrorMessage } from '@/lib/lbcAuth';

// LBC-owned sign-in page (Phase 1 auth). Email + password, email
// one-time code, password reset, and Google — all on lbchub.site,
// LBC-branded. The session underneath is platform-issued so existing
// accounts and data keep working; users are no longer redirected to a
// third-party login page.
export default function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromUrl = useMemo(() => safeFromUrl(params.get('from_url')), [params]);

  const [mode, setMode] = useState('login'); // login | register | otp | reset
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const finish = () => {
    // Full reload so AuthContext re-checks with the new session token.
    window.location.assign(fromUrl);
  };

  const run = async (fn, failMode = mode) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(authErrorMessage(e, failMode));
    } finally {
      setBusy(false);
    }
  };

  const submitLogin = (e) => {
    e.preventDefault();
    const problem = validateEmail(email) || validatePassword(password);
    if (problem) return setError(problem);
    run(async () => {
      await base44.auth.loginViaEmailPassword(email.trim(), password);
      finish();
    }, 'login');
  };

  const submitRegister = (e) => {
    e.preventDefault();
    const problem = validateEmail(email) || validatePassword(password, { registering: true });
    if (problem) return setError(problem);
    run(async () => {
      await base44.auth.register({ email: email.trim(), password });
      setMode('otp');
      setNotice('We emailed you a one-time code. Enter it to finish creating your account.');
    }, 'register');
  };

  const submitOtp = (e) => {
    e.preventDefault();
    if (!otpCode.trim()) return setError('Enter the code from your email.');
    run(async () => {
      await base44.auth.verifyOtp({ email: email.trim(), otpCode: otpCode.trim() });
      // Registration verified; sign in with the password just chosen.
      if (password) await base44.auth.loginViaEmailPassword(email.trim(), password);
      finish();
    }, 'otp');
  };

  const resendOtp = () =>
    run(async () => {
      await base44.auth.resendOtp(email.trim());
      setNotice('A new code is on its way to your email.');
    }, 'otp');

  const submitReset = (e) => {
    e.preventDefault();
    const problem = validateEmail(email);
    if (problem) return setError(problem);
    run(async () => {
      await base44.auth.resetPasswordRequest(email.trim());
      setNotice('If an account exists for that email, a password reset link is on its way.');
    }, 'reset');
  };

  const google = () => base44.auth.loginWithProvider('google', fromUrl);

  const inputClass =
    'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400';
  const primaryClass =
    'w-full rounded-full px-6 py-3 text-sm font-medium text-white bg-gradient-to-r from-pink-500 to-purple-600 hover:opacity-90 transition-opacity disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400';
  const linkClass = 'text-sm text-zinc-400 hover:text-white underline-offset-4 hover:underline';

  const titles = {
    login: 'Welcome back',
    register: 'Create your account',
    otp: 'Check your email',
    reset: 'Reset your password',
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-zinc-950 text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 w-[480px] h-[480px] rounded-full bg-pink-600/20 blur-[120px]" />
        <div className="absolute -bottom-40 -right-40 w-[480px] h-[480px] rounded-full bg-purple-600/20 blur-[120px]" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-16">
        <a href="/" className="mb-8 flex items-center gap-2.5 self-center" aria-label="LBC Auto — Home">
          <LbcAutoLogo size="md" />
          <span className="font-semibold tracking-wide">LBC AUTO</span>
        </a>

        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 sm:p-8 backdrop-blur">
          <h1 className="text-2xl font-semibold tracking-tight">{titles[mode]}</h1>
          <p className="mt-2 text-sm text-zinc-400">
            {mode === 'register'
              ? 'Your own LBC Auto account — run your whole shop in one place.'
              : 'Sign in to your LBC Auto shop account.'}
          </p>

          {error && (
            <p role="alert" className="mt-5 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mt-5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
              {notice}
            </p>
          )}

          {mode === 'login' && (
            <form onSubmit={submitLogin} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">Email</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@example.com" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">Password</span>
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} placeholder="Your password" />
              </label>
              <button type="submit" disabled={busy} className={primaryClass}>
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
              <div className="flex items-center justify-between pt-1">
                <button type="button" className={linkClass} onClick={() => { setMode('reset'); setError(null); setNotice(null); }}>
                  Forgot password?
                </button>
                <button type="button" className={linkClass} onClick={() => { setMode('register'); setError(null); setNotice(null); }}>
                  Create account
                </button>
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={submitRegister} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">Email</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@example.com" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">Password</span>
                <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} placeholder="At least 8 characters" />
              </label>
              <button type="submit" disabled={busy} className={primaryClass}>
                {busy ? 'Creating account…' : 'Create account'}
              </button>
              <button type="button" className={linkClass} onClick={() => { setMode('login'); setError(null); setNotice(null); }}>
                Already have an account? Sign in
              </button>
            </form>
          )}

          {mode === 'otp' && (
            <form onSubmit={submitOtp} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">One-time code</span>
                <input inputMode="numeric" autoComplete="one-time-code" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} className={inputClass} placeholder="Code from your email" />
              </label>
              <button type="submit" disabled={busy} className={primaryClass}>
                {busy ? 'Verifying…' : 'Verify and continue'}
              </button>
              <button type="button" className={linkClass} onClick={resendOtp} disabled={busy}>
                Resend code
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={submitReset} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm text-zinc-300">Email</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@example.com" />
              </label>
              <button type="submit" disabled={busy} className={primaryClass}>
                {busy ? 'Sending…' : 'Email me a reset link'}
              </button>
              <button type="button" className={linkClass} onClick={() => { setMode('login'); setError(null); setNotice(null); }}>
                Back to sign in
              </button>
            </form>
          )}

          {(mode === 'login' || mode === 'register') && (
            <>
              <div className="my-6 flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-xs uppercase tracking-wider text-zinc-500">or</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
              <button
                type="button"
                onClick={google}
                className="w-full rounded-full border border-white/15 px-6 py-3 text-sm font-medium text-zinc-100 hover:border-white/30 hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                Continue with Google
              </button>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-zinc-500">
          By continuing you agree to the LBC Auto{' '}
          <a href="/privacy-policy" className="underline underline-offset-4 hover:text-zinc-300">privacy policy</a> and <a href="/terms" className="underline underline-offset-4 hover:text-zinc-300">terms</a>.
        </p>
        <button type="button" onClick={() => navigate('/')} className={`${linkClass} mt-3 self-center`}>
          Back to home
        </button>
      </div>
    </main>
  );
}
