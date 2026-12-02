// Pure session rules shared by the auth provider (kept framework-free so they can be tested).
export const LOGIN_REDIRECT_KEY = 'lbc_login_redirect_at';
export const LOOP_WINDOW_MS = 30000;

// Only a definite "not signed in" answer counts as auth; offline / timeouts / 5xx are retryable.
export const isTransient = (err) => !err?.status || err.status >= 500 || err.status === 408 || err.status === 429;

// 'network' = keep session, offer Retry. 'session_expired' = a saved session was rejected.
// 'auth_required' = never signed in on this device. null = not an auth answer (caller decides).
export function classifyAuthFailure(err, hadToken) {
  if (isTransient(err)) return 'network';
  if (err.status === 401) return hadToken ? 'session_expired' : 'auth_required';
  return null;
}

export const recentlyRedirected = (storage, now = Date.now()) =>
  now - Number(storage.getItem(LOGIN_REDIRECT_KEY) || 0) < LOOP_WINDOW_MS;