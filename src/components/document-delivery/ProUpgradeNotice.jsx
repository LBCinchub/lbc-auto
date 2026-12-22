import React from "react";
import { AlertTriangle } from "lucide-react";

// Shown only if the server refuses document texting. Texting is free for
// everyone, so this is never an upgrade prompt — just a retry/support note.
export default function ProUpgradeNotice({ lock }) {
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-amber-800 bg-amber-950/30 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-amber-200">
        <AlertTriangle className="h-4 w-4" /> Texting unavailable right now
      </p>
      <p className="text-gray-300">{lock?.message || "This text couldn't be sent right now. Nothing was sent — please try again."}</p>
      <p className="text-xs text-gray-500">Document texting is free for everyone. Email, print and download are also available.</p>
    </div>
  );
}