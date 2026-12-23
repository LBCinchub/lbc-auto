import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIVE_TALK, rmsLevel, vadDecision, newVadState } from "../src/lib/liveTalkVad.js";

test("rmsLevel: silence is 0, loud signal is high", () => {
  assert.equal(rmsLevel(new Uint8Array(64).fill(128)), 0);
  assert.ok(rmsLevel(new Uint8Array(64).fill(255)) > 0.9);
  assert.equal(rmsLevel(null), 0);
});

test("VAD ends turn after 1.2s silence following speech", () => {
  const s = newVadState(0);
  for (let t = 0; t <= 500; t += 100) assert.equal(vadDecision(s, 0.1, t, { ...LIVE_TALK, tickMs: 100 }), "continue");
  assert.equal(vadDecision(s, 0, 1600, { ...LIVE_TALK, tickMs: 100 }), "continue"); // 1.1s silence
  assert.equal(vadDecision(s, 0, 1700, { ...LIVE_TALK, tickMs: 100 }), "end-turn"); // 1.2s silence
});

test("VAD: no speech times out, long speech caps at 60s", () => {
  const a = newVadState(0);
  assert.equal(vadDecision(a, 0, 11_900), "continue");
  assert.equal(vadDecision(a, 0, 12_000), "no-speech");
  const b = newVadState(0);
  vadDecision(b, 0.1, 100, { ...LIVE_TALK, tickMs: 100 });
  assert.equal(vadDecision(b, 0.1, 60_000, { ...LIVE_TALK, tickMs: 100 }), "max-length");
});

test("VAD ignores a click shorter than min speech", () => {
  const s = newVadState(0);
  vadDecision(s, 0.1, 0, { ...LIVE_TALK, tickMs: 100 }); // 100ms only
  assert.equal(vadDecision(s, 0, 2000, { ...LIVE_TALK, tickMs: 100 }), "continue");
});

test("Live Talk is wired into the AI chat and reuses existing voice flow", () => {
  const bubble = readFileSync(new URL("../src/components/shared/AutoAIBubble.jsx", import.meta.url), "utf8");
  const live = readFileSync(new URL("../src/components/staff-ai/LiveTalk.jsx", import.meta.url), "utf8");
  assert.match(bubble, /<LiveTalk voice=\{voice\} onSend=/);
  assert.match(bubble, /liveTalkRef/); // auto-speak does not double-speak
  assert.match(live, /transcribeAudio/);
  assert.match(live, /speakText\(answer, voiceRef\.current\)/);
  assert.match(live, /Listening… just talk/);
  assert.match(live, /tap orb to interrupt/);
  assert.doesNotMatch(live, /LBC_API_KEY|api\.openai\.com/); // no secrets / direct API in browser
});
