import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { secrets } from 'base44:runtime';
import {
  validateTts, validateTranscribe, createRateLimiter,
} from '../../shared/lbcVoiceCore.ts';

// Natural voice proxy: browser -> this function -> LBC AI API.
// The browser never sees LBC_API_KEY. No shop data is read or sent here,
// so shop isolation is untouched: voice is text/audio in, audio/text out.
//
//   POST { action: "tts", text, voice }        -> { audio_base64, format, voice }
//   POST { action: "transcribe", audio_base64, mime } -> { text }
//
// Signed-in users (dashboard AI chat) get the normal caps. Anonymous
// callers (public assistant) get tighter caps plus a per-IP rate limit,
// since every call spends the owner's LBC AI API credit.

const LBC_AI_API = 'https://lbc-ai-api.vercel.app/v1';
const anonMinute = createRateLimiter(10, 60_000);
const anonHour = createRateLimiter(60, 3_600_000);

function lbcApiKey(): string {
  // Base44 secrets first (Haj lesson: Deno.env alone missed the secret),
  // then Deno.env as a fallback.
  try {
    const fromSecrets = secrets.get('LBC_API_KEY');
    if (fromSecrets && String(fromSecrets).trim()) return String(fromSecrets).trim();
  } catch { /* fall through */ }
  try {
    const deno = (globalThis as any).Deno;
    return (deno?.env?.get?.('LBC_API_KEY') || '').trim();
  } catch {
    return '';
  }
}

function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') || '';
  return fwd.split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown';
}

async function callApi(path: string, payload: unknown, key: string) {
  const res = await fetch(`${LBC_AI_API}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });
  const data: any = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return Response.json({ error: 'method not allowed' }, { status: 405 });
    }
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    if (action !== 'tts' && action !== 'transcribe') {
      return Response.json({ error: 'action must be tts or transcribe' }, { status: 400 });
    }

    // Signed out is not an error here (public assistant), it just gets
    // the anonymous caps + rate limit below.
    let user = null;
    try {
      const base44 = createClientFromRequest(req);
      user = await base44.auth.me();
    } catch { user = null; }
    const anonymous = !user;

    if (anonymous) {
      const ip = clientIp(req);
      if (!anonMinute.allow(ip) || !anonHour.allow(ip)) {
        return Response.json(
          { error: 'voice rate limit reached, try again shortly' },
          { status: 429 },
        );
      }
    }

    const check = action === 'tts'
      ? validateTts(body, anonymous)
      : validateTranscribe(body, anonymous);
    if (!check.ok) {
      return Response.json({ error: check.error }, { status: check.status });
    }

    const key = lbcApiKey();
    if (!key) {
      console.error('lbcVoice: LBC_API_KEY secret is not set for this app');
      return Response.json({ error: 'voice is not configured yet' }, { status: 503 });
    }

    if (action === 'tts') {
      const { ok, data } = await callApi('/tts', { text: check.text, voice: check.voice }, key);
      if (!ok || typeof data?.audio_base64 !== 'string' || !data.audio_base64) {
        console.error('lbcVoice tts upstream failed');
        return Response.json({ error: 'voice playback unavailable right now' }, { status: 502 });
      }
      return Response.json({
        audio_base64: data.audio_base64,
        format: typeof data.format === 'string' ? data.format : 'mp3',
        voice: typeof data.voice === 'string' ? data.voice : check.voice,
      });
    }

    const { ok, data } = await callApi(
      '/transcribe',
      { audio_base64: check.audio_base64, mime: check.mime },
      key,
    );
    if (!ok || typeof data?.text !== 'string') {
      console.error('lbcVoice transcribe upstream failed');
      return Response.json({ error: 'voice input unavailable right now' }, { status: 502 });
    }
    return Response.json({ text: data.text.trim() });
  } catch (error: any) {
    // Never throw raw / never leak upstream detail to the browser.
    console.error('lbcVoice error:', error?.name || 'error');
    return Response.json({ error: 'voice unavailable right now' }, { status: 500 });
  }
});
