import React, { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Loader2, Play, Square, Download, AlertTriangle, Database, FileText, Activity, Signal,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { LIVE_PIDS, EV_PIDS, checkAlerts, getGaugeStatus, isLikelyHybrid } from "@/lib/obd/pids";
import LiveGauge from "@/components/scanner/LiveGauge";
import SignalQualityBadge from "@/components/scanner/SignalQualityBadge";
import ExtendedLiveData from "@/components/scanner/ExtendedLiveData";
import {
  validateLiveValue, computeSignalQuality, isAdapterErrorResponse, isValidObdFrame, BAD_DATA_MESSAGE, NO_DATA_MESSAGE,
} from "@/lib/obd/validateLiveData";

export default function LiveDataMode({ clientRef, connState, selectedVehicle, onBack }) {
  const [streaming, setStreaming] = useState(false);
  const [liveData, setLiveData] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [streamTime, setStreamTime] = useState(0);
  const [logging, setLogging] = useState(false);
  const [logData, setLogData] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(null);

  // Validation state: which PIDs this vehicle supports, what the adapter
  // rejected, and the resulting signal quality. Rejected values are never
  // shown as readings — they are reported as bad data instead.
  const [supportedPids, setSupportedPids] = useState(null);
  const [protocol, setProtocol] = useState("");
  const [dataQuality, setDataQuality] = useState(null);
  const [rejectedReadings, setRejectedReadings] = useState([]);

  const isEV = isLikelyHybrid(selectedVehicle);
  const activePids = isEV ? [...LIVE_PIDS, ...EV_PIDS] : LIVE_PIDS;
  const connected = connState === "connected";
  const visiblePids = supportedPids && supportedPids.length > 0 ? activePids.filter((pid) => supportedPids.includes(pid.pid)) : activePids;

  // Poll the supported PIDs only, validate every reading, and never show a
  // rejected value as if it were real.
  const pollPIDs = useCallback(async () => {
    if (!clientRef.current) return;
    const updates = {};
    const rejected = [];
    const targets = supportedPids && supportedPids.length > 0
      ? activePids.filter((pid) => supportedPids.includes(pid.pid))
      : activePids;
    for (const pid of targets) {
      try {
        const res = await clientRef.current.readPID(pid.pid);
        if (!res) continue;
        if (isAdapterErrorResponse(res)) {
          rejected.push({
            key: pid.key, pid: pid.pid, label: pid.name, value: null, reason: BAD_DATA_MESSAGE,
          });
          continue;
        }
        if (!isValidObdFrame(res)) {
          rejected.push({
            key: pid.key, pid: pid.pid, label: pid.name, value: null,
            reason: `Garbled response for ${pid.name} — ignored.`,
          });
          continue;
        }
        const parsed = clientRef.current.parsePIDResponse(res, pid.pid);
        if (!parsed || parsed.length < pid.formula.length) continue;
        const value = pid.formula(...parsed);
        const check = validateLiveValue(pid.key, value, supportedPids);
        if (!check.ok) {
          rejected.push({
            key: pid.key, pid: pid.pid, label: pid.name, value, reason: check.reason,
          });
          continue;
        }
        updates[pid.key] = value;
      } catch {
        continue;
      }
    }
    const quality = computeSignalQuality({
      validCount: Object.keys(updates).length,
      rejectedCount: rejected.length,
      totalCount: targets.length,
      connected,
    });
    setDataQuality(quality);
    setRejectedReadings(rejected);
    // Keep the last valid value for a reading that failed this poll — never
    // replace it with a rejected or missing value.
    if (Object.keys(updates).length > 0) {
      setLiveData((prev) => ({ ...prev, ...updates }));
    }
    // checkAlerts expects each reading as an object with a .value property.
    setAlerts(checkAlerts(Object.fromEntries(Object.entries(updates).map(([k, v]) => [k, { value: v }]))));
    if (logging) {
      setLogData((prev) => [...prev.slice(-199), { time: new Date().toISOString(), ...updates }]);
    }
  }, [clientRef, supportedPids, activePids, connected, logging]);

  // Ask the adapter once, on connect, which PIDs this vehicle supports and
  // which protocol it is using. getSupportedPids returns a Set of "01XX"
  // codes, so it is converted to an array here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!clientRef.current || !connected) return;
      try {
        const pids = await clientRef.current.getSupportedPids();
        const pidList = Array.isArray(pids) ? pids : pids instanceof Set ? [...pids] : [];
        if (!cancelled && pidList.length > 0) setSupportedPids(pidList);
      } catch {
        // Keep polling all PIDs; the validator still rejects bad values.
      }
      try {
        const info = await clientRef.current.getConnectionInfo();
        if (!cancelled && info?.protocol) setProtocol(info.protocol);
      } catch {
        // Protocol stays unknown; the badge says so.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientRef, connected]);

  useEffect(() => {
    if (!streaming) return undefined;
    const id = setInterval(() => {
      setStreamTime((t) => t + 1);
      pollPIDs();
    }, 1000);
    return () => clearInterval(id);
  }, [streaming, pollPIDs]);

  useEffect(() => {
    if (!streaming || !connected) return;
    pollPIDs();
  }, [streaming, connected, pollPIDs]);

  const vehicleDesc = selectedVehicle
    ? `${selectedVehicle.year || ""} ${selectedVehicle.make || ""} ${selectedVehicle.model || ""}`.trim()
    : "this vehicle";

  const analyzeWithAI = async () => {
    if (Object.keys(liveData).length === 0) return;
    setAnalyzing(true);
    try {
      const readingsText = Object.entries(liveData).map(([k, v]) => `${k}: ${v}`).join(", ");
      const prompt = `Analyze these live OBD-II readings from a ${vehicleDesc} and explain what they mean in plain language for a mechanic. Flag anything abnormal and suggest what to check next. Do not invent readings or codes.\n\n${readingsText}`;
      const res = await base44.functions.invoke("lbcDiagAI", {
        mode: "chat",
        vehicle: vehicleDesc,
        live_data: liveData,
        prompt,
      });
      setAiAnalysis(res.data?.response || res.data?.message || "No analysis returned.");
    } catch (e) {
      setAiAnalysis(`AI analysis failed: ${e.message || "unknown error"}`);
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleStreaming = () => {
    if (streaming) {
      setStreaming(false);
    } else {
      setLiveData({});
      setAlerts([]);
      setStreamTime(0);
      setAiAnalysis(null);
      setStreaming(true);
      pollPIDs();
    }
  };

  const startLogging = () => {
    setLogData([]);
    setLogging(true);
  };

  const stopLogging = () => setLogging(false);

  const handleExportCSV = () => {
    if (logData.length === 0) return;
    const headers = Object.keys(logData[0]).join(",");
    const rows = logData.map((row) => Object.values(row).join(",")).join("\n");
    const csv = [headers, rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `live-data-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeAlerts = alerts.filter((a) => a.level === "critical" || a.level === "warning");
  const hasValidData = Object.keys(liveData).length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Live Data</h3>
          <p className="text-xs text-slate-400">
            {streaming ? `Streaming · ${streamTime}s` : "Live data stream"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={analyzeWithAI} disabled={analyzing || !hasValidData}>
            {analyzing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Activity className="mr-2 h-4 w-4" />}
            Analyze Live Data
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={logData.length === 0}>
            <Download className="mr-2 h-4 w-4" />
            Export
          </Button>
          <Button variant="outline" size="sm" onClick={logging ? stopLogging : startLogging}>
            {logging ? "Stop Logging" : "Start Logging"}
          </Button>
          <Button size="sm" onClick={toggleStreaming}>
            {streaming ? <><Square className="mr-2 h-4 w-4" /> Stop Streaming</> : <><Play className="mr-2 h-4 w-4" /> Start Streaming</>}
          </Button>
        </div>
      </div>

      <SignalQualityBadge
        quality={dataQuality}
        protocol={protocol}
        supportedPidCount={supportedPids?.length ?? null}
        totalPidCount={activePids.length}
        rejected={rejectedReadings}
      />

      {!connected ? (
        <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-4 text-sm text-slate-300">
          <span className="font-semibold text-white">{NO_DATA_MESSAGE}. </span>
          Connect the adapter to see live data.
        </div>
      ) : null}

      {connected && !hasValidData && rejectedReadings.length > 0 ? (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <span className="font-semibold">{BAD_DATA_MESSAGE}</span>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {rejectedReadings.slice(0, 5).map((r) => (
              <li key={r.key}>{r.reason}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {supportedPids && supportedPids.length > 0 ? (
        <p className="text-xs text-slate-400">
          Showing {visiblePids.length} of {activePids.length} PIDs — the rest are not supported by this vehicle.
        </p>
      ) : null}

      {activeAlerts.length > 0 ? (
        <div className="space-y-2">
          {activeAlerts.map((alert, i) => (
            <div key={i} className={`rounded-2xl border p-3 text-sm ${alert.level === "critical" ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-amber-500/40 bg-amber-500/10 text-amber-200"}`}>
              <AlertTriangle className="mr-2 inline h-4 w-4" />
              {alert.message}
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {visiblePids.map((pid) => (
          <LiveGauge
            key={pid.key}
            pid={pid}
            value={liveData[pid.key]}
            unit={pid.unit}
            status={getGaugeStatus(pid, liveData[pid.key])}
          />
        ))}
      </div>

      {logging && logData.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-700/60">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-700/60 text-slate-400">
                <th className="px-4 py-2">Time</th>
                {Object.keys(logData[0]).filter((k) => k !== "time").map((key) => (
                  <th key={key} className="px-4 py-2">{activePids.find((p) => p.key === key)?.name || key}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logData.slice(-10).map((row, i) => (
                <tr key={i} className="border-b border-slate-800/60">
                  <td className="px-4 py-2 text-slate-400">{new Date(row.time).toLocaleTimeString()}</td>
                  {Object.keys(row).filter((k) => k !== "time").map((key) => (
                    <td key={key} className="px-4 py-2 text-white">{row[key] ?? "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {aiAnalysis ? (
        <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
            <FileText className="h-4 w-4 text-amber-400" />
            AI Analysis
          </div>
          <p className="whitespace-pre-wrap text-sm text-slate-300">{aiAnalysis}</p>
        </div>
      ) : null}
        <ExtendedLiveData liveData={liveData} />
    </div>
  );
}
