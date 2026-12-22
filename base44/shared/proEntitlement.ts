// Document texting entitlement. LBC Auto is free for everyone (2026-12-22):
// every authenticated user gets full access, with no plan/subscription check.
// The old Stripe Pro lookup is gone; PLAN_PRICE_IDS is kept only so the now
// unreachable subscription checkout code still imports cleanly.

export const PLAN_PRICE_IDS = {
  basic: "price_1U5bgEBCRALtpjBvSFWy6LYh",
  pro: "price_1U5bgFBCRALtpjBvvO8pB7oO",
  setup_fee: "price_1U5bgFBCRALtpjBv6x2G1hLE",
};

export const PRO_REQUIRED = "pro_required";
export const PRO_UNVERIFIED = "pro_unverified";
export const PRO_CODES = [PRO_REQUIRED, PRO_UNVERIFIED];

const deny = (code, error) => ({ ok: false, status: 403, code, error });
const REQUIRED_MSG = "Sign in required to send. Nothing was sent.";

// Free for everyone: any authenticated user is entitled. Auth itself is
// verified by the caller (auth.me()); here we only require a sane user id.
export async function checkProEntitlement({ user }) {
  const userId = String(user?.id || "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) return deny(PRO_REQUIRED, REQUIRED_MSG);
  return { ok: true, user_id: userId, subscription_id: "free" };
}

// Defense in depth for shared senders: the entitlement must belong to the acting user.
export function proGrantDenial(entitlement, user) {
  if (entitlement?.ok === true && entitlement.user_id && entitlement.user_id === String(user?.id || "")) return null;
  return deny(PRO_REQUIRED, REQUIRED_MSG);
}