// Single source of truth for LBC Auto pricing shown in the app.
// Keep in sync with base44/shared/checkoutPricing.ts (server checkout).
export const PRICING = {
  basicMonthly: 199,
  proMonthly: 299,
  setupRegular: 2999,
  setupPromo: 999, // New Year promo
  additionalTrainingPerDay: 300,
  promoName: "New Year",
  firstMonthFree: true,
};

export const PLANS = {
  basic: { label: "Basic", price: PRICING.basicMonthly, desc: "Everything except LBC AI Diagnostics" },
  pro: { label: "Pro", price: PRICING.proMonthly, desc: "All features, including LBC AI Diagnostics" },
};

export const money = (n) => `$${Number(n).toLocaleString()}`;
