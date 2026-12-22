import React from "react";
import { ArrowRight, Check } from "lucide-react";

const FEATURES = ["Center Control Dashboard & end-of-day reports", "Customers, vehicles & service history", "Appointments, online booking & intake", "Estimates, approvals & repair orders", "Invoices, payments & receipts", "Technician portal, time tracking & payroll summaries", "Parts inventory & VIN lookup", "Secure customer portal & LBC Auto AI assistant", "LBC AI Diagnostics", "AI Scanner: Scan, Live Data & Tech Mode", "Technician-reviewed DTC guidance", "Printable scan & health reports", "Save scans to repair orders & estimates", "Text estimates & invoices to customers"];

const Features = ({ items }) => <ul className="lp-plan-features">{items.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>;

export default function PricingSection({ onStart }) {
  return <section id="pricing" className="lp-section lp-pricing"><div className="lp-container">
    <div className="lp-section-head"><span className="lp-eyebrow">FREE FOR EVERYONE</span><h2>Everything included. $0.</h2><p>No plans, no trial, no setup fee — every shop gets full access.</p></div>
    <div className="lp-pricing-grid">
      <article className="is-featured"><span>ALL FEATURES</span><h3>$0<small>/month</small></h3><p>Complete shop management with AI diagnostics, free for every shop.</p><Features items={FEATURES} /><button type="button" className="lp-primary lp-plan-cta" onClick={onStart}>Get started free <ArrowRight aria-hidden="true" /></button></article>
    </div>
    <p className="lp-pricing-note">LBC Auto is free for everyone — no payment needed. LBC AI Diagnostics needs a compatible OBD2 adapter.</p>
  </div></section>;
}