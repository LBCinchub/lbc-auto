// LBC Auto pricing + Stripe Checkout params (server side).
// Keep amounts in sync with src/lib/pricing.js (shown in the app).
//
// Clean pricing (2026-12-22):
//   Basic $199/month, Pro $299/month.
//   Setup & training regular $2,999 — New Year promo $999 + first month free.
//
// Promo mechanics: the one-time $999 setup is an inline price_data line item
// (due on the initial invoice), the recurring plan uses its existing Stripe
// price ID, and subscription_data[trial_period_days]=30 makes the first month
// free. Renewals charge only the monthly plan — no setup, no trial.

export const PRICING = {
  basicMonthly: 199,
  proMonthly: 299,
  setupRegular: 2999,
  setupPromo: 999,
  additionalTrainingPerDay: 300,
  promoName: "New Year",
  firstMonthFreeDays: 30,
};

export const PROMO_ID = "new_year_setup_999_first_month_free";

// Pure builder so checkout params are unit-testable without Stripe/network.
// priceIds: { basic, pro } existing Stripe price IDs (setup uses price_data).
export function buildCheckoutParams({ tier, isSetup, user, appId, successUrl, cancelUrl, priceIds }) {
  const planTier = tier === "basic" ? "basic" : "pro";
  const params = new URLSearchParams();
  params.append("mode", "subscription");
  params.append("success_url", successUrl);
  params.append("cancel_url", cancelUrl);
  if (user?.email) params.append("customer_email", user.email);
  params.append("metadata[base44_app_id]", appId || "");
  params.append("metadata[user_id]", user?.id || "");
  params.append("metadata[plan_tier]", planTier);
  params.append("metadata[phase]", isSetup ? "setup" : "renewal");
  params.append("subscription_data[metadata][base44_app_id]", appId || "");
  params.append("subscription_data[metadata][user_id]", user?.id || "");
  params.append("subscription_data[metadata][plan_tier]", planTier);

  let idx = 0;
  if (isSetup) {
    params.append("metadata[promo]", PROMO_ID);
    params.append("subscription_data[metadata][promo]", PROMO_ID);
    // First month free: trial applies to the recurring plan; the one-time
    // setup line item below is still due today.
    params.append("subscription_data[trial_period_days]", String(PRICING.firstMonthFreeDays));
    params.append(`line_items[${idx}][price_data][currency]`, "usd");
    params.append(`line_items[${idx}][price_data][unit_amount]`, String(PRICING.setupPromo * 100));
    params.append(`line_items[${idx}][price_data][product_data][name]`, "LBC Auto setup & training — New Year promo");
    params.append(`line_items[${idx}][price_data][product_data][description]`, `Regular $${PRICING.setupRegular.toLocaleString()}. Includes shop setup, onboarding and 4 training days. First month free, then $${planTier === "basic" ? PRICING.basicMonthly : PRICING.proMonthly}/month.`);
    params.append(`line_items[${idx}][quantity]`, "1");
    idx++;
  }
  params.append(`line_items[${idx}][price]`, priceIds[planTier]);
  params.append(`line_items[${idx}][quantity]`, "1");
  return params;
}
