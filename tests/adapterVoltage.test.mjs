import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatAdapterVoltage } from "../src/lib/obd/validateLiveData.js";

// Regression tests for the post-connect hang: ELM327Client.connect() stores
// the raw ATRV response (a string like "12.4V") as the adapter voltage, and
// VehicleConnectionBanner used to render it with voltage.toFixed(1). That
// threw a TypeError during the first render after connect, and with no
// error boundary in the app React unmounted the whole tree — the page fell
// back to the index.html boot splash (centred logo + spinner) forever.
// formatAdapterVoltage is the safe replacement: it accepts the raw string,
// a bare numeric string, or a number, and returns null for no reading.

describe("formatAdapterVoltage", () => {
  it("formats the raw ATRV response string the client actually returns", () => {
    assert.equal(formatAdapterVoltage("12.4V"), "12.4 V");
    assert.equal(formatAdapterVoltage("14.1V"), "14.1 V");
  });

  it("formats a bare numeric string", () => {
    assert.equal(formatAdapterVoltage("12.4"), "12.4 V");
    assert.equal(formatAdapterVoltage("  13.8  "), "13.8 V");
  });

  it("formats a number (one decimal place)", () => {
    assert.equal(formatAdapterVoltage(12.44), "12.4 V");
    assert.equal(formatAdapterVoltage(12), "12.0 V");
    assert.equal(formatAdapterVoltage(0), "0.0 V");
  });

  it("returns null when there is no reading (ATRV not answered yet)", () => {
    assert.equal(formatAdapterVoltage(""), null);
    assert.equal(formatAdapterVoltage(null), null);
    assert.equal(formatAdapterVoltage(undefined), null);
  });

  it("returns null for adapter error text instead of inventing a reading", () => {
    assert.equal(formatAdapterVoltage("NO DATA"), null);
    assert.equal(formatAdapterVoltage("ERROR"), null);
    assert.equal(formatAdapterVoltage("—"), null);
    assert.equal(formatAdapterVoltage(NaN), null);
  });
});
