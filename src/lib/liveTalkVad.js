// Pure voice-activity decisions for LBC Auto Live Talk.
// Kept dependency-free so the silence logic is unit-testable without a mic.

export const LIVE_TALK = {
  silenceMs: 1200,      // pause that ends a turn
  maxRecordMs: 60_000,  // hard cap per turn
  noSpeechMs: 12_000,   // give up waiting for speech, then retry listening
  minSpeechMs: 300,     // ignore clicks / coughs shorter than this
  speechRms: 0.02,      // RMS level (0..1) counted as speech
};

export function rmsLevel(samples) {
  if (!samples || samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = (samples[i] - 128) / 128; // byte time-domain data centres on 128
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

// state: { startedAt, speechMs, lastSpeechAt, heardSpeech }
// Returns "continue" | "end-turn" | "no-speech" | "max-length".
export function vadDecision(state, level, now, opts = LIVE_TALK) {
  const speaking = level >= opts.speechRms;
  if (speaking) {
    state.heardSpeech = true;
    state.speechMs += opts.tickMs || 100;
    state.lastSpeechAt = now;
  }
  if (now - state.startedAt >= opts.maxRecordMs) return "max-length";
  if (!state.heardSpeech) {
    return now - state.startedAt >= opts.noSpeechMs ? "no-speech" : "continue";
  }
  if (state.speechMs >= opts.minSpeechMs && now - state.lastSpeechAt >= opts.silenceMs) {
    return "end-turn";
  }
  return "continue";
}

export function newVadState(now) {
  return { startedAt: now, speechMs: 0, lastSpeechAt: now, heardSpeech: false };
}
