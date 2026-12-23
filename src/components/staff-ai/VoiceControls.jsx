import React, { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2, VolumeX, Loader2, Play, ChevronDown, Check } from "lucide-react";
import { VOICE_GROUPS, speakText, stopSpeaking, transcribeAudio, fetchTtsAudio, playAudioData } from "@/lib/lbcVoice";

// Voice UI for the LBC Auto AI chat: mic dictation in the composer,
// a speaker button on AI replies, and a voice picker + auto-speak toggle.
// All audio goes through the lbcVoice backend function (no key in browser).

const MAX_RECORD_MS = 60_000;

function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  // Chrome/Firefox: webm/opus. Safari: mp4.
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch { /* keep trying */ }
  }
  return "";
}

// Tap mic to record, tap again to stop -> transcribe -> onTranscript(text).
export function useMicRecorder({ onTranscript, onError }) {
  const [state, setState] = useState("idle"); // idle | recording | transcribing
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const callbacksRef = useRef({ onTranscript, onError });
  callbacksRef.current = { onTranscript, onError };

  const cleanup = () => {
    clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  };

  useEffect(() => () => {
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    cleanup();
  }, []);

  const stop = () => {
    try { recorderRef.current?.stop(); } catch { cleanup(); setState("idle"); }
  };

  const start = async () => {
    if (state !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      callbacksRef.current.onError?.("Voice input is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data?.size) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        const type = (recorder.mimeType || mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type });
        cleanup();
        if (!blob.size) { setState("idle"); return; }
        setState("transcribing");
        try {
          const text = await transcribeAudio(blob);
          if (text) callbacksRef.current.onTranscript?.(text);
          else callbacksRef.current.onError?.("Did not catch that — try again closer to the mic.");
        } catch (e) {
          callbacksRef.current.onError?.(e?.message || "Voice input unavailable right now.");
        } finally {
          setState("idle");
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setState("recording");
      timerRef.current = setTimeout(stop, MAX_RECORD_MS);
    } catch {
      cleanup();
      setState("idle");
      callbacksRef.current.onError?.("Microphone permission was denied. Allow mic access to talk to LBC Auto AI.");
    }
  };

  return { state, toggle: () => (state === "recording" ? stop() : start()) };
}

export function MicButton({ state, onToggle, disabled }) {
  const recording = state === "recording";
  const busy = state === "transcribing";
  return (
    <button
      type="button"
      className="lbc-ai-icon-btn"
      onClick={onToggle}
      disabled={disabled || busy}
      aria-label={recording ? "Stop recording and send" : "Talk to LBC Auto AI"}
      title={recording ? "Stop and send" : busy ? "Transcribing…" : "Talk"}
      aria-pressed={recording}
      style={recording ? { background: "#7f1d1d", borderColor: "#ef4444", color: "#fecaca" } : undefined}
    >
      {busy
        ? <Loader2 style={{ width: 18, height: 18, animation: "spin 1s linear infinite" }} />
        : recording
          ? <Square style={{ width: 16, height: 16 }} />
          : <Mic style={{ width: 18, height: 18 }} />}
    </button>
  );
}

// Speaker button on an AI reply: tap to hear it, tap again to stop.
export function SpeakButton({ text, voice }) {
  const [state, setState] = useState("idle"); // idle | loading | playing
  useEffect(() => () => { if (state !== "idle") stopSpeaking(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!text) return null;
  const toggle = async () => {
    if (state !== "idle") { stopSpeaking(); setState("idle"); return; }
    setState("loading");
    try {
      const done = speakText(text, voice);
      setState("playing");
      await done;
    } catch { /* voice unavailable: stay quiet, text is on screen */ }
    setState("idle");
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={state === "idle" ? "Listen to this reply" : "Stop voice"}
      title={state === "idle" ? "Listen" : "Stop"}
      style={{ marginTop: 6, marginLeft: 6, display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, padding: "3px 8px", borderRadius: 20, cursor: "pointer", background: "transparent", border: "1px solid #f9731644", color: "#fdba74" }}
    >
      {state === "loading"
        ? <Loader2 style={{ width: 10, height: 10, animation: "spin 1s linear infinite" }} />
        : state === "playing"
          ? <VolumeX style={{ width: 10, height: 10 }} />
          : <Volume2 style={{ width: 10, height: 10 }} />}
      {state === "playing" ? "Stop" : "Listen"}
    </button>
  );
}

// Slim bar under the chat header: pick a voice (Women / Men / Neutral),
// preview it, and toggle auto-speak replies.
//
// The picker is a custom grouped list, NOT a native select/optgroup element:
// native optgroup labels are flattened away by some browsers (notably
// mobile Safari's wheel picker) and by accessibility/DOM text extraction,
// so users saw a flat list with no Women/Men labels. Rendering real
// heading elements keeps "Women / Feminine", "Men / Masculine" and
// "Neutral" visible in the live UI on every platform. The closed button
// also shows the current voice's group, e.g. "Nova · Women / Feminine".
const PREVIEW_TEXT = "Hi, I'm your LBC Auto assistant. How can I help your shop today?";

const capVoice = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : v);

export function VoiceBar({ voice, onVoiceChange, autoSpeak, onAutoSpeakChange }) {
  const [previewState, setPreviewState] = useState("idle"); // idle | loading | playing
  const [pickerOpen, setPickerOpen] = useState(false);
  // Cache preview audio per voice for this session so replays are free.
  const previewCacheRef = useRef(new Map());
  const currentGroup = VOICE_GROUPS.find((g) => g.voices.includes(voice));

  const preview = async () => {
    if (previewState !== "idle") { stopSpeaking(); setPreviewState("idle"); return; }
    setPreviewState("loading");
    try {
      let data = previewCacheRef.current.get(voice);
      if (!data) {
        data = await fetchTtsAudio(PREVIEW_TEXT, voice);
        previewCacheRef.current.set(voice, data);
      }
      setPreviewState("playing");
      await playAudioData(data);
    } catch { /* voice unavailable: stay quiet */ }
    setPreviewState("idle");
  };

  const chooseVoice = (v) => {
    onVoiceChange(v);
    setPickerOpen(false);
  };

  return (
    <div
      style={{ padding: "6px 12px", background: "#110a05", borderBottom: "1px solid #f9731633", flexShrink: 0, fontSize: 12.5, color: "#fed7aa" }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && pickerOpen) { e.preventDefault(); e.stopPropagation(); setPickerOpen(false); }
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Volume2 style={{ width: 14, height: 14, flexShrink: 0 }} aria-hidden="true" />
        <span id="lbc-voice-picker-label" style={{ whiteSpace: "nowrap" }}>Voice</span>
        <button
          type="button"
          id="lbc-voice-picker"
          aria-labelledby="lbc-voice-picker-label lbc-voice-picker"
          aria-haspopup="listbox"
          aria-expanded={pickerOpen}
          aria-controls="lbc-voice-picker-list"
          onClick={() => setPickerOpen((o) => !o)}
          style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#1a0f06", color: "#ffedd5", border: "1px solid #f9731655", borderRadius: 8, padding: "3px 8px", fontSize: 12.5, cursor: "pointer", whiteSpace: "nowrap" }}
        >
          <span>{capVoice(voice)}{currentGroup ? ` · ${currentGroup.label}` : ""}</span>
          <ChevronDown style={{ width: 13, height: 13, transform: pickerOpen ? "rotate(180deg)" : undefined }} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={preview}
          aria-label={previewState === "idle" ? `Preview the ${voice} voice` : "Stop voice preview"}
          title="Preview voice"
          style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer", background: "transparent", border: "1px solid #f9731655", color: "#fed7aa" }}
        >
          {previewState === "loading"
            ? <Loader2 style={{ width: 12, height: 12, animation: "spin 1s linear infinite" }} />
            : previewState === "playing"
              ? <VolumeX style={{ width: 12, height: 12 }} />
              : <Play style={{ width: 12, height: 12 }} />}
          {previewState === "playing" ? "Stop" : "Preview"}
        </button>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: "auto", cursor: "pointer", whiteSpace: "nowrap" }}>
          <input
            type="checkbox"
            checked={autoSpeak}
            onChange={(e) => onAutoSpeakChange(e.target.checked)}
            aria-label="Read AI replies aloud automatically"
            style={{ accentColor: "#f97316" }}
          />
          Auto-speak
        </label>
      </div>
      {pickerOpen && (
        <div
          id="lbc-voice-picker-list"
          role="listbox"
          aria-label="AI voice"
          style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto" }}
        >
          {VOICE_GROUPS.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <div
                data-voice-group={group.label}
                style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: "#fdba74", marginBottom: 4 }}
              >
                {group.label}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {group.voices.map((v) => {
                  const selected = v === voice;
                  return (
                    <button
                      key={v}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      aria-label={`${capVoice(v)} (${group.label})`}
                      onClick={() => chooseVoice(v)}
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 4,
                        fontSize: 12.5, padding: "4px 10px", borderRadius: 999, cursor: "pointer",
                        background: selected ? "#f97316" : "#1a0f06",
                        color: selected ? "#1a0f06" : "#ffedd5",
                        border: "1px solid #f9731655",
                        fontWeight: selected ? 700 : 400,
                      }}
                    >
                      {selected && <Check style={{ width: 12, height: 12 }} aria-hidden="true" />}
                      {capVoice(v)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
