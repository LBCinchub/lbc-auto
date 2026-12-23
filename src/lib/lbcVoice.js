// Frontend voice helper. Never call the LBC AI API directly from the
// browser with a key — this routes through the server-side Base44
// backend function `lbcVoice`, which holds the LBC_API_KEY secret.
import { base44 } from "@/api/base44Client";

export const VOICES = [
  "alloy", "ash", "ballad", "coral", "echo", "fable",
  "nova", "onyx", "sage", "shimmer", "verse",
];
export const DEFAULT_VOICE = "nova";
export const VOICE_GROUPS = [
  { label: "Women / Feminine", voices: ["nova", "coral", "shimmer"] },
  { label: "Men / Masculine", voices: ["onyx", "echo", "ash"] },
  { label: "Neutral / Other", voices: ["alloy", "ballad", "fable", "sage", "verse"] },
];
const VOICE_KEY = "lbc_voice";
const AUTO_SPEAK_KEY = "lbc_voice_auto_speak";

export function getStoredVoice() {
  try {
    const v = localStorage.getItem(VOICE_KEY);
    return VOICES.includes(v) ? v : DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
}

export function storeVoice(voice) {
  try {
    if (VOICES.includes(voice)) localStorage.setItem(VOICE_KEY, voice);
  } catch { /* storage unavailable */ }
}

export function getStoredAutoSpeak() {
  try {
    return localStorage.getItem(AUTO_SPEAK_KEY) === "1";
  } catch {
    return false;
  }
}

export function storeAutoSpeak(on) {
  try {
    localStorage.setItem(AUTO_SPEAK_KEY, on ? "1" : "0");
  } catch { /* storage unavailable */ }
}

// Strip markdown so the voice does not read out **, #, links, tables, etc.
export function speechText(markdown) {
  return String(markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\|/g, ", ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
}

async function invokeVoice(payload) {
  const res = await base44.functions.invoke("lbcVoice", payload);
  const data = res?.data ?? res;
  if (data?.error) throw new Error(data.error);
  return data;
}

let currentAudio = null;
let currentUrl = null;
let speakGeneration = 0;

export async function fetchTtsAudio(text, voice) {
  const data = await invokeVoice({ action: "tts", text: speechText(text), voice: voice || getStoredVoice() });
  if (!data?.audio_base64) throw new Error("voice playback unavailable right now");
  return data;
}

export async function playAudioData(data) {
  stopSpeaking();
  const generation = speakGeneration;
  const bytes = Uint8Array.from(atob(data.audio_base64), (c) => c.charCodeAt(0));
  const type = data.format === "wav" ? "audio/wav" : "audio/mpeg";
  currentUrl = URL.createObjectURL(new Blob([bytes], { type }));
  currentAudio = new Audio(currentUrl);
  const audio = currentAudio;
  await new Promise((resolve) => {
    audio.onended = resolve;
    audio.onerror = resolve;
    audio.onpause = resolve;
    audio.play().catch(resolve);
  });
  if (currentAudio === audio && generation === speakGeneration) stopSpeaking();
}

export function stopSpeaking() {
  speakGeneration += 1; // cancels a speakText still fetching audio
  try { currentAudio?.pause(); } catch { /* already stopped */ }
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentAudio = null;
  currentUrl = null;
}

// Speak text aloud. Resolves when playback ends (or is stopped).
export async function speakText(text, voice) {
  const clean = speechText(text);
  if (!clean) return;
  const generation = ++speakGeneration;
  const data = await fetchTtsAudio(clean, voice);
  if (generation !== speakGeneration) return; // stopped while loading
  await playAudioData(data);
}

export async function transcribeAudio(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  const mime = (blob.type || "audio/webm").split(";")[0];
  const data = await invokeVoice({ action: "transcribe", audio_base64: btoa(binary), mime });
  return typeof data?.text === "string" ? data.text.trim() : "";
}
