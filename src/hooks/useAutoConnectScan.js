import { useState, useEffect, useRef, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { isAdapterErrorResponse, isValidObdFrame, validateLiveValue } from "@/lib/obd/validateLiveData";
import { raceWithDeadline, ScanTimeoutError } from "@/lib/obd/scanDeadline";

const SCAN_TIMEOUT_MS = 120000;

/**
 * Orchestrates the professional-grade auto-connect flow:
 * 1. On BLE connect → read VIN (0902) + mileage (01A6), decode via NHTSA.
 * 2. Kick off a non-blocking background scan (DTCs 03/07/0A, supported PIDs,
 *    emissions 0101, freeze frame 0202) with live progress.
 * 3. When complete (or after 120s) → generate an AI health summary.
 *
 * All state lives here so it persists across scanner tab switches (the parent
 * Diagnostics component stays mounted while Scan/Live/Tech tabs unmount/remount).
 */
export function useAutoConnectScan({ clientRef, connState }) {
  const [autoVehicle, setAutoVehicle] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanLabel, setScanLabel] = useState("");
  const [scanResults, setScanResults] = useState(null);
  const [scanError, setScanError] = useState("");
  const [reportReady, setReportReady] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [aiSummary, setAiSummary] = useState("");
  const cancelledRef = useRef(false);
  const forceEcuRetryRef = useRef(false);
  const runRef = useRef(null);
  // Monotonic id of the latest scan run. A run that was superseded (retry,
  // reconnect) or abandoned (deadline) is "stale": its late step results and
  // finishScan calls must not touch state owned by the current run.
  const runSeqRef = useRef(0);

  const dismissReport = useCallback(() => setReportOpen(false), []);
  const reopenReport = useCallback(() => setReportOpen(true), []);

  // ── Kick everything off when BLE connects ────────────────────────────
  useEffect(() => {
    if (connState !== "connected" || !clientRef.current) return;
    cancelledRef.current = false;
    setAutoVehicle(null);
    setScanResults(null);
    setScanError("");
    setReportReady(false);
    setReportOpen(false);
    setAiSummary("");
    setScanning(true);
    setScanProgress(5);
    runAutoDetectAndScan();
    return () => { cancelledRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connState]);

  // Stop background scan when adapter disconnects
  useEffect(() => {
    if (connState !== "connected") {
      cancelledRef.current = true;
      setScanning(false);
    }
  }, [connState]);

  const decodeVinNhtsa = async (vin) => {
    try {
      const res = await fetch(
        `https://vpic.nhtsa.dot.gov/api/vehicles/decodevin/${vin.trim()}?format=json`
      );
      if (!res.ok) return null;
      const json = await res.json();
      const results = json.Results || [];
      const get = (v) => {
        const item = results.find((r) => r.Variable === v);
        return item?.Value && item.Value !== "Not Applicable" && item.Value !== "0"
          ? item.Value
          : "";
      };
      const make = get("Make");
      const model = get("Model");
      const year = get("Model Year");
      const trim = get("Trim");
      const cyl = get("Engine Number of Cylinders");
      const disp = get("Displacement (L)");
      const fuel = get("Fuel Type - Primary");
      const config = get("Engine Configuration");
      const parts = [];
      if (cyl) parts.push(`${cyl}-cyl`);
      if (disp) parts.push(`${parseFloat(disp).toFixed(1)}L`);
      if (config) parts.push(config);
      if (fuel) parts.push(fuel);
      const engine = parts.join(" ") || "";
      return { make, model, year, trim, engine, engine_type: engine };
    } catch (e) {
      return null;
    }
  };

  /**
   * Guarded scan runner. The step sequence runs against a hard deadline:
   * if any single step hangs (adapter read that never settles, stalled VIN
   * decode), the deadline rejects the run instead of leaving `scanning`
   * set forever, and the failure lands on a visible error state the UI can
   * show with a retry. `scanning` is reset in a finally block, so no exit
   * path — success, error, timeout or cancellation — can strand it.
   */
  const runAutoDetectAndScan = async () => {
    const client = clientRef.current;
    if (!client) {
      setScanning(false);
      return;
    }
    const runId = ++runSeqRef.current;
    const isStale = () => cancelledRef.current || runSeqRef.current !== runId;
    setScanError("");
    try {
      await raceWithDeadline(() => runScanSteps(client, runId, isStale), SCAN_TIMEOUT_MS);
    } catch (err) {
      if (isStale()) return;
      if (err instanceof ScanTimeoutError) {
        // Abandon the run: in-flight steps check isStale() between steps
        // and finishScan refuses stale runs, so nothing from this run can
        // overwrite the error state afterwards.
        cancelledRef.current = true;
        setScanLabel("Scan timed out");
        setScanError(
          "The scan timed out after 2 minutes — the vehicle or adapter stopped responding. Check the ignition is ON and the adapter is fully seated, then retry."
        );
      } else {
        setScanLabel("Scan failed");
        setScanError(err?.message || "The scan failed unexpectedly. Please retry.");
      }
    } finally {
      if (runSeqRef.current === runId) setScanning(false);
    }
  };

  const runScanSteps = async (client, runId, isStale) => {
    const deadline = Date.now() + SCAN_TIMEOUT_MS;
    const timedOut = () => Date.now() > deadline;

    if (!client.ecuResponsive) {
      if (forceEcuRetryRef.current) {
        forceEcuRetryRef.current = false;
        setScanLabel("Detecting vehicle protocol");
        setScanProgress(8);
        await client.ensureEcuResponsive((status) => {
          setScanLabel(status === "detecting_protocol" ? "Detecting vehicle protocol" : status === "reading_pids" ? "Reading supported PIDs" : "Contacting ECU");
        });
      }
      if (!client.ecuResponsive) {
        return finishScan(runId, { storedCodes: [], pendingCodes: [], permanentCodes: [], ecuResponsive: false, diagnosis: "Adapter connected, but vehicle ECU is not responding. Turn ignition ON / engine running, verify adapter is fully seated, then retry." }, null, null, null);
      }
    }

    // ── 1. VIN + mileage — only after the ECU confirms Mode 01 communication ──
    setScanLabel("Vehicle identified — reading VIN and mileage");
    setScanProgress(12);
    const vin = await client.readVIN().catch(() => null);
    const mileage = await client.readMileage().catch(() => null);
    let decoded = null;
    if (vin) decoded = await decodeVinNhtsa(vin);
    if (isStale()) return;

    if (vin && decoded?.year && decoded?.make && decoded?.model) {
      setAutoVehicle({
        vin,
        year: decoded?.year || "",
        make: decoded?.make || "",
        model: decoded?.model || "",
        trim: decoded?.trim || "",
        engine: decoded?.engine || "",
        engine_type: decoded?.engine || "",
        mileage_km: mileage,
        mileage,
      });
    }

    if (isStale() || timedOut()) return finishScan(runId, { storedCodes: [], pendingCodes: [], permanentCodes: [] }, vin, decoded, mileage);

    // ── 2. Background scan ──
    setScanLabel("Reading stored fault codes...");
    setScanProgress(20);
    const stored = await client.readDTCs().catch(() => []);
    if (isStale() || timedOut()) return finishScan(runId, { storedCodes: stored }, vin, decoded, mileage);

    setScanLabel("Reading pending fault codes...");
    setScanProgress(38);
    const pending = await client.readPendingDTCs().catch(() => []);
    if (isStale() || timedOut()) return finishScan(runId, { storedCodes: stored, pendingCodes: pending }, vin, decoded, mileage);

    setScanLabel("Reading permanent fault codes...");
    setScanProgress(52);
    const permanent = await client.readPermanentDTCs().catch(() => []);
    if (isStale() || timedOut()) return finishScan(runId, { storedCodes: stored, pendingCodes: pending, permanentCodes: permanent }, vin, decoded, mileage);

    setScanLabel("Reading supported vehicle data...");
    setScanProgress(68);
    const supportedPids = await client.getSupportedPids().catch(() => new Set());
    const snapshot = await readLiveSnapshot(client, supportedPids);
    if (isStale() || timedOut()) return finishScan(runId, { storedCodes: stored, pendingCodes: pending, permanentCodes: permanent, liveSnapshot: snapshot }, vin, decoded, mileage);

    setScanLabel("Checking emissions readiness...");
    setScanProgress(84);
    const emissions = await client.readEmissionsReadiness().catch(() => null);

    let freezeFrame = null;
    if (stored.length || pending.length) {
      setScanLabel("Reading freeze frame...");
      setScanProgress(92);
      freezeFrame = await client.readFreezeFrame().catch(() => null);
    }

    finishScan(runId, { storedCodes: stored, pendingCodes: pending, permanentCodes: permanent, liveSnapshot: snapshot, emissions, freezeFrame }, vin, decoded, mileage);
  };

  runRef.current = runAutoDetectAndScan;

  // Re-run the full detect + scan flow without reconnecting (adapter stays paired).
  const restartScan = useCallback(() => {
    if (!clientRef.current) return;
    cancelledRef.current = false;
    setScanResults(null);
    setScanError("");
    setReportReady(false);
    setReportOpen(false);
    setAiSummary("");
    setAutoVehicle(null);
    setScanning(true);
    setScanProgress(5);
    forceEcuRetryRef.current = true;
    runRef.current?.();
  }, [clientRef]);

  const finishScan = async (runId, results, vin, decoded, mileage) => {
    if (cancelledRef.current || runSeqRef.current !== runId) return;
    // Ensure autoVehicle is set even on early-exit paths
    if (vin && decoded?.year && decoded?.make && decoded?.model && !autoVehicle) {
      setAutoVehicle({
        vin,
        year: decoded?.year || "",
        make: decoded?.make || "",
        model: decoded?.model || "",
        trim: decoded?.trim || "",
        engine: decoded?.engine || "",
        engine_type: decoded?.engine || "",
        mileage_km: mileage,
        mileage,
      });
    }
    setScanResults(results);
    setScanProgress(100);
    setScanLabel(results?.ecuResponsive === false ? "Manual vehicle entry required" : "Scan complete");
    setScanning(false);
    setReportReady(true);
    setReportOpen(!!(vin && decoded?.year && decoded?.make && decoded?.model));
  };

  const setManualVehicle = useCallback((vehicle) => {
    setAutoVehicle({ ...vehicle, engine_type: vehicle.engine || "", mileage: vehicle.mileage_km ?? null });
    setReportOpen(true);
  }, []);

  return {
    autoVehicle, scanning, scanProgress, scanLabel, scanResults, scanError,
    ecuIssue: scanResults?.ecuResponsive === false,
    reportReady, reportOpen, dismissReport, reopenReport, aiSummary, setAiSummary, restartScan, setManualVehicle,
  };
}

/**
 * Read the 4 key snapshot PIDs (RPM, coolant, battery, throttle) for the
 * report. Every response passes the same strict validation as Live Data
 * mode — adapter error text, a garbled frame, an unsupported PID or an
 * implausible value is dropped, never printed on the report as a reading.
 */
async function readLiveSnapshot(client, supportedPids) {
  const pids = [
    { pid: "010C", key: "rpm", parse: (b) => Math.round((b[0] * 256 + b[1]) / 4) },
    { pid: "0105", key: "coolant", parse: (b) => b[0] - 40 },
    { pid: "0142", key: "battery", parse: (b) => Math.round(((b[0] * 256 + b[1]) / 1000) * 100) / 100 },
    { pid: "0111", key: "throttle", parse: (b) => Math.round((b[0] * 100 / 255) * 10) / 10 },
  ];
  const out = {};
  for (const p of pids) {
    if (supportedPids.size && !supportedPids.has(p.pid)) continue;
    try {
      const response = await client.readPID(p.pid);
      if (!response || isAdapterErrorResponse(response)) continue;
      if (!isValidObdFrame(response, 0x41)) continue;
      const bytes = client.parsePIDResponse(response, p.pid);
      if (!bytes || !bytes.length) continue;
      const value = p.parse(bytes);
      if (!validateLiveValue(p.key, value, supportedPids).ok) continue;
      out[p.key] = value;
    } catch (e) { /* skip unsupported */ }
  }
  return out;
}