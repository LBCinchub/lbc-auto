// Optional per-shop Gmail: each shop can connect its own Google account so customer emails are
// sent from the shop's own address instead of the app's central Gmail connection. The OAuth
// refresh token is stored sealed with the same AES-GCM helpers as the per-shop Stripe keys
// (shared/shopStripe.ts) — no new crypto path. Shared by shopMail, shopMailCallback,
// sendLBCAutoEmail and sendVehicleHistoryReport.
import { sealSecret, openSecret } from './shopStripe.ts';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
export const OAUTH_STATE_TTL_MS = 30 * 60 * 1000;

// Google OAuth app credentials live in the app's env secrets, set by the app owner — never in
// code. GOOGLE_OAUTH_REDIRECT_URI is optional: when unset, the functions derive
// "<app origin>/functions/shopMailCallback". Whichever value is used must be registered,
// character for character, as an authorized redirect URI in the Google Cloud console.
export const googleClientId = () => Deno.env.get('GOOGLE_OAUTH_CLIENT_ID') || '';
export const googleClientSecret = () => Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET') || '';
export const googleRedirectUriOverride = () => Deno.env.get('GOOGLE_OAUTH_REDIRECT_URI') || '';
export const googleOAuthConfigured = () => googleClientId().length > 0 && googleClientSecret().length > 0;

// The authorization URL the shop owner's browser is sent to. access_type=offline plus
// prompt=consent is what makes Google issue a refresh token (not just a 1-hour access token).
export function buildGoogleAuthUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GMAIL_SEND_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${q}`;
}

// Unguessable single-use token binding a Google redirect back to the shop that started it —
// the callback request carries no app session, so this token is the shop proof.
export function newOAuthState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const stateIsFresh = (account, now = Date.now()) => {
  const started = Date.parse(account?.oauth_state_created_at || '');
  return Number.isFinite(started) && now - started >= 0 && now - started <= OAUTH_STATE_TTL_MS;
};

export async function mailAccount(entities, tenant) {
  return (await entities.ShopMailAccount.filter({ shop_owner_email: tenant }, '-created_date', 1))[0] || null;
}

export async function mailAccountByState(entities, state) {
  if (!state) return null;
  return (await entities.ShopMailAccount.filter({ oauth_state: state }, '-created_date', 1))[0] || null;
}

// The send decision, kept pure so it is unit-testable: a shop sends from its own Gmail only when
// it finished connecting (sealed refresh token + the address Google confirmed). Anything else —
// no record, a connect still pending, a disconnected shop — falls back to the central connection.
export const senderDecision = (account) =>
  account && account.encrypted_refresh_token && account.gmail_address ? 'shop' : 'central';

// What the browser may see about a connection: the connected address only. Never token material.
export const mailAccountView = (account) =>
  senderDecision(account) === 'shop'
    ? { connected: true, email: account.gmail_address }
    : { connected: false };

// Same seal as the Stripe keys; the wording is mail-specific so a shop is never told to
// "reconnect Stripe" when it is their Gmail that needs reconnecting.
export const sealRefreshToken = (token) => sealSecret(token);

export async function openRefreshToken(stored) {
  try {
    return await openSecret(stored);
  } catch {
    throw new Error('The saved Gmail connection can no longer be read. Disconnect and reconnect Shop Email in Settings.');
  }
}

async function googleTokenPost(params, fetchImpl = fetch) {
  const res = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error_description || data?.error || `Google token request failed (${res.status})`);
  return data;
}

// Exchanges the one-time authorization code from Google's redirect for tokens. Only the refresh
// token is stored (sealed); the access token is used once, to confirm the connected address.
export const exchangeCodeForTokens = ({ clientId, clientSecret, code, redirectUri }, fetchImpl = fetch) =>
  googleTokenPost({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }, fetchImpl);

export async function refreshAccessToken({ clientId, clientSecret, refreshToken }, fetchImpl = fetch) {
  const data = await googleTokenPost({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }, fetchImpl);
  if (!data.access_token) throw new Error('Google did not return an access token.');
  return data.access_token;
}

export async function fetchGmailAddress(accessToken, fetchImpl = fetch) {
  const res = await fetchImpl(GMAIL_PROFILE_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.emailAddress) throw new Error(data?.error?.message || 'Could not read the connected Gmail address.');
  return data.emailAddress;
}

// Send-time resolution for the two email functions. Returns null when the shop has not connected
// its own Gmail (the caller then uses the central connection, exactly as before). When the shop
// HAS connected but Google refuses the stored token (revoked, expired grant), this throws instead
// of silently sending from the central address — sending from the wrong identity is the problem
// this feature exists to fix, so the shop is told to reconnect.
export async function getShopGmailAccess(entities, tenant, fetchImpl = fetch) {
  const account = await mailAccount(entities, tenant);
  if (senderDecision(account) !== 'shop') return null;
  if (!googleOAuthConfigured()) {
    throw new Error('Shop Gmail sending is not configured on the server. Contact LBC Auto support.');
  }
  let accessToken;
  try {
    const refreshToken = await openRefreshToken(account.encrypted_refresh_token);
    accessToken = await refreshAccessToken({ clientId: googleClientId(), clientSecret: googleClientSecret(), refreshToken }, fetchImpl);
  } catch {
    throw new Error('Your shop Gmail connection is no longer accepted by Google. Disconnect and reconnect Shop Email in Settings, then send again.');
  }
  return { accessToken, fromEmail: account.gmail_address };
}
