import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { lookupDtc } from "@/lib/dtcDatabase";
import DtcAiAnalysis from "@/components/scanner/DtcAiAnalysis";
import { base44 } from "@/api/base44Client";
import { describeDtc, compareScans } from "@/lib/obd/validateLiveData";
import {
  X, Car, AlertTriangle, CheckCircle2, XCircle, ShieldAlert, Activity, FileText, Loader2, ArrowRight, Gauge, RefreshCw, Printer, Save, Wrench,
  History
} from "lucide-react";

/**
 * Full-screen professional report card shown when scan completes.
 * Non-dismissable by outside click or ESC (only the X / action buttons).
 */
export default function ScanReportCard({
  autoVehicle, scanResults, aiSummary, aiMessages = [], saving, savingScan, savingEstimate, laborRate,
  analysisByCode, analyzingCodes, onAnalyzeCode, onAddCodeToRepairOrder,
  onAskAi, onAskAiCode, onAskAiAll, onAskConnectionHelp,
  onDismiss, onSaveToRepairOrder, onCreateEstimate, onSaveReport, onEnterVehicleManually, onPrint, onStartNewScan
}) {
  const stored = scanResults?.storedCodes || [];
  const pending = scanResults?.pendingCodes || [];
  const permanent = scanResults?.permanentCodes || [];
  const monitors = scanResults?.emissions?.monitors || [];
  const snapshot = scanResults?.liveSnapshot || {};
  const milOn = scanResults?.emissions?.milOn;
  const totalCodes = stored.length + pending.length + permanent.length;
  const ecuUnavailable = scanResults?.ecuResponsive === false;
  const readyCount = monitors.filter((m) => m.complete).length;
  const notReadyCount = monitors.length - readyCount;
  const pct = monitors.length > 0 ? Math.round((readyCount / monitors.length) * 100) : 0;

  // Scan history for this vehicle, so a scan can be compared with the
  // previous one. Scoped by VIN and by this shop, so one shop never sees
  // another shop's scans for the same vehicle.
  const [scanHistory, setScanHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  useEffect(() => {
    const vin = autoVehicle?.vin;
    if (!vin) {
      setScanHistory([]);
      setHistoryLoaded(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const user = await base44.auth.me();
        const filters = user?.email
          ? { vin, shop_owner_email: user.email }
          : { vin };
        const list = await base44.entities.DiagnosticScan.filter(filters, "-created_date", 10);
        if (!cancelled) {
          setScanHistory(Array.isArray(list) ? list : []);
          setHistoryLoaded(true);
        }
      } catch {
        if (!cancelled) setHistoryLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [autoVehicle?.vin]);

  const allCodes = [...stored, ...pending, ...permanent];
  const previousScan = scanHistory.length > 0 ? scanHistory[0] : null;
  const previousCodes = (previousScan?.dtc_codes || []).map((c) => c.code);
  const previousMatchesCurrent =
    previousScan &&
    previousCodes.length === allCodes.length &&
    previousCodes.every((c) => allCodes.some((a) => a.code === c));
  const comparison = previousScan && !previousMatchesCurrent ? compareScans(allCodes, previousScan) : null;

  const severityFor = (code) => {
    const ai = analysisByCode?.[code.code]?.urgency;
    if (ai) return ai;
    return lookupDtc(code.code)?.severity || "medium";
  };
  const sortedStored = [...stored].sort((a, b) => {
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    return (order[severityFor(a)] ?? 2) - (order[severityFor(b)] ?? 2);
  });
  const criticalCodes = allCodes.filter((c) => severityFor(c) === "critical" || severityFor(c) === "high");
  const codesBySeverity = {
    critical: allCodes.filter((c) => severityFor(c) === "critical").length,
    high: allCodes.filter((c) => severityFor(c) === "high").length,
    medium: allCodes.filter((c) => severityFor(c) === "medium").length,
    low: allCodes.filter((c) => severityFor(c) === "low").length,
  };
  const allMonitorsReady = monitors.length > 0 && notReadyCount === 0;
  const isClean = totalCodes === 0;

  const headerBg = isClean
    ? "bg-emerald-500/10 border-emerald-500/25"
    : criticalCodes.length > 0
      ? "bg-red-500/10 border-red-500/25"
      : "bg-amber-500/10 border-amber-500/25";

  const summaryText = isClean
    ? "No fault codes found — all systems reporting normal."
    : criticalCodes.length > 0
      ? `${totalCodes} fault code${totalCodes === 1 ? "" : "s"} found — ${criticalCodes.length} require${criticalCodes.length === 1 ? "s" : ""} immediate attention.`
      : `${totalCodes} fault code${totalCodes === 1 ? "" : "s"} found — review recommended.`;

  const renderCodeRow = (code, type, isPermanent = false) => {
    const info = lookupDtc(code.code);
    const severity = severityFor(code);
    const analysis = analysisByCode?.[code.code];
    const analyzing = analyzingCodes?.[code.code];
    // Every code gets a plain-language description. The AI analysis is
    // shown first when it exists; otherwise the local DTC database is
    // used, and for a code the database does not know, the description says
    // so instead of inventing one.
    const description = analysis?.plain_english || describeDtc(code.code, lookupDtc);
    return (
      <div key={code.code} className="bg-gray-900/80 border border-gray-800 rounded-xl p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 ${severity === "critical" ? "bg-red-500/15 text-red-400" : severity === "high" ? "bg-orange-500/15 text-orange-400" : severity === "medium" ? "bg-amber-500/15 text-amber-400" : "bg-gray-500/15 text-gray-400"}`}>
              {severity === "critical" ? <XCircle className="w-4 h-4" /> : severity === "high" ? <AlertTriangle className="w-4 h-4" /> : severity === "medium" ? <ShieldAlert className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-white text-sm">{code.code}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-800 text-gray-400 border border-gray-700">{type}</span>
                {isPermanent && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">Permanent</span>}
                {info?.system && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20">{info.system}</span>}
              </div>
              <p className="text-xs text-gray-300 mt-0.5">{description}</p>
            </div>
          </div>
          <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${severity === "critical" ? "bg-red-500/15 text-red-300" : severity === "high" ? "bg-orange-500/15 text-orange-300" : severity === "medium" ? "bg-amber-500/15 text-amber-300" : "bg-gray-500/15 text-gray-300"}`}>
            {severity.toUpperCase()}
          </span>
        </div>
        {analysis && (
          <div className="mt-2 ml-9 text-xs text-gray-400 space-y-0.5">
            <p><span className="text-gray-200 font-medium">Likely cause:</span> {analysis.likely_cause}</p>
            <p><span className="text-gray-200 font-medium">Fix:</span> {analysis.fix}</p>
            {analysis.estimated_cost && <p><span className="text-gray-200 font-medium">Estimated cost:</span> {analysis.estimated_cost}</p>}
          </div>
        )}
        <div className="mt-2 ml-9 flex flex-wrap gap-1.5">
          <button onClick={() => onAskAiCode?.(code)} className="text-[11px] px-2.5 py-1 rounded-full bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 text-violet-300 transition-colors">Ask Lumina</button>
          <button onClick={() => onAnalyzeCode?.(code)} disabled={analyzing} className="text-[11px] px-2.5 py-1 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 transition-colors disabled:opacity-50">
            {analyzing ? "Analyzing..." : "Analyze Code"}
          </button>
          <button onClick={() => onAddCodeToRepairOrder?.(code)} className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 transition-colors">+ Repair Order</button>
        </div>
      </div>
    );
  };

  const SectionTitle = ({ icon, title, count }) => (
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-bold text-white flex items-center gap-2">{icon}{title}</h3>
      {count !== undefined && <span className="text-[11px] text-gray-500">{count}</span>}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm overflow-y-auto" role="dialog" aria-modal="true">
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        <div className={`rounded-2xl border p-5 ${headerBg}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${isClean ? "bg-emerald-500/15 text-emerald-400" : criticalCodes.length > 0 ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-400"}`}>
                {isClean ? <CheckCircle2 className="w-6 h-6" /> : criticalCodes.length > 0 ? <XCircle className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-white leading-tight">Scan Complete</h2>
                <p className="text-sm text-gray-300 mt-0.5">{summaryText}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {autoVehicle ? `${autoVehicle.year || ""} ${autoVehicle.make || ""} ${autoVehicle.model || ""}`.trim() : "Vehicle not identified"} {autoVehicle?.vin ? `· VIN ${autoVehicle.vin}` : ""} {autoVehicle?.mileage ? `· ${Number(autoVehicle.mileage).toLocaleString()} km` : ""}
                </p>
              </div>
            </div>
            <button onClick={onDismiss} className="shrink-0 w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 border border-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors" aria-label="Close report">
              <X className="w-4 h-4" />
            </button>
          </div>
          {!isClean && (
            <div className="flex flex-wrap gap-1.5 mt-4">
              {codesBySeverity.critical > 0 && <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">{codesBySeverity.critical} Critical</span>}
              {codesBySeverity.high > 0 && <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30">{codesBySeverity.high} High</span>}
              {codesBySeverity.medium > 0 && <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">{codesBySeverity.medium} Medium</span>}
              {codesBySeverity.low > 0 && <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-gray-500/15 text-gray-300 border border-gray-500/30">{codesBySeverity.low} Low</span>}
            </div>
          )}
        </div>

        {ecuUnavailable && (
          <div className="bg-red-500/10 border border-red-500/25 rounded-2xl p-4 flex gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-300">ECU did not respond</p>
              <p className="text-xs text-gray-300 mt-0.5">No fault codes were returned. Check the adapter connection and ignition, then scan again.</p>
              <div className="flex gap-2 mt-2">
                <Button size="sm" variant="outline" onClick={onAskConnectionHelp} className="border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20 h-7 text-xs">Ask Lumina for help</Button>
                <Button size="sm" variant="outline" onClick={onStartNewScan} className="h-7 text-xs">Scan Again</Button>
              </div>
            </div>
          </div>
        )}

        {totalCodes > 0 && (
          <div className="bg-gray-950/90 border border-gray-800 rounded-2xl p-4 space-y-3">
            <SectionTitle icon={<AlertTriangle className="w-4 h-4 text-amber-400" />} title="Fault Codes" count={`${totalCodes} code${totalCodes === 1 ? "" : "s"}`} />
            {stored.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Stored ({stored.length})</p>
                {sortedStored.map((c) => renderCodeRow(c, "Stored"))}
              </div>
            )}
            {pending.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Pending ({pending.length})</p>
                {pending.map((c) => renderCodeRow(c, "Pending"))}
              </div>
            )}
            {permanent.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Permanent ({permanent.length})</p>
                {permanent.map((c) => renderCodeRow(c, "Permanent", true))}
              </div>
            )}
          </div>
        )}

        {totalCodes > 0 && (
          <div className="bg-gray-950/90 border border-gray-800 rounded-2xl p-4 space-y-3">
            <SectionTitle icon={<History className="w-4 h-4 text-sky-400" />} title="Compared with the previous scan" />
            {!autoVehicle?.vin ? (
              <p className="text-xs text-gray-400">No VIN was read from the vehicle, so past scans for this vehicle cannot be matched. Identify the vehicle to compare with its scan history.</p>
            ) : !historyLoaded ? (
              <p className="text-xs text-gray-400">Loading previous scans...</p>
            ) : !previousScan ? (
              <p className="text-xs text-gray-400">No previous scans for this vehicle yet — this scan becomes the baseline for the next visit.</p>
            ) : previousMatchesCurrent ? (
              <p className="text-xs text-gray-300">No changes since the last scan on {new Date(previousScan.created_date).toLocaleDateString()} — the same {previousCodes.length} code{previousCodes.length === 1 ? "" : "s"} {previousCodes.length === 1 ? "was" : "were"} present then.</p>
            ) : comparison ? (
              <div className="space-y-2 text-xs">
                <p className="text-gray-400">Previous scan: {new Date(previousScan.created_date).toLocaleDateString()} ({comparison.previousCount} code{comparison.previousCount === 1 ? "" : "s"})</p>
                {comparison.newCodes.length > 0 && (
                  <p className="text-red-300"><span className="font-semibold">New since then:</span> {comparison.newCodes.join(", ")}</p>
                )}
                {comparison.clearedCodes.length > 0 && (
                  <p className="text-emerald-300"><span className="font-semibold">Cleared since then:</span> {comparison.clearedCodes.join(", ")}</p>
                )}
                {comparison.persistentCodes.length > 0 && (
                  <p className="text-amber-300"><span className="font-semibold">Still present:</span> {comparison.persistentCodes.join(", ")}</p>
                )}
              </div>
            ) : null}
            {scanHistory.length > 1 && (
              <div className="border-t border-gray-800 pt-2">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Earlier scans for this vehicle</p>
                <ul className="space-y-1">
                  {scanHistory.slice(1, 6).map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-xs text-gray-400">
                      <span>{new Date(s.created_date).toLocaleDateString()}</span>
                      <span>{(s.dtc_codes || []).length} code{(s.dtc_codes || []).length === 1 ? "" : "s"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="bg-gray-950/90 border border-gray-800 rounded-2xl p-4 space-y-3">
          <SectionTitle icon={<Activity className="w-4 h-4 text-sky-400" />} title="Lumina Scan Follow-up" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => onAskAiAll?.()} className="bg-violet-600 hover:bg-violet-500 text-white h-8 text-xs">Ask Lumina about all codes</Button>
            <Button size="sm" variant="outline" onClick={() => onAskAi?.("What should I check first based on these codes?")} className="h-8 text-xs">What should I check first?</Button>
            <Button size="sm" variant="outline" onClick={() => onAskAi?.("Explain these codes in plain language for the customer")} className="h-8 text-xs">Explain for the customer</Button>
          </div>
          {aiMessages.length > 0 && (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {aiMessages.map((m, i) => (
                <div key={i} className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${m.role === "user" ? "bg-violet-500/10 border border-violet-500/20 text-violet-100 ml-6" : "bg-gray-900 border border-gray-800 text-gray-200 mr-6"}`}>
                  {m.content}
                </div>
              ))}
            </div>
          )}
        </div>

        {monitors.length > 0 && (
          <div className="bg-gray-950/90 border border-gray-800 rounded-2xl p-4 space-y-3">
            <SectionTitle icon={<Gauge className="w-4 h-4 text-emerald-400" />} title="Emissions Readiness" count={`${readyCount}/${monitors.length} ready (${pct}%)`} />
            {milOn !== undefined && (
              <p className={`text-xs font-medium ${milOn ? "text-red-300" : "text-emerald-300"}`}>
                {milOn ? "Malfunction Indicator Lamp (MIL) is ON" : "Malfunction Indicator Lamp (MIL) is OFF"}
              </p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {monitors.map((m) => (
                <div key={m.name} className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 ${m.complete ? "bg-emerald-500/5 border-emerald-500/20" : "bg-amber-500/5 border-amber-500/20"}`}>
                  {m.complete ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  <span className="text-[11px] text-gray-300 leading-tight">{m.name}</span>
                </div>
              ))}
            </div>
            {!allMonitorsReady && <p className="text-[11px] text-gray-500">Not all monitors are ready — drive cycle may be incomplete.</p>}
          </div>
        )}

        {Object.keys(snapshot).length > 0 && (
          <div className="bg-gray-950/90 border border-gray-800 rounded-2xl p-4 space-y-3">
            <SectionTitle icon={<Gauge className="w-4 h-4 text-cyan-400" />} title="Live Snapshot at Scan Time" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(snapshot).map(([k, v]) => (
                <div key={k} className="bg-gray-900/80 border border-gray-800 rounded-lg px-3 py-2">
                  <p className="text-[10px] text-gray-500 uppercase tracking-wide">{k}</p>
                  <p className="text-sm font-semibold text-white">{typeof v === "number" ? v.toFixed(1) : String(v)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pb-2">
          <Button onClick={onSaveToRepairOrder} disabled={saving} className="bg-emerald-600 hover:bg-emerald-500 text-white">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Wrench className="w-4 h-4 mr-2" />} Save to Repair Order
          </Button>
          <Button onClick={onCreateEstimate} disabled={savingEstimate} variant="outline">
            {savingEstimate ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileText className="w-4 h-4 mr-2" />} Create Estimate
          </Button>
          <Button onClick={onSaveReport} disabled={savingScan} variant="outline">
            {savingScan ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />} Save Report
          </Button>
          <Button onClick={onPrint} variant="outline">
            <Printer className="w-4 h-4 mr-2" /> Print
          </Button>
          <Button onClick={onStartNewScan} variant="outline">
            <RefreshCw className="w-4 h-4 mr-2" /> New Scan
          </Button>
          <Button onClick={onDismiss} variant="outline">
            <X className="w-4 h-4 mr-2" /> Close
          </Button>
        </div>
      </div>
    </div>
  );
}
