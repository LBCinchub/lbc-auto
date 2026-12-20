import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateLiveValue,
  validateLiveData,
  computeSignalQuality,
  isValidObdFrame,
  isAdapterErrorResponse,
  describeDtc,
  compareScans,
  isValidVin,
  BAD_DATA_MESSAGE,
} from "../src/lib/obd/validateLiveData.js";

// The scanner used to display whatever the adapter sent as if it were real.
// These tests pin the fix: implausible, garbled or unsupported values must
// be rejected with a reason, never shown as readings.

describe("validateLiveValue", () => {
  it("accepts a normal reading", () => {
    assert.deepEqual(validateLiveValue("rpm", 2400), { ok: true, value: 2400 });
    assert.deepEqual(validateLiveValue("coolant", 92), { ok: true, value: 92 });
    assert.deepEqual(validateLiveValue("throttle", 18.5), { ok: true, value: 18.5 });
  });

  it("accepts a cold engine instead of flagging it as bad data", () => {
    assert.equal(validateLiveValue("coolant", -20).ok, true);
    assert.equal(validateLiveValue("intake_temp", -10).ok, true);
  });

  it("rejects values outside any plausible physical range", () => {
    assert.equal(validateLiveValue("rpm", 25000).ok, false);
    assert.equal(validateLiveValue("coolant", 300).ok, false);
    assert.equal(validateLiveValue("throttle", 140).ok, false);
    assert.equal(validateLiveValue("speed", 400).ok, false);
    assert.equal(validateLiveValue("battery", 48).ok, false);
    assert.equal(validateLiveValue("fuel_level", -5).ok, false);
  });

  it("rejects non-numeric and missing values", () => {
    assert.equal(validateLiveValue("rpm", NaN).ok, false);
    assert.equal(validateLiveValue("rpm", Infinity).ok, false);
    assert.equal(validateLiveValue("rpm", null).ok, false);
    assert.equal(validateLiveValue("rpm", undefined).ok, false);
    assert.equal(validateLiveValue("rpm", "2400").ok, false);
  });

  it("rejects a value for a PID the vehicle does not support", () => {
    const supported = ["0C", "0D"];
    assert.equal(validateLiveValue("rpm", 2400, supported).ok, true);
    const rejected = validateLiveValue("throttle", 50, supported);
    assert.equal(rejected.ok, false);
    assert.match(rejected.reason, /not supported/);
    // The adapter reports supported PIDs as a Set of "01XX" strings.
    assert.equal(validateLiveValue("rpm", 2400, new Set(["010C", "010D"])).ok, true);
    assert.equal(validateLiveValue("throttle", 50, new Set(["010C", "010D"])).ok, false);
  });

  it("gives a plain-language reason for every rejection", () => {
    const rejected = validateLiveValue("rpm", 25000);
    assert.match(rejected.reason, /rpm/);
    assert.match(rejected.reason, /plausible range/);
  });
});

describe("validateLiveData", () => {
  it("keeps valid readings and lists rejected ones", () => {
    const result = validateLiveData({ rpm: 2400, coolant: 92, throttle: 140, speed: 60 });
    assert.deepEqual(result.valid, { rpm: 2400, coolant: 92, speed: 60 });
    assert.equal(result.rejectedCount, 1);
    assert.equal(result.rejected[0].key, "throttle");
    assert.equal(result.totalCount, 4);
  });

  it("never shows a rejected value as a reading", () => {
    const result = validateLiveData({ rpm: 99999, speed: 999 });
    assert.deepEqual(result.valid, {});
    assert.equal(result.rejectedCount, 2);
  });
});

describe("isValidObdFrame / isAdapterErrorResponse", () => {
  it("accepts a well-formed Mode 01 frame", () => {
    assert.equal(isValidObdFrame("41 0C 1A F8"), true);
    assert.equal(isValidObdFrame("41 05 5C", 0x41), true);
    assert.equal(isValidObdFrame("43 01 33 00 00 00 00", 0x43), true);
  });

  it("rejects adapter error text", () => {
    assert.equal(isAdapterErrorResponse("NO DATA"), true);
    assert.equal(isAdapterErrorResponse("UNABLE TO CONNECT"), true);
    assert.equal(isAdapterErrorResponse("41 0C 1A F8"), false);
    assert.equal(isValidObdFrame("NO DATA"), false);
    assert.equal(isValidObdFrame("41 0C 1A F8 BUS ERROR"), false);
  });

  it("rejects garbled frames the old parser accepted", () => {
    assert.equal(isValidObdFrame("ZZ 41 0C 1A F8"), false);
    assert.equal(isValidObdFrame("42 0C 1A F8"), false);
    assert.equal(isValidObdFrame("41 0C"), false);
    assert.equal(isValidObdFrame(""), false);
    assert.equal(isValidObdFrame(null), false);
  });
});

