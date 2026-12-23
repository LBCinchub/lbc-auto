// Pure validation for the lbcVoice backend function (no I/O, no secrets),
// shared by base44/functions/lbcVoice/entry.ts and tests/lbcVoice.test.mjs.
// Erasable TypeScript only, so Node can import it directly in tests.

export const VOICES = [
  'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable',
  'nova', 'onyx', 'sage', 'shimmer', 'verse',
];
export const DEFAULT_VOICE = 'nova';

// Signed-in (dashboard) caps.
export const MAX_TTS_CHARS = 2000;
export const MAX_AUDIO_BASE64_CHARS = 8 * 1024 * 1024; // ~6 MB of audio
// Anonymous (public assistant) caps: tighter, this spends the owner's API credit.
export const MAX_TTS_CHARS_ANON = 500;
export const MAX_AUDIO_BASE64_CHARS_ANON = 2 * 1024 * 1024; // ~1.5 MB of audio

export const AUDIO_MIMES = [
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav',
  'audio/x-wav', 'audio/m4a', 'audio/x-m4a',
];

export function cleanVoice(voice: unknown): string {
  const v = String(voice || '').trim().toLowerCase();
  return VOICES.includes(v) ? v : DEFAULT_VOICE;
}

export function cleanMime(mime: unknown): string {
  // MediaRecorder reports e.g. "audio/webm;codecs=opus" — keep the base type.
  return String(mime || '').split(';')[0].trim().toLowerCase();
}

type Check = { ok: true; text?: string; voice?: string; audio_base64?: string; mime?: string }
  | { ok: false; status: number; error: string };

export function validateTts(body: any, anonymous: boolean): Check {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return { ok: false, status: 400, error: 'text required' };
  const cap = anonymous ? MAX_TTS_CHARS_ANON : MAX_TTS_CHARS;
  if (text.length > cap) return { ok: false, status: 413, error: 'text too large' };
  return { ok: true, text, voice: cleanVoice(body?.voice) };
}

export function validateTranscribe(body: any, anonymous: boolean): Check {
  let audio = typeof body?.audio_base64 === 'string' ? body.audio_base64.trim() : '';
  // Accept a data URL too, but forward only the base64 payload upstream.
  const dataUrl = audio.match(/^data:([^;,]+);base64,(.*)$/s);
  let mime = cleanMime(body?.mime);
  if (dataUrl) {
    if (!mime) mime = cleanMime(dataUrl[1]);
    audio = dataUrl[2].trim();
  }
  if (!audio) return { ok: false, status: 400, error: 'audio_base64 required' };
  const cap = anonymous ? MAX_AUDIO_BASE64_CHARS_ANON : MAX_AUDIO_BASE64_CHARS;
  if (audio.length > cap) return { ok: false, status: 413, error: 'audio too large' };
  if (!/^[A-Za-z0-9+/=\s]+$/.test(audio)) {
    return { ok: false, status: 400, error: 'audio_base64 must be base64' };
  }
  if (!AUDIO_MIMES.includes(mime)) {
    return { ok: false, status: 400, error: 'unsupported audio type' };
  }
  return { ok: true, audio_base64: audio, mime };
}

// Best-effort per-key sliding-window limiter (in-memory per isolate; a
// backstop against anonymous abuse, not a billing-grade quota).
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return {
    allow(key: string, now: number = Date.now()): boolean {
      const cutoff = now - windowMs;
      const recent = (hits.get(key) || []).filter((t) => t > cutoff);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > 5000) { // bound memory on a long-lived isolate
        for (const [k, v] of hits) if (!v.some((t) => t > cutoff)) hits.delete(k);
      }
      return true;
    },
  };
}
