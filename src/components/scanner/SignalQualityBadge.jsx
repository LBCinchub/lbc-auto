import React from "react";
import { Signal, AlertTriangle } from "lucide-react";
import { BAD_DATA_MESSAGE } from "@/lib/obd/validateLiveData";

// Connection health / signal-quality indicator for the AI Scanner.
// Shows the protocol in use, how many of the vehicle's PIDs are actually
// supported, and what share of the last live-data poll was valid. When the
// adapter sends bad data it says so plainly instead of letting garbled
// numbers pass as readings.
const LABEL_STYLES = {
  Excellent: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  Good: "bg-teal-500/10 text-teal-300 border-teal-500/30",
  Fair: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  Poor: "bg-red-500/10 text-red-300 border-red-500/30",
  "No valid data": "bg-red-500/10 text-red-300 border-red-500/30",
  "No data": "bg-slate-500/10 text-slate-300 border-slate-500/30",
  "Not connected": "bg-slate-500/10 text-slate-300 border-slate-500/30",
};

export default function SignalQualityBadge({
  quality = null,
  protocol = "",
  supportedPidCount = null,
  totalPidCount = null,
  rejected = [],
}) {
  const label = quality?.label ?? "No data";
  const score = quality?.score ?? 0;
  const style = LABEL_STYLES[label] ?? LABEL_STYLES["No data"];
  const badData = Boolean(quality?.badData) || (quality?.rejectedCount ?? 0) > 0;

  return (
    <div className="rounded-xl border border-slate-700/60 bg-slate-900/60 p-3" data-testid="signal-quality-badge">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${style}`}>
          <Signal className="h-3.5 w-3.5" />
          Signal: {label}{quality && quality.totalCount > 0 ? ` (${score}%)` : ""}
        </span>
        {protocol ? (
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300">
            Protocol: {protocol}
          </span>
        ) : (
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-400">
            Protocol: not detected
          </span>
        )}
        {supportedPidCount !== null && totalPidCount !== null ? (
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300">
            Supported PIDs: {supportedPidCount} of {totalPidCount}
          </span>
        ) : null}
        {quality && quality.totalCount > 0 ? (
          <span className="text-xs text-slate-400">
            {quality.validCount} valid \u00b7 {quality.rejectedCount} rejected
          </span>
        ) : (
          <span className="text-xs text-slate-400">No data</span>
        )}
      </div>
      {badData ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-red-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {BAD_DATA_MESSAGE}
          {rejected.length > 0 ? ` Rejected: ${rejected.slice(0, 3).map((r) => r.reason).join("; ")}${rejected.length > 3 ? ` (and ${rejected.length - 3} more)` : ""}` : ""}
        </p>
      ) : null}
    </div>
  );
}
