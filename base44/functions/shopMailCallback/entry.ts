import { createClientFromRequest } from 'npm:@base44/sdk@0.8.57';
import {
  googleOAuthConfigured, googleClientId, googleClientSecret,
  mailAccountByState, stateIsFresh, exchangeCodeForTokens, fetchGmailAddress, sealRefreshToken,
} from '../../shared/shopMail.ts';

// Google's redirect back after a shop owner approves (or declines) Gmail access. This request is
// a plain browser navigation from Google — it carries no app session — so the single-use state
// token stored by shopMail's connect_start is what ties it to the shop. On success the refresh
// token is sealed and stored, and the browser is bounced back to Settings with the outcome.
export default async function(req) {
  const url = new URL(req.url);
  // Where to send the browser afterwards: the app origin behind the redirect URI the shop's
  // connect started with (stored on the record), falling back to this request's own origin.
  const backTo = (origin, flag) => Response.redirect(`${origin}/Settings?mail=${flag}`, 302);
  const fallbackOrigin = (() => {
    try { return new URL(req.headers.get('x-base44-app-url') || url.origin).origin; } catch { return url.origin; }
  })();
  try {
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const db = createClientFromRequest(req).asServiceRole.entities;
    const account = await mailAccountByState(db, state);
    const origin = (() => {
      try { return account?.oauth_redirect_uri ? new URL(account.oauth_redirect_uri).origin : fallbackOrigin; } catch { return fallbackOrigin; }
    })();

    if (url.searchParams.get('error') || !code || !account || !stateIsFresh(account)) {
      // Declined at Google, an unknown state, or a connect left open too long: nothing is stored.
      if (account) await db.ShopMailAccount.update(account.id, { oauth_state: '', oauth_state_created_at: '', oauth_redirect_uri: '' });
      return backTo(origin, 'error');
    }
    if (!googleOAuthConfigured()) return backTo(origin, 'error');

    const tokens = await exchangeCodeForTokens({
      clientId: googleClientId(),
      clientSecret: googleClientSecret(),
      code,
      // The identical redirect URI the connect started with — Google rejects the exchange otherwise.
      redirectUri: account.oauth_redirect_uri || '',
    });
    if (!tokens.refresh_token) return backTo(origin, 'error'); // no offline access granted; nothing safe to store

    const gmailAddress = await fetchGmailAddress(tokens.access_token);
    await db.ShopMailAccount.update(account.id, {
      gmail_address: gmailAddress,
      encrypted_refresh_token: await sealRefreshToken(tokens.refresh_token),
      connected_at: new Date().toISOString(),
      oauth_state: '',
      oauth_state_created_at: '',
      oauth_redirect_uri: '',
    });
    return backTo(origin, 'connected');
  } catch {
    // Never surface internals (or anything token-shaped) to the browser; Settings shows a plain retry message.
    return backTo(fallbackOrigin, 'error');
  }
}
