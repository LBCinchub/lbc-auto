import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateDtcResponse,
  decodeDtcCode,
  BAD_DATA_MESSAGE,
  NO_DATA_MESSAGE,
} from "../src/lib/obd/validateLiveData.js";
import { raceWithDeadline, ScanTimeoutError } from "../src/lib/obd/scanDeadline.js";

// The scan report used to decode fault codes with a loose parser: strip
// whitespace, drop an optional mode prefix, decode whatever 4-character
// chunks remained. Garbled frames, CAN headers or partial responses could
// become plausible-looking codes the vehicle never reported. These tests
// pin the strict validator that replaced it, plus the hard scan deadline
// that keeps a hung step from freezing the scan screen forever.

describe("decodeDtcCode", () => {
  it("decodes one 2-byte chunk per system prefix", () => {
    assert.equal(decodeDtcCode("0133"), "P0133");
    assert.equal(decodeDtcCode("0301"), "P0301");
    assert.equal(decodeDtcCode("4300"), "C0300");
    assert.equal(decodeDtcCode("8001"), "B0001");
    assert.equal(decodeDtcCode("C100"), "U0100");
  });

  it("rejects anything that is not exactly 4 hex characters", () => {
    assert.equal(decodeDtcCode("ZZZZ"), null);
    assert.equal(decodeDtcCode("013"), null);
    assert.equal(decodeDtcCode("01335"), null);
    assert.equal(decodeDtcCode(""), null);
    assert.equal(decodeDtcCode(null), null);
  });
});

describe("validateDtcResponse — stored codes (Mode 03)", () => {
  it("accepts a spaced frame and decodes its codes", () => {
    const check = validateDtcResponse("43 01 33 00 00 00 00", 0x43);
    assert.equal(check.valid, true);
    assert.deepEqual(check.codes, [{ raw: "0133", code: "P0133" }]);
  });

  it("accepts a compact frame with several codes", () => {
    const check = validateDtcResponse("4303010302", 0x43);
    assert.equal(check.valid, true);
    assert.deepEqual(
      check.codes.map((c) => c.code),
      ["P0301", "P0302"]
    );
  });

  it("accepts a multi-line response when every line is a valid frame", () => {
    const check = validateDtcResponse("43 01 33\r\n43 03 01", 0x43);
    assert.equal(check.valid, true);
    assert.deepEqual(
      check.codes.map((c) => c.code),
      ["P0133", "P0301"]
    );
  });

  it("treats an all-padding frame as a valid 'no codes' result", () => {
    const check = validateDtcResponse("43 00 00", 0x43);
    assert.equal(check.valid, true);
    assert.deepEqual(check.codes, []);
  });

  it("ignores SEARCHING status text in front of a real frame", () => {
    const check = validateDtcResponse("SEARCHING...\r43 01 33", 0x43);
    assert.equal(check.valid, true);
    assert.deepEqual(check.codes, [{ raw: "0133", code: "P0133" }]);
  });

  it("reports NO DATA as noData, never as codes", () => {
    const check = validateDtcResponse("NO DATA", 0x43);
    assert.equal(check.valid, false);
    assert.equal(check.noData, true);
    assert.equal(check.reason, NO_DATA_MESSAGE);
    assert.deepEqual(check.codes, []);
  });

  it("rejects adapter error text", () => {
    for (const raw of ["BUS ERROR", "CAN ERROR", "UNABLE TO CONNECT", "?", "ERROR"]) {
      const check = validateDtcResponse(raw, 0x43);
      assert.equal(check.valid, false, raw);
      assert.equal(check.reason, BAD_DATA_MESSAGE, raw);
      assert.deepEqual(check.codes, [], raw);
    }
  });

  it("rejects a frame for the wrong mode", () => {
    const check = validateDtcResponse("41 01 33", 0x43);
    assert.equal(check.valid, false);
    assert.deepEqual(check.codes, []);
  });

  it("rejects CAN-header noise instead of decoding it into codes", () => {
    // With headers on, a loose chunker would turn this into fault codes.
    const check = validateDtcResponse("7E8 06 43 01 33 00 00", 0x43);
    assert.equal(check.valid, false);
    assert.deepEqual(check.codes, []);
  });

  it("rejects partial and garbled frames whole — no partial credit", () => {
    for (const raw of ["43 01 3", "43 01 33 99", "43 01 33 0G 00", "43 01 33 ZZ", "43 01"]) {
      const check = validateDtcResponse(raw, 0x43);
      assert.equal(check.valid, false, raw);
      assert.deepEqual(check.codes, [], raw);
    }
  });

  it("rejects non-string input", () => {
    assert.equal(validateDtcResponse(null, 0x43).valid, false);
    assert.equal(validateDtcResponse(undefined, 0x43).valid, false);
  });
});

describe("validateDtcResponse — pending (Mode 07) and permanent (Mode 0A)", () => {
  it("accepts the 47 prefix", () => {
    const check = validateDtcResponse("47 02 01", 0x47, { allowMissingPrefix: true });
    assert.equal(check.valid, true);
    assert.deepEqual(check.codes, [{ raw: "0201", code: "P0201" }]);
  });

  it("accepts a prefix-less Mode 07 payload only when allowed", () => {
    const allowed = validateDtcResponse("02 01", 0x47, { allowMissingPrefix: true });
    assert.equal(allowed.valid, true);
    assert.deepEqual(allowed.codes, [{ raw: "0201", code: "P0201" }]);
    const strict = validateDtcResponse("02 01", 0x47);
    assert.equal(strict.valid, false);
    assert.deepEqual(strict.codes, []);
  });

  it("accepts the 4A prefix for permanent codes", () => {
    const check = validateDtcResponse("4A 01 33", 0x4a, { allowMissingPrefix: true });
    assert.equal(check.valid, true);
    assert.deepEqual(check.codes, [{ raw: "0133", code: "P0133" }]);
  });

  it("rejects garbled pending/permanent frames", () => {
    assert.equal(validateDtcResponse("47 02 0", 0x47, { allowMissingPrefix: true }).valid, false);
    assert.equal(validateDtcResponse("4A 01 33 99", 0x4a, { allowMissingPrefix: true }).valid, false);
    assert.equal(validateDtcResponse("NO DATA", 0x47, { allowMissingPrefix: true }).noData, true);
  });
});

describe("raceWithDeadline", () => {
  it("resolves with the task value when it settles in time", async () => {
    assert.equal(await raceWithDeadline(async () => 42, 1000), 42);
    assert.equal(await raceWithDeadline(Promise.resolve(7), 1000), 7);
  });

  it("passes a task rejection through untouched", async () => {
    const boom = new Error("boom");
    await assert.rejects(
      raceWithDeadline(async () => {
        throw boom;
      }, 1000),
      (err) => err === boom
    );
  });

  it("rejects with ScanTimeoutError when the task hangs past the deadline", async () => {
    await assert.rejects(
      raceWithDeadline(() => new Promise(() => {}), 25),
      (err) => {
        assert.ok(err instanceof ScanTimeoutError);
        assert.equal(err.name, "ScanTimeoutError");
        assert.equal(err.timeoutMs, 25);
        return true;
      }
    );
  });

  it("rejects a slow task even if it would eventually resolve", async () => {
    const slow = new Promise((resolve) => setTimeout(() => resolve("late"), 200));
    await assert.rejects(raceWithDeadline(slow, 25), ScanTimeoutError);
  });
});
