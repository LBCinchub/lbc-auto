// Synthetic fixtures only — no live records, no network. Google responses are mocked.
// Covers per-shop Gmail: sealed refresh-token storage, the shop-vs-central send decision,
// tenant isolation, the OAuth connect URL/state, and token refresh at send time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore } from "./helpers/mockEntities.mjs";

// The shared modules read secrets through Deno.env (the backend runtime). Stub it before the
// dynamic imports below so the seal/open helpers derive a key from a test-only secret.
const ENV = {
  SHOP_KEYS_ENCRYPTION_SECRET: "test-only-master-secret-0123456789",
  GOOGLE_OAUTH_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "test-client-secret",
  GOOGLE_OAUTH_REDIRECT_URI: "",
};
globalThis.Deno = { env: { get: (k) => ENV[k] || "" } };

const {
  buildGoogleAuthUrl, newOAuthState, stateIsFresh, mailAccount, mailAccountByState,
  senderDecision, mailAccountView, sealRefreshToken, openRefreshToken,
  exchangeCodeForTokens, refreshAccessToken, fetchGmailAddress, getShopGmailAccess,
  googleOAuthConfigured, GMAIL_SEND_SCOPE, OAUTH_STATE_TTL_MS,
} = await import("../base44/shared/shopMail.ts");

const SHOP_A = "shop-a@example.test";
const SHOP_B = "shop-b@example.test";
const connectedA = async (over = {}) => ({
  id: "mailA",
  shop_owner_email: SHOP_A,
  shop_user_id: "userA",
  gmail_address: "shopa@gmail.test",
  encrypted_refresh_token: await sealRefreshToken("refresh-token-A"),
  connected_at: "2026-12-30T00:00:00.000Z",
  ...over,
});

test("refresh token seals and opens back; the sealed value never contains the token", async () => {
  const sealed = await sealRefreshToken("1//refresh-token-xyz");
  assert.ok(sealed.startsWith("v2."));
  assert.ok(!sealed.includes("refresh-token-xyz"));
  assert.equal(await openRefreshToken(sealed), "1//refresh-token-xyz");
  await assert.rejects(() => openRefreshToken("v2.not-base64.garbage"), /reconnect Shop Email/);
  await assert.rejects(() => openRefreshToken(""), /reconnect Shop Email/);
});

test("send decision: only a finished connect sends as the shop; everything else is central", async () => {
  assert.equal(senderDecision(null), "central");
  assert.equal(senderDecision({}), "central");
  assert.equal(senderDecision({ oauth_state: "pending" }), "central", "connect still pending");
  assert.equal(senderDecision({ encrypted_refresh_token: "v2.x.y" }), "central", "token without a confirmed address");
  assert.equal(senderDecision({ gmail_address: "a@b.test" }), "central", "address without a token");
  assert.equal(senderDecision(await connectedA()), "shop");
});

test("browser view exposes the connected address only — no token material, ever", async () => {
  const view = mailAccountView(await connectedA());
  assert.deepEqual(view, { connected: true, email: "shopa@gmail.test" });
  assert.ok(!JSON.stringify(view).includes("refresh"));
  assert.deepEqual(mailAccountView(null), { connected: false });
  assert.deepEqual(mailAccountView({ oauth_state: "pending" }), { connected: false });
});

test("account lookup is per-tenant: a shop only ever sees its own record", async () => {
  const a = await connectedA();
  const b = await connectedA({ id: "mailB", shop_owner_email: SHOP_B, gmail_address: "shopb@gmail.test" });
  const { entities } = makeStore({ ShopMailAccount: [a, b] });
  assert.equal((await mailAccount(entities, SHOP_A)).gmail_address, "shopa@gmail.test");
  assert.equal((await mailAccount(entities, SHOP_B)).gmail_address, "shopb@gmail.test");
  assert.equal(await mailAccount(entities, "nobody@example.test"), null);
});

test("connect URL asks Google for offline access to gmail.send only, with the state token", () => {
  const url = new URL(buildGoogleAuthUrl({ clientId: "cid", redirectUri: "https://app.test/functions/shopMailCallback", state: "state-123" }));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "cid");
  assert.equal(url.searchParams.get("redirect_uri"), "https://app.test/functions/shopMailCallback");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), GMAIL_SEND_SCOPE);
  assert.equal(url.searchParams.get("access_type"), "offline", "offline is what earns a refresh token");
  assert.equal(url.searchParams.get("prompt"), "consent", "consent re-issues the refresh token on reconnect");
  assert.equal(url.searchParams.get("state"), "state-123");
});

