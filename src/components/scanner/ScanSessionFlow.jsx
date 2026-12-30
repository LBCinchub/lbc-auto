import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Hexagon, Bluetooth, Car, ScanLine, CheckCircle2, Loader2,
  AlertTriangle, RefreshCw, Zap, Activity, FileText,
} from "lucide-react";

const SCAN_STEPS = [
  { key: "stored", label: "Reading stored codes", threshold: 20 },
  { key: "pending", label: "Reading pending codes", threshold: 38 },
  { key: "permanent", label: "Reading permanent codes", threshold: 52 },
  { key: "live", label: "Capturing live data snapshot", threshold: 68 },
  { key: "emissions", label: "Checking emissions readiness", threshold: 84 },
  { key: "freeze", label: "Capturing freeze-frame data", threshold: 92 },
  { key: "ai", label: "Building AI health summary", threshold: 100 },
];

/**
 * Guided professional scanner flow for the Scan tab. Drives the mechanic through
 * Landing → Connecting → Vehicle ID → Full Scan → Complete, with a premium
 * Matco/Snap-on style presentation. All state comes from the parent hook so it
 * persists across tab switches.
 */
export default function ScanSessionFlow({
  connState, connError, connectionStep, ecuIssue, autoVehicle, scanning, scanProgress, scanLabel, scanError, reportReady,
  onConnect, onOpenVehiclePanel, onEnterVehicleManually, onReopenReport, onStartNewScan, onAskConnectionHelp,
}) {
  const [elapsed, setElapsed] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    if (scanning) {
      const start = Date.now();
      timerRef.current = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 500);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [scanning]);

  const isDone = (i) => {
    const next = SCAN_STEPS[i + 1];
    return next ? scanProgress >= next.threshold : scanProgress >= 100;
  };
  const isActive = (i) => !isDone(i) && (i === 0 || isDone(i - 1));

  // ── Connection error ──
  if (connState === "error") {
    const ecuIssue = /ECU|respond|UNABLE|protocol|connect/i.test(connError || "");
    return (
      <StagePanel icon={AlertTriangle} iconColor="text-amber-400" iconBg="bg-amber-500/15">
        <h2 className="text-white font-bold text-lg mb-1">Connection Problem</h2>
        <p className="text-gray-400 text-sm mb-4 max-w-sm mx-auto">
          {ecuIssue
            ? "Adapter detected but vehicle ECU did not respond. Turn ignition ON and retry."
            : connError || "Couldn't connect to the adapter. Make sure it's plugged in and ignition is ON."}
        </p>
        <div className="flex flex-wrap gap-2 justify-center">
          <Button onClick={onConnect} className="bg-sky-600 hover:bg-sky-700 text-white"><RefreshCw className="w-4 h-4 mr-2" /> Retry Connection</Button>
          <Button onClick={() => onAskConnectionHelp(connError)} variant="outline" className="border-gray-700 text-gray-300">Ask AI Why Connection Failed</Button>
        </div>
      </StagePanel>
    );
  }

  // ── Connecting ──
  if (connState === "connecting") {
    return (
      <StagePanel icon={Bluetooth} iconColor="text-sky-400" iconBg="bg-sky-500/15" loading>
        <h2 className="text-white font-bold text-lg mb-1">Preparing Vehicle Communication…</h2>
        <p className="text-gray-400 text-sm mb-4">Establishing a stable adapter and ECU session.</p>
        <div className="space-y-1.5 text-left max-w-xs mx-auto">
          {[
            ["connecting", "Connecting to adapter"],
            ["initializing", "Initializing adapter"],
            ["detecting_protocol", "Detecting vehicle protocol"],
            ["contacting_ecu", "Contacting ECU"],
            ["reading_pids", "Reading supported PIDs"],
          ].map(([key, label], index, steps) => {
            const activeIndex = Math.max(0, steps.findIndex(([step]) => step === connectionStep));
            return <StatusLine key={key} done={index < activeIndex} active={index === activeIndex}>{label}</StatusLine>;
          })}
        </div>
        <p className="text-xs text-gray-500 mt-4">Make sure ignition is ON (key in ACC or engine running).</p>
      </StagePanel>
    );
  }

  // ── Adapter connected, ECU unavailable ──
  if (connState === "connected" && ecuIssue && !autoVehicle) {
    return (
      <StagePanel icon={AlertTriangle} iconColor="text-amber-400" iconBg="bg-amber-500/15">
        <h2 className="text-white font-bold text-lg mb-1">Vehicle ECU Not Responding</h2>
        <p className="text-gray-300 text-sm mb-4 max-w-md mx-auto">Adapter connected, but vehicle ECU is not responding. Turn ignition ON / engine running, verify adapter is fully seated, then retry.</p>
        <div className="flex flex-wrap gap-2 justify-center">
          <Button onClick={onStartNewScan} className="bg-sky-600 hover:bg-sky-700 text-white"><RefreshCw className="w-4 h-4 mr-2" /> Retry ECU</Button>
          <Button onClick={onEnterVehicleManually} variant="outline" className="border-gray-700 text-gray-300"><Car className="w-4 h-4 mr-2" /> Enter Vehicle Manually</Button>
          <Button onClick={() => onAskConnectionHelp(ecuIssue)} variant="outline" className="border-amber-500/40 text-amber-300">Ask AI Why Connection Failed</Button>
        </div>
      </StagePanel>
    );
  }

  // ── Scan failed (error or deadline) — never a silent stuck screen ──
  if (connState === "connected" && scanError && !scanning) {
    return (
      <StagePanel icon={AlertTriangle} iconColor="text-red-400" iconBg="bg-red-500/15">
        <h2 className="text-white font-bold text-lg mb-1">Scan Failed</h2>
        <p className="text-gray-300 text-sm mb-4 max-w-md mx-auto">{scanError}</p>
        <div className="flex flex-wrap gap-2 justify-center">
          {/* Native buttons, not the shared Button: Button's typing is broken
              repo-wide (every usage is a TS2322), so new panels use plain
              buttons with the same classes to avoid adding new type errors. */}
          <button onClick={onStartNewScan} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white"><RefreshCw className="w-4 h-4" /> Retry Scan</button>
          <button onClick={onEnterVehicleManually} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 border border-gray-700 text-gray-300 hover:bg-gray-800"><Car className="w-4 h-4" /> Enter Vehicle Manually</button>
          <button onClick={() => onAskConnectionHelp(scanError)} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 border border-red-500/40 text-red-300 hover:bg-gray-800">Ask AI Why Scan Failed</button>
        </div>
      </StagePanel>
    );
  }

  // ── Vehicle identification ──
  if (connState === "connected" && scanning && !autoVehicle) {
    return (
      <StagePanel icon={Car} iconColor="text-teal-400" iconBg="bg-teal-500/15" loading>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-white font-bold text-lg">Identifying Vehicle…</h2>
          <span className="text-teal-400 font-mono text-sm font-bold">{scanProgress}%</span>
        </div>
        <p className="text-gray-400 text-sm mb-4">{scanLabel || "Reading VIN and mileage from ECU…"}</p>
        <div className="flex items-center gap-3 mb-4 max-w-xs mx-auto">
          <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
            <div className="h-full bg-teal-500 rounded-full transition-all duration-500" style={{ width: `${scanProgress}%` }} />
          </div>
          <span className="text-xs text-gray-500 font-mono shrink-0">
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
          </span>
        </div>
        <div className="space-y-1.5 text-left max-w-xs mx-auto">
          <StatusLine done>Connecting to adapter</StatusLine>
          <StatusLine done>Initializing adapter</StatusLine>
          <StatusLine done>Detecting vehicle protocol</StatusLine>
          <StatusLine done>Contacting ECU</StatusLine>
          <StatusLine done>Reading supported PIDs</StatusLine>
          <StatusLine active>Vehicle identified / reading details</StatusLine>
        </div>
        <p className="text-xs text-gray-500 mt-4">Still working — reading the vehicle can take a minute. Keep the ignition ON.</p>
      </StagePanel>
    );
  }

  // ── Full scan in progress ──
  if (connState === "connected" && scanning && autoVehicle) {
    return (
      <div className="space-y-4">
        <StagePanel icon={ScanLine} iconColor="text-sky-400" iconBg="bg-sky-500/15" loading>
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-white font-bold text-lg">Diagnostic Scan in Progress</h2>
            <span className="text-sky-400 font-mono text-sm font-bold">{scanProgress}%</span>
          </div>
          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
              <div className="h-full bg-sky-500 rounded-full transition-all duration-500" style={{ width: `${scanProgress}%` }} />
            </div>
            <span className="text-xs text-gray-500 font-mono shrink-0">
              {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
            </span>
          </div>
          <div className="space-y-1.5 text-left max-w-xs mx-auto">
            {SCAN_STEPS.map((s, i) => (
              <StatusLine key={s.key} done={isDone(i)} active={isActive(i)}>
                {s.label}
              </StatusLine>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-4 flex items-center justify-center gap-1.5">
            <Activity className="w-3 h-3" /> Switch to Live Data or Tech Mode — the scan continues in the background.
          </p>
        </StagePanel>
      </div>
    );
  }

  // ── Scan complete (report overlay may be on top; this shows when dismissed) ──
  if (connState === "connected" && reportReady && autoVehicle) {
    return (
      <div className="space-y-4">
        <StagePanel icon={CheckCircle2} iconColor="text-emerald-400" iconBg="bg-emerald-500/15">
          <h2 className="text-white font-bold text-lg mb-1">Scan Complete</h2>
          <p className="text-gray-400 text-sm mb-4">Your diagnostic report is ready to review.</p>
          <div className="flex gap-2 justify-center">
            <Button onClick={onStartNewScan} variant="outline" className="border-gray-700 text-gray-300">
              <RefreshCw className="w-4 h-4 mr-1" /> New Scan
            </Button>
            <Button onClick={onReopenReport} className="bg-sky-600 hover:bg-sky-700 text-white">
              <FileText className="w-4 h-4 mr-1" /> View Report
            </Button>
          </div>
        </StagePanel>
      </div>
    );
  }

  if (connState === "connected" && reportReady && !autoVehicle) {
    return (
      <StagePanel icon={Car} iconColor="text-amber-400" iconBg="bg-amber-500/15">
        <h2 className="text-white font-bold text-lg mb-1">Manual Vehicle Entry Required</h2>
        <p className="text-gray-400 text-sm mb-4">The scan can continue, but the VIN or vehicle details were not available automatically.</p>
        <div className="flex flex-wrap gap-2 justify-center">
          <Button onClick={onEnterVehicleManually} className="bg-sky-600 hover:bg-sky-700 text-white"><Car className="w-4 h-4 mr-2" /> Enter Vehicle Manually</Button>
          <Button onClick={onOpenVehiclePanel} variant="outline" className="border-gray-700 text-gray-300">Select Existing Vehicle</Button>
        </div>
      </StagePanel>
    );
  }

  // ── Connected, no scan running and no vehicle identified yet ──
  // (Previously this state returned null — a literally blank page.)
  if (connState === "connected" && !autoVehicle && !scanning) {
    return (
      <StagePanel icon={Car} iconColor="text-teal-400" iconBg="bg-teal-500/15">
        <h2 className="text-white font-bold text-lg mb-1">Connected — Vehicle Not Identified</h2>
        <p className="text-gray-400 text-sm mb-4 max-w-md mx-auto">
          The adapter is connected, but no vehicle has been identified yet. Run the scan, or enter the vehicle manually.
        </p>
        <div className="flex flex-wrap gap-2 justify-center">
          <button onClick={onStartNewScan} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white"><ScanLine className="w-4 h-4" /> Run Scan</button>
          <button onClick={onEnterVehicleManually} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 border border-gray-700 text-gray-300 hover:bg-gray-800"><Car className="w-4 h-4" /> Enter Vehicle Manually</button>
          <button onClick={onOpenVehiclePanel} className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors h-9 px-4 py-2 border border-gray-700 text-gray-300 hover:bg-gray-800">Select Existing Vehicle</button>
        </div>
      </StagePanel>
    );
  }

  // ── Landing (default) ──
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden bg-gradient-to-br from-gray-950 via-gray-900 to-black border border-gray-800 rounded-2xl p-8 text-center">
        <div className="absolute inset-0 bg-gradient-to-br from-sky-500/5 to-transparent pointer-events-none" />
        <div className="relative">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-sky-500/15 flex items-center justify-center">
            <Hexagon className="w-9 h-9 text-sky-400" fill="currentColor" fillOpacity={0.2} strokeWidth={1.5} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight mb-1">AI Vehicle Diagnostic Scan</h1>
          <p className="text-gray-400 text-sm mb-6 max-w-md mx-auto">
            Connect your OBD2 adapter to run a full system scan with AI-powered health analysis.
          </p>
          <Button onClick={onConnect} size="lg" className="bg-sky-600 hover:bg-sky-700 text-white px-8 h-12 text-base font-bold">
            <Zap className="w-5 h-5 mr-2" /> Start Diagnostic Scan
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StepCard step={1} icon={Bluetooth} title="Connect Adapter" desc="Pair your BLE OBD2 dongle and initialize the ELM327 protocol." />
        <StepCard step={2} icon={Car} title="Identify Vehicle" desc="Auto-read VIN and decode year, make, model, and mileage." />
        <StepCard step={3} icon={ScanLine} title="Run Full Scan" desc="Pull all codes, emissions readiness, and live data with AI analysis." />
      </div>

      <div className="flex justify-center">
        <button onClick={onOpenVehiclePanel} className="text-xs text-gray-500 hover:text-gray-300 underline">
          Or select an existing vehicle manually
        </button>
      </div>
    </div>
  );
}

function StagePanel({ icon: Icon, iconColor, iconBg, loading = false, children }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 text-center">
      <div className={`w-14 h-14 mx-auto mb-4 rounded-2xl ${iconBg} flex items-center justify-center relative`}>
        <Icon className={`w-7 h-7 ${iconColor}`} />
        {loading && (
          <span className="absolute inset-0 rounded-2xl border-2 border-transparent border-t-sky-400 animate-spin" />
        )}
      </div>
      {children}
    </div>
  );
}

function StatusLine({ done = false, active = false, children }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {done ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      ) : active ? (
        <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
      ) : (
        <div className="w-4 h-4 rounded-full border border-gray-700 shrink-0" />
      )}
      <span className={done ? "text-gray-300" : active ? "text-white font-medium" : "text-gray-600"}>{children}</span>
    </div>
  );
}

function StepCard({ step, icon: Icon, title, desc }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-7 h-7 rounded-full bg-sky-500/15 text-sky-400 flex items-center justify-center text-xs font-bold">
          {step}
        </div>
        <Icon className="w-4 h-4 text-gray-400" />
      </div>
      <h3 className="text-white font-bold text-sm mb-1">{title}</h3>
      <p className="text-gray-500 text-xs leading-relaxed">{desc}</p>
    </div>
  );
}