describe("computeSignalQuality", () => {
  it("scores a clean poll as Excellent", () => {
    const q = computeSignalQuality({ validCount: 15, rejectedCount: 0, totalCount: 15, connected: true });
    assert.equal(q.score, 100);
    assert.equal(q.label, "Excellent");
    assert.equal(q.badData, false);
  });

  it("flags a mostly-bad poll as bad data", () => {
    const q = computeSignalQuality({ validCount: 2, rejectedCount: 13, totalCount: 15, connected: true });
    assert.equal(q.label, "Poor");
    assert.equal(q.badData, true);
  });

  it("never invents a score with no data", () => {
    assert.equal(computeSignalQuality({ connected: false }).label, "Not connected");
    assert.equal(computeSignalQuality({ connected: true }).label, "No data");
    assert.equal(computeSignalQuality({ connected: true }).score, 0);
  });
});

describe("describeDtc", () => {
  it("uses the local database when the code is known", () => {
    const lookup = (code) => (code === "P0300" ? { name: "Random/Multiple Cylinder Misfire Detected" } : null);
    assert.equal(describeDtc("P0300", lookup), "Random/Multiple Cylinder Misfire Detected");
  });

  it("never invents a description for an unknown code", () => {
    const description = describeDtc("P9999", () => null);
    assert.match(description, /Powertrain/);
    assert.match(description, /not in the local DTC database/);
    assert.doesNotMatch(description, /misfire|catalyst|sensor/i);
  });

  it("says plainly when no code was recorded", () => {
    assert.match(describeDtc("", () => null), /not recorded/);
  });
});

describe("compareScans", () => {
  it("finds new, cleared and persistent codes", () => {
    const result = compareScans(
      { dtc_codes: [{ code: "P0300" }, { code: "P0171" }], created_date: "2026-12-19T00:00:00Z" },
      { dtc_codes: [{ code: "P0300" }, { code: "P0420" }], created_date: "2026-12-01T00:00:00Z" }
    );
    assert.deepEqual(result.newCodes, ["P0171"]);
    assert.deepEqual(result.clearedCodes, ["P0420"]);
    assert.deepEqual(result.persistentCodes, ["P0300"]);
    assert.equal(result.hasPrevious, true);
  });

  it("does not claim a comparison without a previous scan", () => {
    const result = compareScans([{ code: "P0300" }], null);
    assert.equal(result.hasPrevious, false);
    assert.deepEqual(result.newCodes, ["P0300"]);
    assert.deepEqual(result.clearedCodes, []);
  });
});

describe("isValidVin", () => {
  it("accepts a real-looking VIN", () => {
    assert.equal(isValidVin("KMHD84LF8HU123456"), true);
  });

  it("rejects VINs with I, O or Q and repeated-character junk", () => {
    assert.equal(isValidVin("KMHD84LF8HU12345I"), false);
    assert.equal(isValidVin("AAAAAAAAAAAAAAAAA"), false);
    assert.equal(isValidVin("12345"), false);
    assert.equal(isValidVin(null), false);
  });
});

describe("messages", () => {
  it("says plainly when the adapter sends bad data", () => {
    assert.match(BAD_DATA_MESSAGE, /Bad data from adapter/);
    assert.match(BAD_DATA_MESSAGE, /check the adapter\/connection/);
  });
});
// Extended scanner readings added Dec 2026 (PR #4 follow-up): battery and
// charging, temperatures, valves, oxygen sensors / fuel trims, and parts
// that likely need replacing. These tests pin the same rules as above:
// plausible ranges, garbled frames and adapter error text are rejected,
// unsupported readings are "not supported", and no health percentage is
// ever invented.
import {
  NOT_SUPPORTED,
  assessBattery,
  assessOxygenSensors,
  assessTemperatures,
  assessValves,
  buildPartRecommendations,
  formatReading,
  validateExtendedValue,
} from "../src/lib/obd/extendedLiveData.js";
import * as pidsModule from "../src/lib/obd/pids.js";

function extendedPid(key) {
  return pidsModule.LIVE_PIDS.find((pid) => pid.key === key);
}

describe("extended PIDs", () => {
  it("decodes engine oil temperature from PID 015C", () => {
    assert.equal(extendedPid("oil_temp").formula(150), 110);
    assert.equal(extendedPid("oil_temp").formula(40), 0);
  });

  it("decodes EGR error, EGR commanded and EVAP purge", () => {
    assert.equal(extendedPid("egr_commanded").formula(128), 50);
    assert.equal(extendedPid("evap_purge").formula(255), 100);
    assert.ok(Math.abs(extendedPid("egr_error").formula(127) - -0.4) < 0.05);
  });

  it("decodes Bank 2 fuel trims and O2 sensors", () => {
    assert.equal(extendedPid("stft_b2").formula(128), 0);
    assert.equal(extendedPid("o2_b2s1").formula(180), 0.9);
  });
});

