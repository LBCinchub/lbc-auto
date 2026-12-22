import React from "react";
import { Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";

// Kept only so old links/bookmarks land somewhere harmless: LBC Auto is free
// for everyone, so there is no payment wall anymore.
export default function PaymentWall() {
  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-gray-800 bg-gray-900/50 p-8 text-center space-y-4">
        <CheckCircle2 className="w-10 h-10 text-green-400 mx-auto" />
        <h1 className="text-2xl font-bold text-white">LBC Auto is free</h1>
        <p className="text-gray-400 text-sm">Every feature is included for everyone at $0 — no trial, plan, or payment needed.</p>
        <Link to="/" className="inline-block bg-sky-500 hover:bg-sky-600 text-white font-semibold px-6 py-2 rounded-lg">Go to LBC Auto</Link>
      </div>
    </div>
  );
}