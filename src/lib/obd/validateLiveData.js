// Live-data validation for the LBC Auto AI Scanner.
//
// A cheap or clone ELM327 adapter, a weak Bluetooth link, or a vehicle that
// does not support a PID can all feed the scanner garbled bytes. The old code
// turned those bytes straight into numbers and showed them as real readings.
// Every value that reaches the screen now passes through this module first:
// implausible, non-numeric, unsupported or garbled values are rejected and
// reported instead of being displayed as if they were real.
//
// Nothing here invents data. A rejected value becomes "no data" for that
// reading, plus a plain-language reason the technician can act on.
import { LIVE_PIDS } from "./pids.js";

// Text the ELM327 sends instead of a real frame. If any of these appear in a
// response, the response is not data, however hex-looking the rest of it is.
export const ADAPTER_ERROR_MARKERS = [
  "NO DATA",
  "UNABLE TO CONNECT",
  "BUS ERROR",
  "BUS INIT",
  "CAN ERROR",
  "DATA ERROR",
  "FB ERROR",
  "SEARCHING",
  "STOPPED",
  "ERROR",
  "?",
];

export const BAD_DATA_MESSAGE =
  "Bad data from adapter \u2014 check the adapter/connection.";
export const NO_DATA_MESSAGE = "No data";

// Generous physical plausibility limits, in the unit the PID reports.
// These are deliberately wider than the gauge alert ranges in pids.js
// (a cold engine can legitimately report −20C coolant), so a real reading
// is never rejected for being merely unusual. Anything outside these limits
// cannot be a real reading from a road vehicle.
// Keyed by the same key used in LIVE_PIDS (pids.js), so every PID the
// scanner actually reads has a limit.
export const PLAUSIBLE_RANGES = {
  rpm: { min: 0, max: 12000 },
  speed: { min: 0, max: 255 },
  coolant: { min: -40, max: 150 },
  throttle: { min: 0, max: 100 },
  maf: { min: 0, max: 600 },
  stft_b1: { min: -100, max: 100 },
  ltft_b1: { min: -100, max: 100 },
  o2_b1s1: { min: 0, max: 1.275 },
  o2_b1s2: { min: 0, max: 1.275 },
  intake_temp: { min: -40, max: 120 },
  battery: { min: 0, max: 20 },
  ign_timing: { min: -64, max: 64 },
  fuel_level: { min: 0, max: 100 },
  baro: { min: 0, max: 255 },
  abs_load: { min: 0, max: 100 },
};

const PID_BY_KEY = Object.fromEntries(LIVE_PIDS.map((p) => [p.key, p]));

/** True when a raw ELM327 response is an adapter error, not a reading. */
export function isAdapterErrorResponse(raw) {
  if (typeof raw !== "string") return true;
  const upper = raw.toUpperCase();
  return ADAPTER_ERROR_MARKERS.some((marker) => upper.includes(marker));
}

/**
 * Strict check for a Mode 01 (0x41), Mode 03 (0x43) or other expected-mode
 * response frame. Rejects anything with non-hex characters, adapter error
 * text, a wrong mode byte, or too few bytes to be a real frame. The driver
 * stripped non-hex characters and searched for "41" anywhere in the text,
 * so a garbled or partial accidental frame could still produce a number.
 */
export function isValidObdFrame(raw, expectedMode = 0x41) {
  if (typeof raw !== "string") return false;
  if (isAdapterErrorResponse(raw)) return false;
  if (/[^0-9A-Fa-f\s\r\n>]/.test(raw)) return false;
  const cleaned = raw.toUpperCase().replace(/[^0-9A-F]/g, "");
  if (cleaned.length < 6 || cleaned.length % 2 !== 0) return false;
  const modeByte = parseInt(cleaned.slice(0, 2), 16);
  return modeByte === expectedMode;
}

/**
 * Validate one decoded live value.
 * Returns { ok: true, value } or { ok: false, value, reason }.
 * `supportedPids` is the vehicle's Mode 01 PID support list, when it is known:
 * an array or a Set of hex strings, in "0C" or "010C" form (getSupportedPids()
 * returns a Set of "01XX" strings). Pass null when the vehicle has not reported
 * its supported PIDs yet. A value for a PID the vehicle does not support is
 * rejected instead of being shown.
 */
export function validateLiveValue(pidKey, value, supportedPids = null) {
  const pid = PID_BY_KEY[pidKey];
  const label = pid?.label ?? pidKey;
  if (value === null || value === undefined) {
    return { ok: false, value, reason: `${label}: no data` };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, value, reason: `${label}: not a number` };
  }
  if (!pid) {
    return { ok: false, value, reason: `${label}: unknown PID` };
  }
  if (supportedPids) {
    const list = Array.isArray(supportedPids)
      ? supportedPids
      : supportedPids instanceof Set
        ? [...supportedPids]
        : [];
    if (list.length > 0) {
      const supported = list.map((p) => String(p).toUpperCase().replace(/^01/, ""));
      if (!supported.includes(String(pid.pid).toUpperCase().replace(/^01/, ""))) {
        return { ok: false, value, reason: `${label}: PID not supported by this vehicle` };
      }
    }
  }
  const range = PLAUSIBLE_RANGES[pidKey];
  if (range && (value < range.min || value > range.max)) {
    return {
      ok: false,
      value,
      reason: `${label}: ${value} ${pid.unit ?? ""} is outside the plausible range ${range.min} to ${range.max} ${pid.unit ?? ""}`,
    };
  }
  return { ok: true, value };
}

