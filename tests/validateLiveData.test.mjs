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
