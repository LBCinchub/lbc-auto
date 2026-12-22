// LBC-owned auth layer (Phase 1) — helpers for the branded login page.
//
// Users sign in on lbchub.tech itself (/SignIn) with email + password,
// email one-time code, or Google. The session token underneath is still
// issued by the platform, so existing accounts, data and backend
// functions keep working unchanged; what changes is that nobody is sent
// to a third-party-branded login page anymore.

// Only same-site paths may be used as the post-login destination, so a
// crafted /SignIn?from_url=https://evil.example link can never bounce a
// freshly signed-in user off-site.
export function safeFromUrl(raw, fallback = '/Dashboard') {
  const value = String(raw || '').trim();
  if (!value) return fallback;
  let url;
  try {
    url = new URL(value, 'https://lbchub.tech');
  } catch (_) {
    return fallback;
  }
  if (url.origin !== 'https://lbchub.tech') return fallback;
  if (!url.pathname.startsWith('/') || url.pathname.startsWith('//')) return fallback;
  if (url.pathname === '/SignIn') return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function validateEmail(email) {
  const value = String(email || '').trim();
  if (!value) return 'Enter your email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'That email address does not look complete.';
  return null;
}

export function validatePassword(password, { registering = false } = {}) {
  const value = String(password || '');
  if (!value) return 'Enter your password.';
  if (registering && value.length < 8) return 'Use at least 8 characters for your password.';
  return null;
}

// Plain-language wording for sign-in failures. Never echoes credentials
// and never claims success that did not happen.
export function authErrorMessage(error, mode) {
  const status = error?.status || error?.response?.status;
  const raw = String(error?.message || error?.data?.message || '').toLowerCase();
  if (raw.includes('otp') || raw.includes('verification code')) {
    return 'That code was not accepted. Check the latest email and try again, or resend a new code.';
  }
  if (status === 401 || raw.includes('invalid') || raw.includes('incorrect')) {
    return mode === 'login'
      ? 'That email and password combination was not accepted. Check both, or reset your password below.'
      : 'Those details were not accepted. Check them and try again.';
  }
  if (raw.includes('already') && (raw.includes('exist') || raw.includes('registered'))) {
    return 'An account with that email already exists. Sign in instead, or reset your password.';
  }
  if (status === 429 || raw.includes('rate')) {
    return 'Too many attempts just now. Wait a minute and try again.';
  }
  return 'Sign-in did not complete. Check your connection and try again.';
}
