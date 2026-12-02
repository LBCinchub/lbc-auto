// Session persistence: blips never force a login, a rejected saved session shows "expired" once,
// a login that bounces straight back shows a manual Sign In (no loop), logout returns to the landing page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyAuthFailure, isTransient, recentlyRedirected, LOGIN_REDIRECT_KEY } from '../lib/authSession.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('refresh / reopen with a network blip, timeout or server error keeps the session (Retry, not login)', () => {
  for (const err of [new Error('Network Error'), { status: 500 }, { status: 502 }, { status: 503 }, { status: 408 }, { status: 429 }]) {
    assert.equal(isTransient(err), true);
    assert.equal(classifyAuthFailure(err, true), 'network');
  }
});

test('a saved session rejected by the server is a real expiry; no saved session is a plain sign-in', () => {
  assert.equal(classifyAuthFailure({ status: 401 }, true), 'session_expired');
  assert.equal(classifyAuthFailure({ status: 401 }, false), 'auth_required');
  assert.equal(classifyAuthFailure({ status: 403 }, true), null, '403 keeps its existing handling');
});

test('login redirect loop guard: only within 30s of the last redirect', () => {
  const s = mem();
  assert.equal(recentlyRedirected(s, 1_000_000), false);
  s.setItem(LOGIN_REDIRECT_KEY, 1_000_000);
  assert.equal(recentlyRedirected(s, 1_010_000), true);
  assert.equal(recentlyRedirected(s, 1_031_000), false);
});

test('wiring: no login redirect during render, intended route kept, loop key cleared on success', () => {
  const app = readFileSync('src/App.jsx', 'utf8');
  assert.ok(!/navigateToLogin\(\)/.test(app), 'App no longer redirects mid-render');
  assert.match(app, /if \(!user\) \{\s*return <AuthRedirect \/>;/);
  assert.match(app, /<SessionNotice type=\{authError\.type\} \/>/);
  const ctx = readFileSync('src/lib/AuthContext.jsx', 'utf8');
  assert.match(ctx, /redirectToLogin\(window\.location\.href\)/);
  assert.match(ctx, /sessionStorage\.removeItem\(LOGIN_REDIRECT_KEY\)/);
  assert.match(readFileSync('src/components/auth/AuthRedirect.jsx', 'utf8'), /useEffect\(\(\) => \{ if \(!loop\) startLogin\(\); \}/);
  assert.match(readFileSync('src/pages/Landing.jsx', 'utf8'), /hasToken\(\)&&await base44\.auth\.isAuthenticated\(\)/);
  assert.match(readFileSync('src/components/layout/Sidebar.jsx', 'utf8'), /base44\.auth\.logout\(`\$\{window\.location\.origin\}\/`\)/);
});