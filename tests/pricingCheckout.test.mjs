// Clean LBC Auto pricing: Basic $199/mo, Pro $299/mo, New Year promo
// setup $999 (regular $2,999) + first month free. Pure params only — no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PRICING as SERVER_PRICING, PROMO_ID, buildCheckoutParams } from "../base44/shared/checkoutPricing.ts";
import { PRICING as APP_PRICING, PLANS } from "../src/lib/pricing.js";

const priceIds = { basic: "price_basic_test", pro: "price_pro_test" };
const base = { user: { id: "uA", email: "shop-a@example.test" }, appId: "app_test", successUrl: "https://example.test/", cancelUrl: "https://example.test/PaymentWall", priceIds };

test("app and server pricing agree", () => {
  assert.equal(APP_PRICING.basicMonthly, 199);
  assert.equal(APP_PRICING.proMonthly, 299);
  assert.equal(APP_PRICING.setupRegular, 2999);
  assert.equal(APP_PRICING.setupPromo, 999);
  for (const k of ["basicMonthly", "proMonthly", "setupRegular", "setupPromo", "additionalTrainingPerDay"]) {
    assert.equal(APP_PRICING[k], SERVER_PRICING[k], k);
  }
  assert.equal(PLANS.basic.price, 199);
  assert.equal(PLANS.pro.price, 299);
});

test("setup checkout: $999 one-time promo setup + plan price + 30-day trial (first month free)", () => {
  for (const [tier, price] of [["basic", "price_basic_test"], ["pro", "price_pro_test"]]) {
    const p = buildCheckoutParams({ ...base, tier, isSetup: true });
    assert.equal(p.get("mode"), "subscription");
    assert.equal(p.get("line_items[0][price_data][currency]"), "usd");
    assert.equal(p.get("line_items[0][price_data][unit_amount]"), "99900");
    assert.match(p.get("line_items[0][price_data][product_data][name]"), /New Year promo/);
    assert.equal(p.get("line_items[0][quantity]"), "1");
    assert.equal(p.get("line_items[1][price]"), price);
    assert.equal(p.get("subscription_data[trial_period_days]"), "30");
    assert.equal(p.get("metadata[promo]"), PROMO_ID);
    assert.equal(p.get("metadata[phase]"), "setup");
    assert.equal(p.get("metadata[plan_tier]"), tier);
    assert.equal(p.get("metadata[user_id]"), "uA");
  }
});

test("renewal checkout: monthly plan only, no setup and no trial", () => {
  const p = buildCheckoutParams({ ...base, tier: "pro", isSetup: false });
  assert.equal(p.get("line_items[0][price]"), "price_pro_test");
  assert.equal(p.get("line_items[1][price]"), null);
  assert.equal(p.get("line_items[0][price_data][unit_amount]"), null);
  assert.equal(p.get("subscription_data[trial_period_days]"), null);
  assert.equal(p.get("metadata[phase]"), "renewal");
});