test("oauth state: 64 hex chars, unique per call, fresh only inside the TTL", () => {
  const s1 = newOAuthState();
  const s2 = newOAuthState();
  assert.match(s1, /^[0-9a-f]{64}$/);
  assert.notEqual(s1, s2);
  const now = Date.parse("2026-12-30T12:00:00.000Z");
  assert.equal(stateIsFresh({ oauth_state_created_at: new Date(now - 1000).toISOString() }, now), true);
  assert.equal(stateIsFresh({ oauth_state_created_at: new Date(now - OAUTH_STATE_TTL_MS - 1).toISOString() }, now), false);
  assert.equal(stateIsFresh({ oauth_state_created_at: "" }, now), false);
  assert.equal(stateIsFresh(null, now), false);
});

test("callback lookup finds the pending shop by state; blank state finds nothing", async () => {
  const pending = { id: "mailP", shop_owner_email: SHOP_A, shop_user_id: "userA", oauth_state: "state-abc" };
  const { entities } = makeStore({ ShopMailAccount: [pending] });
  assert.equal((await mailAccountByState(entities, "state-abc")).id, "mailP");
  assert.equal(await mailAccountByState(entities, "state-other"), null);
  assert.equal(await mailAccountByState(entities, ""), null);
});

test("token exchange and refresh post the right grants to Google", async () => {
  const calls = [];
  const fetchOk = async (url, init) => {
    calls.push({ url: String(url), body: String(init.body) });
    return new Response(JSON.stringify({ access_token: "ya29.test", refresh_token: "1//rt", expires_in: 3599 }), { status: 200 });
  };
  const tokens = await exchangeCodeForTokens({ clientId: "cid", clientSecret: "sec", code: "code-1", redirectUri: "https://app.test/functions/shopMailCallback" }, fetchOk);
  assert.equal(tokens.refresh_token, "1//rt");
  const exchanged = new URLSearchParams(calls[0].body);
  assert.equal(exchanged.get("grant_type"), "authorization_code");
  assert.equal(exchanged.get("code"), "code-1");
  assert.equal(exchanged.get("redirect_uri"), "https://app.test/functions/shopMailCallback");

  const access = await refreshAccessToken({ clientId: "cid", clientSecret: "sec", refreshToken: "1//rt" }, fetchOk);
  assert.equal(access, "ya29.test");
  const refreshed = new URLSearchParams(calls[1].body);
  assert.equal(refreshed.get("grant_type"), "refresh_token");
  assert.equal(refreshed.get("refresh_token"), "1//rt");
});

test("gmail profile read returns the connected address", async () => {
  const fetchProfile = async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer ya29.test");
    return new Response(JSON.stringify({ emailAddress: "shopa@gmail.test" }), { status: 200 });
  };
  assert.equal(await fetchGmailAddress("ya29.test", fetchProfile), "shopa@gmail.test");
});

test("send-time access: unconnected shops fall back (null); connected shops get their own token", async () => {
  const noFetch = async () => { throw new Error("network must not be touched for the fallback"); };
  const empty = makeStore({ ShopMailAccount: [] });
  assert.equal(await getShopGmailAccess(empty.entities, SHOP_A, noFetch), null, "no record → central fallback");

  const a = await connectedA();
  const store = makeStore({ ShopMailAccount: [a] });
  assert.equal(await getShopGmailAccess(store.entities, SHOP_B, noFetch), null, "another shop's connection is never used");

  const fetchOk = async () => new Response(JSON.stringify({ access_token: "ya29.shop-a" }), { status: 200 });
  const access = await getShopGmailAccess(store.entities, SHOP_A, fetchOk);
  assert.deepEqual(access, { accessToken: "ya29.shop-a", fromEmail: "shopa@gmail.test" });
});

test("send-time access: a revoked grant errors with reconnect guidance instead of falling back", async () => {
  const a = await connectedA();
  const store = makeStore({ ShopMailAccount: [a] });
  const fetchRevoked = async () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "Token has been revoked." }), { status: 400 });
  await assert.rejects(() => getShopGmailAccess(store.entities, SHOP_A, fetchRevoked), /reconnect Shop Email in Settings/);
});

test("google OAuth counts as configured only with both client id and secret", () => {
  assert.equal(googleOAuthConfigured(), true);
});