describe("validateExtendedValue", () => {
  it("accepts an in-range extended reading from a valid frame", () => {
    assert.deepEqual(validateExtendedValue("oil_temp", 90, "41 5C 82", new Set()), { valid: true });
    assert.deepEqual(validateExtendedValue("evap_purge", 40, "41 2E 66", new Set()), { valid: true });
  });

  it("rejects extended readings outside their plausible range", () => {
    assert.equal(validateExtendedValue("oil_temp", 250, "41 5C FF", new Set()).valid, false);
    assert.equal(validateExtendedValue("egr_error", 150, "41 2D FF", new Set()).valid, false);
    assert.equal(validateExtendedValue("o2_b2s1", 2.0, "41 16 FF", new Set()).valid, false);
  });

  it("rejects adapter error text and garbled frames for new PIDs", () => {
    assert.equal(validateExtendedValue("oil_temp", 90, "NO DATA", new Set()).valid, false);
    assert.equal(validateExtendedValue("oil_temp", 90, "ZZ ZZ ZZ", new Set()).valid, false);
    assert.equal(validateExtendedValue("egr_error", 0, "?", new Set()).valid, false);
  });
});

describe("assessBattery", () => {
  it("flags a low resting voltage as a battery problem, without a percentage", () => {
    const result = assessBattery({ battery: 11.4 });
    assert.equal(result.status, "attention");
    assert.equal(result.part, "Battery");
    assert.match(result.summary, /11\.4/);
    assert.doesNotMatch(`${result.summary} ${result.detail}`, /%/);
  });

  it("flags low charging voltage with the engine running as an alternator problem", () => {
    const result = assessBattery({ battery: 12.9, rpm: 800 });
    assert.equal(result.status, "attention");
    assert.equal(result.part, "Alternator");
  });

  it("accepts a normal charging voltage with the engine running", () => {
    assert.equal(assessBattery({ battery: 14.2, rpm: 800 }).status, "ok");
  });

  it("reports not supported when no battery voltage was returned", () => {
    assert.equal(assessBattery({}).status, NOT_SUPPORTED);
  });

  it("only assesses cranking when a cranking reading was captured", () => {
    assert.match(assessBattery({ battery: 12.7 }).cranking, /not captured/);
    const weak = assessBattery({ battery: 12.7, crankingVoltage: 9.0 });
    assert.equal(weak.part, "Battery");
    assert.match(weak.cranking, /9/);
  });
});

describe("buildPartRecommendations", () => {
  it("names the battery, alternator, oxygen sensor, EGR valve and thermostat from real readings", () => {
    const parts = (readings) => buildPartRecommendations(readings).map((item) => item.part);
    assert.deepEqual(parts({ battery: 11.4 }), ["Battery"]);
    assert.deepEqual(parts({ battery: 12.9, rpm: 800 }), ["Alternator"]);
    assert.ok(parts({ stft_b1: 30 }).some((part) => part.startsWith("Oxygen sensor")));
    assert.deepEqual(parts({ egr_error: 45 }), ["EGR valve"]);
    assert.deepEqual(parts({ coolant: 125 }), ["Thermostat"]);
  });

  it("states the reading behind each recommendation", () => {
    const [item] = buildPartRecommendations({ battery: 11.4 });
    assert.match(item.reading, /11\.4 V/);
    assert.match(item.recommendation, /load-tested/);
  });

  it("recommends nothing when every reading is normal", () => {
    assert.deepEqual(
      buildPartRecommendations({ battery: 12.7, coolant: 90, stft_b1: 2, ltft_b1: -3, o2_b1s1: 0.7 }),
      [],
    );
  });
});

describe("temperatures, valves and oxygen sensors", () => {
  it("shows transmission temperature and variable valve timing as not supported", () => {
    const temperatures = assessTemperatures({ coolant: 90, intake_temp: 25, oil_temp: 95 });
    assert.equal(temperatures.find((item) => item.key === "transmission_temp").status, NOT_SUPPORTED);
    assert.equal(assessValves({}).find((item) => item.key === "vvt").status, NOT_SUPPORTED);
  });

  it("flags a very hot coolant temperature and a large EGR error", () => {
    assert.equal(assessTemperatures({ coolant: 125 })[0].status, "attention");
    assert.equal(assessValves({ egr_error: 40 })[1].status, "attention");
  });

  it("notes an oxygen sensor sitting near 0.45 V and a large fuel trim", () => {
    const stuck = assessOxygenSensors({ o2_b1s1: 0.45 });
    assert.equal(stuck.sensors[0].status, "attention");
    const rich = assessOxygenSensors({ o2_b1s1: 0.7, ltft_b1: 30 });
    assert.equal(rich.fuelTrimStatus, "attention");
    assert.equal(assessOxygenSensors({ o2_b1s1: 0.7, ltft_b1: 3 }).fuelTrimStatus, "ok");
  });

  it("formats missing readings as not supported", () => {
    assert.equal(formatReading(null, "V"), NOT_SUPPORTED);
    assert.equal(formatReading(14.2, "V"), "14.2 V");
  });
});
