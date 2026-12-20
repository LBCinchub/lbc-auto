import React, { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Loader2, Play, Square, Download, AlertTriangle, Gauge, TrendingUp, Sparkles, Info, RefreshCw, BrainCircuit,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { LIVE_PIDS, EV_PIDS, checkAlerts, getGaugeStatus, getPidDefinition, parsePIDResponse, isLikelyHybrid } from "@/lib/obd/pids";
import LiveGauge from "@/components/scanner/LiveGauge";
import SignalQualityBadge from "@/components/scanner/SignalQualityBadge";
import { validateLiveValue, computeSignalQuality, BAD_DATA_MESSAGE, NO_DATA_MESSAGE } from "@/lib/obd/validateLiveData";

export default function LiveDataMode({ clientRef, connState, isLive, vehicle, onLiveDataChange, scanResults, onAskLumina }) {
  const [streaming, setStreaming] = useState(false);
  const [liveData, setLiveData] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [streamTime, setStreamTime] = useState(0);
  const [logging, setLogging] = useState(false);
  const [logData, setLogData] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(null);
  // Validation state: which PIDs this vehicle supports, what the last poll
  // rejected, and the resulting signal quality. Rejected values are never
  // shown as readings \u2014 they are reported as bad data instead.
  const [supportedPids, setSupportedPids] = useState(null);
  const [protocol, setProtocol] = useState("");
  const [dataQuality, setDataQuality] = useState(null);
  const [rejectedReadings, setRejectedReadings] = useState([]);
  const intervalRef = useRef(null);
  const startTimeRef = useRef(null);

  const selectedVehicle = vehicle;
  const isEV = isLikelyHybrid(selectedVehicle);
  const activePids = isEV ? [...LIVE_PIDS, ...EV_PIDS] : LIVE_PIDS;
  const connected = connState === "connected";

  // PIDs this vehicle actually supports. Until the adapter reports them we
  // poll everything, as before; once known, unsupported PIDs are not polled
  // and not shown, so a missing gauge means "not supported", not "no data".
  const visiblePids =
    supportedPids && supportedPids.length > 0
      ? activePids.filter((pid) => supportedPids.includes(pid.pid))
      : activePids;

  // Ask the adapter which Mode 01 PIDs the vehicle supports, and which
  // protocol is in use, once a connection is up.
  useEffect(() => {
    if (!connected || !clientRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const pids = await clientRef.current.getSupportedPids();
        if (!cancelled && Array.isArray(pids) && pids.length > 0) setSupportedPids(pids);
      } catch {
        // Support list unknown \u2014 keep polling everything.
      }
      try {
        const info = clientRef.current.getConnectionInfo?.();
        if (!cancelled && info?.protocol) setProtocol(info.protocol);
      } catch {
        // Protocol unknown \u2014 the badge says so.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, clientRef]);

  const pollPIDs = useCallback(async () => {
    if (!clientRef.current || !streaming) return;
    const pidsToPoll =
      supportedPids && supportedPids.length > 0
        ? activePids.filter((pid) => supportedPids.includes(pid.pid))
        : activePids;
    const updates = {};
    const rejected = [];
    for (const pid of pidsToPoll) {
      try {
        const res = await clientRef.current.readPID(pid.pid);
        if (!res) continue;
        const parsed = parsePIDResponse(res, pid.pid);
        if (parsed === null || parsed === undefined) continue;
        const value = pid.formula(parsed);
        // Validation: an implausible, non-numeric or unsupported value is
        // rejected with a reason instead of being displayed as a reading.
        const check = validateLiveValue(pid.key, value, supportedPids);
        if (!check.ok) {
          rejected.push({ key: pid.key, pid: pid.pid, label: pid.label, value, reason: check.reason });
          continue;
        }
        updates[pid.key] = value;
      } catch (err) {
        console.error(`PID ${pid.pid} read failed:`, err);
      }
    }
    const quality = computeSignalQuality({
      validCount: Object.keys(updates).length,
      rejectedCount: rejected.length,
      totalCount: pidsToPoll.length,
      connected: true,
    });
    setDataQuality(quality);
    setRejectedReadings(rejected);
    // Keep the last valid value for a reading that failed this poll \u2014
    // never replace it with a rejected or missing value.
    if (Object.keys(updates).length > 0) {
      setLiveData((prev) => ({ ...prev, ...updates }));
    }
    setAlerts(checkAlerts(updates));
    if (logging) {
      setLogData((prev) => [...prev.slice(-199), { time: new Date().toISOString(), ...updates }]);
    }
  }, [clientRef, streaming, activePids, supportedPids, logging]);

  useEffect(() => {
    if (streaming && connected) {
      startTimeRef.current = Date.now();
      intervalRef.current = setInterval(pollPIDs, 1000);
      const timeInterval = setInterval(() => {
        setStreamTime(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 1000);
      return () => {
        clearInterval(intervalRef.current);
        clearInterval(timeInterval);
      };
    }
  }, [streaming, connected, pollPIDs]);

  useEffect(() => {
    if (onLiveDataChange) onLiveDataChange(liveData);
  }, [liveData, onLiveDataChange]);

  const handleAnalyzeLiveData = async () => {
    setAnalyzing(true);
    try {
      const prompt = `Analyze these live OBD-II readings from a ${selectedVehicle?.year || ""} ${selectedVehicle?.make || ""} ${selectedVehicle?.model || ""} and identify any anomalies or concerns. Do not make up data \u2014 only comment on the readings provided. Readings: ${JSON.stringify(liveData)}. Trouble codes: ${JSON.stringify(scanResults?.map((c) => c.code) || [])}`;
      const result = await base44.integrations.Core.InvokeLLM({
        prompt,
        response_json_schema: {
          type: "object",
          properties: {
            overall_status: { type: "string" },
            anomalies: { type: "array", items: { type: "string" } },
            recommendations: { type: "array", items: { type: "string" } },
            summary: { type: "string" },
          },
        },
      });
      setAiAnalysis(result);
    } catch (err) {
      console.error("Live data analysis failed:", err);
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleStreaming = () => {
    setStreaming((prev) => !prev);
    if (!streaming) setStreamTime(0);
  };

  const startLogging = () => {
    setLogging(true);
    setLogData([]);
  };
  const stopLogging = () => setLogging(false);

  const handleExportCSV = () => {
    if (logData.length === 0) return;
    const headers = Object.keys(logData[0]).join(",");
    const rows = logData.map((row) => Object.values(row).join(",")).join("\n");
    const blob = new Blob([`${headers}\n${rows}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `live-data-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeAlerts = alerts.filter((a) => a.level === "critical" || a.level === "warning");
  const hasValidData = Object.keys(liveData).length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Live Data Stream</h3>
          <p className="text-xs text-slate-400">
            {streaming ? `Streaming \u00b7 ${streamTime}s` : "Paused"} \u00b7 Only validated readings are shown
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleAnalyzeLiveData} disabled={analyzing} className="border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20">
            {analyzing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BrainCircuit className="mr-2 h-4 w-4" />}
            Analyze Live Data
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={logData.length === 0}>
            <Download className="mr-2 h-4 w-4" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={logging ? stopLogging : startLogging}>
            {logging ? "Stop Logging" : "Start Logging"}
          </Button>
          <Button size="sm" onClick={toggleStreaming} disabled={!connected} className={streaming ? "bg-red-600 hover:bg-red-500" : "bg-emerald-600 hover:bg-emerald-500"}>
            {streaming ? <><Square className="mr-2 h-4 w-4" /> Stop Stream</> : <><Play className="mr-2 h-4 w-4" /> Start Stream</>}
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
          <span className="font-semibold text-white">{NO_DATA_MESSAGE}.</span> Connect the adapter to see live readings \u2014 nothing is shown until the vehicle is connected.
        </div>
      ) : null}

      {connected && !hasValidData && rejectedReadings.length > 0 ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <span className="font-semibold">{BAD_DATA_MESSAGE}</span> No valid readings in the last poll. Rejected: {rejectedReadings.map((r) => r.reason).join("; ")}
        </div>
      ) : null}

      {connected && supportedPids && supportedPids.length > 0 && visiblePids.length < activePids.length ? (
        <p className="text-xs text-slate-400">
          Showing {visiblePids.length} of {activePids.length} PIDs \u2014 the rest are not supported by this vehicle.
        </p>
      ) : null}

      {activeAlerts.length > 0 && (
        <div className="space-y-2">
          {activeAlerts.map((alert, idx) => (
            <div key={idx} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${alert.level === "critical" ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{alert.message}</span>
            </div>
          ))}
        </div>
      )}

      {hasValidData ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {visiblePids.map((pid) => (
            <LiveGauge
              key={pid.key}
              label={pid.label}
              value={liveData[pid.key]}
              unit={pid.unit}
              min={pid.min}
              max={pid.max}
              icon={pid.icon}
              color={pid.color}
              status={getGaugeStatus(pid, liveData[pid.key])}
              formatValue={pid.format}
            />
          ))}
        </div>
      ) : connected ? (
        <div className="rounded-2xl border border-slate-700/60 bg-slate-900/60 p-8 text-center">
          <Gauge className="mx-auto mb-3 h-10 w-10 text-slate-600" />
          <p className="font-medium text-slate-300">{NO_DATA_MESSAGE} \u2014 no live readings yet.</p>
          <p className="mt-1 text-sm text-slate-500">Start streaming to see live sensor readings from the vehicle.</p>
        </div>
      ) : null}

      {aiAnalysis && (
        <div className="rounded-2xl border border-purple-500/30 bg-purple-500/5 p-4">
          <h4 className="mb-2 flex items-center gap-2 font-semibold text-purple-300">
            <Sparkles className="h-4 w-4" /> Lumina Live Data Analysis
          </h4>
          <p className="text-sm text-slate-300"><span className="font-medium text-white">Status:</span> {aiAnalysis.overall_status}</p>
          <p className="mt-2 text-sm text-slate-300">{aiAnalysis.summary}</p>
          {aiAnalysis.anomalies?.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">Anomalies</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-300">
                {aiAnalysis.anomalies.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
          )}
          {aiAnalysis.recommendations?.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Recommendations</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-300">
                {aiAnalysis.recommendations.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {logData.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-700/60">
          <div className="border-b border-slate-700/60 bg-slate-900/80 px-4 py-3">
            <h4 className="flex items-center gap-2 font-semibold text-white">
              <TrendingUp className="h-4 w-4 text-emerald-400" /> Data Log ({logData.length} samples)
            </h4>
          </div>
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-4 py-2">Time</th>
                  {Object.keys(logData[0]).filter((k) => k !== "time").map((key) => (
                    <th key={key} className="px-4 py-2">{getPidDefinition(key)?.label || key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logData.slice(-20).reverse().map((row, idx) => (
                  <tr key={idx} className="border-t border-slate-800 text-slate-300">
                    <td className="px-4 py-2">{new Date(row.time).toLocaleTimeString()}</td>
                    {Object.keys(row).filter((k) => k !== "time").map((key) => (
                      <td key={key} className="px-4 py-2">{typeof row[key] === "number" ? row[key].toFixed(1) : row[key]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
