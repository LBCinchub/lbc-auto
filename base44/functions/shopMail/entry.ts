import { createClientFromRequest } from 'npm:@base44/sdk@0.8.57';
import { cardPaymentsAvailable } from '../../shared/shopStripe.ts';
import {
  googleOAuthConfigured, googleClientId, googleRedirectUriOverride,
  buildGoogleAuthUrl, newOAuthState, mailAccount, mailAccountView,
} from '../../shared/shopMail.ts';

const json = (data, status = 200) => Response.json(data, { status });
// The connect flow points back to the domain the shop is using (custom domain, platform domain or preview).
const appOrigin = (req) => {
  try { return new URL(req.headers.get('origin') || req.headers.get('x-base44-app-url') || '').origin; } catch { return 'https://lbchub.tech'; }
};
// The exact URL Google redirects to after the shop approves access. It must be registered in the
// Google Cloud console character for character; GOOGLE_OAUTH_REDIRECT_URI pins it when set.
const callbackUri = (req) => googleRedirectUriOverride() || `${appOrigin(req)}/functions/shopMailCallback`;

// Shop owner's optional own-Gmail connection: status, start the Google connect, disconnect.
// The refresh token never leaves the server; the shop always comes from the signed-in session,
// never from the browser. Google's answer comes back through shopMailCallback.
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (user.role !== 'admin' && !user.business_name) return json({ error: 'Shop owner access required' }, 403);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'status');
    const db = base44.asServiceRole.entities;
    const tenant = String(user.email || '').toLowerCase();
    const account = await mailAccount(db, tenant);

    if (action === 'status') {
      // Connecting needs both the Google OAuth app credentials and the server encryption secret
      // (the same one the Stripe keys use) — without either, the shop would hit a dead end.
      const available = googleOAuthConfigured() && (await cardPaymentsAvailable());
      return json({ ...mailAccountView(account), available });
    }

    if (action === 'connect_start') {
      if (!googleOAuthConfigured()) {
        return json({ error: 'Gmail connect is not configured yet. The app owner needs to set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in the app secrets first.' }, 400);
      }
      if (!(await cardPaymentsAvailable())) {
        return json({ error: "Gmail can't be connected yet: the app's encryption key (SHOP_KEYS_ENCRYPTION_SECRET) isn't set up." }, 400);
      }
      const redirectUri = callbackUri(req);
      const state = newOAuthState();
      const pending = {
        shop_owner_email: tenant,
        shop_user_id: user.id,
        oauth_state: state,
        oauth_state_created_at: new Date().toISOString(),
        oauth_redirect_uri: redirectUri,
      };
      if (account) await db.ShopMailAccount.update(account.id, pending);
      else await db.ShopMailAccount.create(pending);
      return json({ auth_url: buildGoogleAuthUrl({ clientId: googleClientId(), redirectUri, state }) });
    }

    if (action === 'disconnect') {
      // Deleting the record removes the stored token with it: sends fall back to the central
      // Gmail connection, exactly as before the shop connected.
      if (account) await db.ShopMailAccount.delete(account.id);
      return json(mailAccountView(null));
    }

    return json({ error: 'Unsupported action' }, 400);
  } catch (error) {
    return json({ error: error?.message || 'Shop email action failed' }, 500);
  }
}
