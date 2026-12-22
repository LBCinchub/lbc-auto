import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Gauge } from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";

// LBC Auto is free for everyone (2026-12-22): no plans, trials, setup fees, or payment wall.
export default function Billing() {
  const navigate = useNavigate();
  return (
    <div className="space-y-8">
      <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sky-400 hover:text-sky-300 transition-colors mb-4">
        <ArrowLeft className="w-4 h-4" />
        <span className="text-sm font-medium">Back</span>
      </button>
      <PageHeader title="Billing" subtitle="LBC Auto is free for everyone" />
      <div className="rounded-xl border border-green-500/30 bg-green-500/10 p-6 space-y-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-lg bg-green-500/20 flex items-center justify-center flex-shrink-0">
            <CheckCircle2 className="w-6 h-6 text-green-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-white mb-1">Everything is free — $0</h3>
            <p className="text-green-200">Full access to every feature, including LBC AI Diagnostics and document texting. No trial, no plan, no setup fee, and no payment method needed.</p>
          </div>
        </div>
      </div>
      <div className="rounded-xl border border-gray-800/50 bg-gray-900/50 p-6 space-y-4">
        <div className="flex items-center gap-3">
          <Gauge className="w-5 h-5 text-sky-400" />
          <h3 className="font-semibold text-white">Your access</h3>
        </div>
        <p className="text-gray-400 text-sm">Every signed-in shop gets the full top tier automatically. There is nothing to upgrade and nothing to renew.</p>
      </div>
    </div>
  );
}
