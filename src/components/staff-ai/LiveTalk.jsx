import React, { useEffect, useRef, useState } from "react";
import { Mic, Square, Loader2, Volume2, Radio } from "lucide-react";
import { speakText, stopSpeaking, transcribeAudio } from "@/lib/lbcVoice";
import { LIVE_TALK, rmsLevel, vadDecision, newVadState } from "@/lib/liveTalkVad";

// Live Talk: hands-free voice conversation with LBC Auto AI.
// Loop: listen (VAD ends the turn on ~1.2s silence) -> transcribe ->
// existing chat flow -> speak reply in the chosen voice -> listen again.
// Tap the orb while speaking to interrupt and talk. Stop ends the session.
// All audio goes through the lbcVoice backend function (no key in browser).

function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* keep trying */ }
  }
  return "";
}

const LABEL = {
  idle: "Live Talk",
  listening: "Listening… just talk",
  thinking: "Thinking…",
  speaking: "Speaking… tap orb to interrupt",
  error: "Live Talk paused",
};

export default function LiveTalk({ voice, onSend, onActiveChange }) {
  const [phase, setPhase] = useState("idle"); // idle|listening|thinking|speaking|error
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const activeRef = useRef(false);
  const genRef = useRef(0);
  const streamRef = useRef(null);
  const ctxRef = useRef(null);
  const analyserRef = useRef(null);
  const recorderRef = useRef(null);
  const finishTurnRef = useRef(null); // resolves current recording early (orb tap)
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const sendRef = useRef(onSend);
  sendRef.current = onSend;

  const setActive = (on) => { activeRef.current = on; onActiveChange?.(on); };

  const teardown = () => {
    stopSpeaking();
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    try { ctxRef.current?.close(); } catch { /* already closed */ }
    ctxRef.current = null;
    analyserRef.current = null;
  };

  const stop = () => {
    genRef.current += 1;
    setActive(false);
    teardown();
    setPhase("idle");
    setError("");
  };

  useEffect(() => () => { genRef.current += 1; activeRef.current = false; teardown(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Record one turn; resolves { blob, reason } — reason: end-turn|max-length|no-speech|manual|stopped
  const recordTurn = (gen) => new Promise((resolve) => {
    const stream = streamRef.current;
    const mimeType = pickMimeType();
    let recorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      resolve({ blob: null, reason: "error" });
      return;
    }
    recorderRef.current = recorder;
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    const vad = newVadState(Date.now());
    const samples = new Uint8Array(analyserRef.current?.fftSize || 2048);
    let reason = "end-turn";
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      reason = r;
      clearInterval(timer);
      finishTurnRef.current = null;
      try { recorder.stop(); } catch { /* onstop may not fire */ setTimeout(() => resolve({ blob: null, reason }), 50); }
    };
    finishTurnRef.current = () => finish(vad.heardSpeech ? "manual" : "no-speech");
    const timer = setInterval(() => {
      if (!activeRef.current || gen !== genRef.current) { finish("stopped"); return; }
      let level = 0;
      if (analyserRef.current) {
        analyserRef.current.getByteTimeDomainData(samples);
        level = rmsLevel(samples);
      }
      const d = vadDecision(vad, level, Date.now(), { ...LIVE_TALK, tickMs: 100 });
      if (d !== "continue") finish(d);
    }, 100);
    recorder.onstop = () => {
      clearInterval(timer);
      const type = (recorder.mimeType || mimeType || "audio/webm").split(";")[0];
      resolve({ blob: chunks.length ? new Blob(chunks, { type }) : null, reason });
    };
    try { recorder.start(); } catch { clearInterval(timer); resolve({ blob: null, reason: "error" }); }
  });

  const loop = async (gen) => {
    let emptyTurns = 0;
    while (activeRef.current && gen === genRef.current) {
      setPhase("listening");
      const { blob, reason } = await recordTurn(gen);
      if (!activeRef.current || gen !== genRef.current) return;
      if (reason === "no-speech" || !blob?.size) {
        emptyTurns += 1;
        if (emptyTurns >= 3) {
          setError("I didn't hear anything. Tap Live Talk when you're ready.");
          setActive(false); teardown(); setPhase("error");
          return;
        }
        setError("Didn't catch that — still listening…");
        continue;
      }
      setError("");
      setPhase("thinking");
      let text = "";
      try { text = await transcribeAudio(blob); } catch { text = ""; }
      if (!activeRef.current || gen !== genRef.current) return;
      if (!text) { setError("Didn't catch that — still listening…"); continue; }
      emptyTurns = 0;
      setHeard(text);
      let answer = "";
      try { answer = (await sendRef.current(text)) || ""; } catch { answer = ""; }
      if (!activeRef.current || gen !== genRef.current) return;
      if (!answer) { setError("No reply that time — still listening…"); continue; }
      setReply(answer);
      setPhase("speaking");
      try { await speakText(answer, voiceRef.current); } catch { /* text is on screen */ }
      // Loop: listen again (also after an interrupt tap, which stops playback).
    }
  };

  const start = async () => {
    if (activeRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Live Talk is not supported in this browser. Try Chrome, Edge or Safari.");
      setPhase("error");
      return;
    }
    setError(""); setHeard(""); setReply("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        ctxRef.current = new Ctx();
        await ctxRef.current.resume().catch(() => {});
        const src = ctxRef.current.createMediaStreamSource(stream);
        analyserRef.current = ctxRef.current.createAnalyser();
        analyserRef.current.fftSize = 2048;
        src.connect(analyserRef.current);
      }
    } catch {
      teardown();
      setError("Microphone permission was denied. Allow mic access, then tap Live Talk again.");
      setPhase("error");
      return;
    }
    const gen = ++genRef.current;
    setActive(true);
    loop(gen);
  };

  const orbTap = () => {
    if (phase === "speaking") stopSpeaking(); // interrupt -> loop listens again
    else if (phase === "listening") finishTurnRef.current?.(); // finish turn now
  };

  if (phase === "idle" || phase === "error") {
    return (
      <div style={{ padding: "8px 12px", background: "#110a05", borderBottom: "1px solid #f9731633", flexShrink: 0 }}>
        <button
          type="button"
          onClick={start}
          aria-label="Start live voice talk with LBC Auto AI"
          style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "11px 14px", borderRadius: 999, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 15, color: "#fff", background: "linear-gradient(90deg,#f97316,#db2777)", boxShadow: "0 6px 20px rgba(249,115,22,.45)" }}
        >
          <Radio style={{ width: 18, height: 18 }} /> Live Talk — talk hands-free
        </button>
        {error && <div role="alert" style={{ marginTop: 6, fontSize: 12.5, color: "#fecaca" }}>{error}</div>}
      </div>
    );
  }

  const orbColor = phase === "listening" ? "#22c55e" : phase === "thinking" ? "#eab308" : "#f97316";
  return (
    <div style={{ padding: "12px", background: "#110a05", borderBottom: "1px solid #f9731633", flexShrink: 0, textAlign: "center", color: "#ffedd5" }}>
      <style>{`@keyframes lbc-live-ring{from{transform:scale(.7);opacity:.9}to{transform:scale(1.5);opacity:0}}@keyframes lbc-live-pulse{50%{transform:scale(1.08)}}`}</style>
      <div style={{ position: "relative", width: 92, height: 92, margin: "2px auto 8px" }}>
        {[0, 0.7, 1.4].map((d) => (
          <div key={d} aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `2px solid ${orbColor}`, animation: `lbc-live-ring 2.1s ease-out ${d}s infinite` }} />
        ))}
        <button
          type="button"
          onClick={orbTap}
          aria-label={phase === "speaking" ? "Interrupt and talk" : phase === "listening" ? "Finish speaking now" : LABEL[phase]}
          style={{ position: "absolute", inset: 14, borderRadius: "50%", border: "none", cursor: "pointer", color: "#fff", background: `radial-gradient(circle at 35% 30%, #fff8, transparent 45%), ${orbColor}`, boxShadow: `0 0 34px ${orbColor}`, animation: "lbc-live-pulse 1.6s ease-in-out infinite", display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          {phase === "listening" ? <Mic style={{ width: 28, height: 28 }} />
            : phase === "thinking" ? <Loader2 style={{ width: 28, height: 28, animation: "spin 1s linear infinite" }} />
            : <Volume2 style={{ width: 28, height: 28 }} />}
        </button>
      </div>
      <div role="status" style={{ fontWeight: 800, fontSize: 14 }}>{LABEL[phase]}</div>
      {heard && <div style={{ fontSize: 12.5, opacity: 0.85, marginTop: 4 }}>You: “{heard}”</div>}
      {reply && <div style={{ fontSize: 12.5, opacity: 0.85, marginTop: 2, maxHeight: 54, overflow: "hidden" }}>AI: {reply}</div>}
      {error && <div role="alert" style={{ fontSize: 12.5, color: "#fecaca", marginTop: 4 }}>{error}</div>}
      <button
        type="button"
        onClick={stop}
        aria-label="Stop live talk"
        style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 22px", borderRadius: 999, border: "1px solid #ef4444", background: "#7f1d1d", color: "#fecaca", fontWeight: 800, cursor: "pointer" }}
      >
        <Square style={{ width: 14, height: 14 }} /> Stop
      </button>
    </div>
  );
}