/**
 * Validate a whole poll of live values. Only valid readings end up
 * in 'valid'; everything else is listed in 'rejected' with its reason, so
 * the UI can say plainly that the adapter sent bad data.
 */
export function validateLiveData(values, supportedPids = null) {
  const valid = {};
  const rejected = [];
  const entries = Object.entries(values ?? {});
  for (const [key, value] of entries) {
    const pid = PID_BY_KEY[key];
    const check = validateLiveValue(key, value, supportedPids);
    if (check.ok) {
      valid[key] = value;
    } else {
      rejected.push({
        key,
        pid: pid?.pid ?? null,
        label: pid?.label ?? key,
        value,
        reason: check.reason,
      });
    }
  }
  return {
    valid,
    rejected,
    validCount: Object.keys(valid).length,
    rejectedCount: rejected.length,
    totalCount: entries.length,
  };
}

/**
 * Connection health / signal quality for the last poll. Never invents a
 * score when there is nothing to score: disconnected or empty polls report
 * "No data" with a score of 0.
 */
export function computeSignalQuality({ validCount = 0, rejectedCount = 0, totalCount = 0, connected = false } = {}) {
  if (!connected) {
    return { score: 0, label: "Not connected", validCount, rejectedCount, totalCount, badData: false };
  }
  if (totalCount === 0) {
    return { score: 0, label: "No data", validCount, rejectedCount, totalCount, badData: false };
  }
  const score = Math.round((validCount / totalCount) * 100);
  const label =
    score >= 95 ? "Excellent" : score >= 80 ? "Good" : score >= 60 ? "Fair" : validCount > 0 ? "Poor" : "No valid data";
  return {
    score,
    label,
    validCount,
    rejectedCount,
    totalCount,
    badData: rejectedCount > 0 && score < 80,
  };
}

const DTC_SYSTEMS = {
  P: "Powertrain",
  C: "Chassis",
  B: "Body",
  U: "Network / communication",
};

/**
 * Plain-language description for a fault code. Uses the local DTC database
 * when it knows the code. For an unknown code it says only which system the
 * code belongs to and that it is not in the local database — it never
 * invents a specific fault description.
 */
export function describeDtc(code, lookupDtc = null) {
  const normalized = String(code ?? "").trim().toUpperCase();
  if (!normalized) return "Fault code not recorded.";
  if (typeof lookupDtc === "function") {
    const info = lookupDtc(normalized);
    if (info?.name) return info.name;
  }
  const system = DTC_SYSTEMS[normalized[0]] ?? "Vehicle";
  return `${system} fault \u2014 this code is not in the local DTC database; check the service manual for this code.`;
}

/**
 * Compare a scan with the previous scan for the same vehicle. Each scan is
 * either an array of code strings, an array of objects with a code property,
 * or a DiagnosticScan record with a dtc_codes array. Returns the codes that
 * are new, cleared and still present. Never claims a comparison when there
 * is no previous scan.
 */
export function compareScans(currentScan, previousScan) {
  const codesOf = (scan) => {
    if (!scan) return [];
    const list = Array.isArray(scan) ? scan : scan.dtc_codes ?? [];
    return [...new Set(list.map((c) => String(typeof c === "string" ? c : c?.code ?? "").trim().toUpperCase()).filter(Boolean))];
  };
  const current = codesOf(currentScan);
  const previous = codesOf(previousScan);
  const previousSet = new Set(previous);
  const currentSet = new Set(current);
  return {
    hasPrevious: Boolean(previousScan),
    previousDate: previousScan && !Array.isArray(previousScan) ? previousScan.created_date ?? previousScan.scan_date ?? null : null,
    currentDate: currentScan && !Array.isArray(currentScan) ? currentScan.created_date ?? currentScan.scan_date ?? null : null,
    newCodes: current.filter((c) => !previousSet.has(c)),
    clearedCodes: previous.filter((c) => !currentSet.has(c)),
    persistentCodes: current.filter((c) => previousSet.has(c)),
    currentCount: current.length,
    previousCount: previous.length,
  };
}

/**
 * A VIN read from the vehicle (OBD Mode 09) must be 17 characters from the
 * VIN alphabet (I, O and Q are never used in a VIN) and must not be a
 * repeated character, which is what a stuck or garbled adapter returns.
 * Anything else is "no VIN", never a made-up one.
 */
export function isValidVin(vin) {
  if (typeof vin !== "string") return false;
  const cleaned = vin.trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(cleaned)) return false;
  return new Set(cleaned).size > 1;
}
// Plausible ranges for the extended PIDs added in Dec 2026 (PR #4
// follow-up). PLAUSIBLE_RANGES is a plain object, so the new entries are
// added here; validateLiveValue/validateLiveData then treat the new
// readings exactly like the existing ones.
PLAUSIBLE_RANGES.stft_b2 = { min: -100, max: 100 };
PLAUSIBLE_RANGES.ltft_b2 = { min: -100, max: 100 };
PLAUSIBLE_RANGES.o2_b2s1 = { min: 0, max: 1.275 };
PLAUSIBLE_RANGES.o2_b2s2 = { min: 0, max: 1.275 };
PLAUSIBLE_RANGES.egr_commanded = { min: 0, max: 100 };
PLAUSIBLE_RANGES.egr_error = { min: -100, max: 100 };
PLAUSIBLE_RANGES.evap_purge = { min: 0, max: 100 };
PLAUSIBLE_RANGES.oil_temp = { min: -40, max: 180 };
