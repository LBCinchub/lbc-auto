import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';

import { PLAN_PRICE_IDS as PRICE_IDS } from '../../shared/proEntitlement.ts';
import { buildCheckoutParams } from '../../shared/checkoutPricing.ts';

// LBC Auto checkout: Basic $199/mo, Pro $299/mo.
// New Year promo (setup phase): $999 one-time setup & training
// (regular $2,999) + first month free via a 30-day subscription trial.
// Renewal phase: monthly plan only.
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { plan_tier, phase, success_url, cancel_url } = body;

    let user = null;
    try { user = await base44.auth.me(); } catch (e) { /* not authenticated */ }
    if (!user?.id) {
      return Response.json({ error: "Please sign in to complete checkout." }, { status: 401 });
    }

    const stripeKey = secrets.get("STRIPE_SECRET_KEY");
    if (!stripeKey) {
      console.error("createStripeCheckout: STRIPE_SECRET_KEY is not configured");
      return Response.json({ error: "Payments are not configured yet. Please contact LBC support." }, { status: 500 });
    }
    const appId = secrets.get("BASE44_APP_ID");

    const tier = plan_tier === "basic" ? "basic" : "pro";
    const isSetup = phase === "setup" || !user?.setup_fee_paid;

    const params = buildCheckoutParams({
      tier,
      isSetup,
      user,
      appId,
      successUrl: success_url || "https://lbc-auto-flow.base44.app/",
      cancelUrl: cancel_url || "https://lbc-auto-flow.base44.app/PaymentWall",
      priceIds: PRICE_IDS,
    });

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${stripeKey}`,
        "Stripe-Version": "2025-10-29.clover",
        "Idempotency-Key": crypto.randomUUID(),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params
    });

    const session = await res.json();
    if (!res.ok) {
      return Response.json({ error: session.error?.message || "Stripe error" }, { status: 400 });
    }

    return Response.json({ url: session.url, session_id: session.id });
  } catch (error) {
    console.error("createStripeCheckout error:", error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
