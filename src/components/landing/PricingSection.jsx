import React from "react";
import { ArrowRight, Check, Mail } from "lucide-react";
import { PRICING, money } from "@/lib/pricing";

const PLANS = [
  { tier: "BASIC", price: PRICING.basicMonthly, blurb: "Core shop management for a connected daily workflow.", features: ["Center Control Dashboard & end-of-day reports", "Customers, vehicles & service history", "Appointments, online booking & intake", "Estimates, approvals & repair orders", "Invoices, payments & receipts", "Technician portal, time tracking & payroll summaries", "Parts inventory & VIN lookup", "Secure customer portal & LBC Auto AI assistant"] },
  { tier: "PRO", price: PRICING.proMonthly, featured: true, blurb: "Everything in Basic, plus AI diagnostics for shops that need more depth.", features: ["Everything in Basic", "LBC AI Diagnostics", "AI Scanner: Scan, Live Data & Tech Mode", "Technician-reviewed DTC guidance", "Printable scan & health reports", "Save scans to repair orders & estimates", "Text estimates & invoices to customers"] },
];

const Features = ({ items }) => <ul className="lp-plan-features">{items.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>;

export default function PricingSection({ onStart }) {
  return <section id="pricing" className="lp-section lp-pricing"><div className="lp-container">
    <div className="lp-section-head"><span className="lp-eyebrow">CLEAR PRICING</span><h2>Simple pricing. First month free.</h2><p>New Year promo: setup &amp; training {money(PRICING.setupPromo)} (regular {money(PRICING.setupRegular)}) + your first month free. Then {money(PRICING.basicMonthly)}/month Basic or {money(PRICING.proMonthly)}/month Pro.</p></div>
    <div className="lp-pricing-grid">
      <article className="lp-setup"><span>SETUP &amp; TRAINING — NEW YEAR PROMO</span><h3>{money(PRICING.setupPromo)} <s>{money(PRICING.setupRegular)}</s><small> one-time</small></h3><p>First month free on either plan.</p><Features items={["Shop setup & onboarding", "Includes 4 training days", "First month free"]} /><div><small>Additional training</small><strong>{money(PRICING.additionalTrainingPerDay)}/day</strong></div><a className="lp-secondary lp-plan-cta" href="mailto:Tarek-Samara@LBC-HUB.COM?subject=LBC%20Auto%20setup%20%26%20training"><Mail aria-hidden="true" /> Talk to our team</a></article>
      {PLANS.map((plan) => <article key={plan.tier} className={plan.featured ? "is-featured" : undefined}><span>{plan.tier}</span><h3>{money(plan.price)}<small>/month</small></h3><p>{plan.blurb}</p><p>First month free, then {money(plan.price)}/month.</p><Features items={plan.features} /><button type="button" className={`${plan.featured ? "lp-primary" : "lp-secondary"} lp-plan-cta`} onClick={onStart}>Get started — first month free <ArrowRight aria-hidden="true" /></button></article>)}
    </div>
    <p className="lp-pricing-note">Every shop starts with a 7-day free trial, no payment needed. New Year promo: one-time setup {money(PRICING.setupPromo)} (regular {money(PRICING.setupRegular)}), first month free, then {money(PRICING.basicMonthly)}/month Basic or {money(PRICING.proMonthly)}/month Pro. LBC AI Diagnostics is part of Pro and needs a compatible OBD2 adapter.</p>
  </div></section>;
}
