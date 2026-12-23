// Voice (lbcVoice) validation: caps, voice allowlist, mime handling, rate limit.
// Pure logic only — no network, no secrets, no shop data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICES, DEFAULT_VOICE, cleanVoice, validateTts, validateTranscribe, createRateLimiter,
} from '../base44/shared/lbcVoiceCore.ts';

test('voice allowlist defaults to nova', () => {
  assert.equal(DEFAULT_VOICE, 'nova');
  assert.equal(cleanVoice('onyx'), 'onyx');
  assert.equal(cleanVoice(' Coral '), 'coral');
  assert.equal(cleanVoice('not-a-voice'), 'nova');
  assert.equal(cleanVoice(undefined), 'nova');
  assert.equal(VOICES.length, 11);
});

test('tts validation: required, caps differ for anonymous', () => {
  assert.equal(validateTts({}, false).ok, false);
  assert.equal(validateTts({ text: '  ' }, false).status, 400);
  const ok = validateTts({ text: 'Hello shop', voice: 'echo' }, false);
  assert.deepEqual(ok, { ok: true, text: 'Hello shop', voice: 'echo' });
  assert.equal(validateTts({ text: 'x'.repeat(2000) }, false).ok, true);
  assert.equal(validateTts({ text: 'x'.repeat(2001) }, false).status, 413);
  assert.equal(validateTts({ text: 'x'.repeat(501) }, true).status, 413);
  assert.equal(validateTts({ text: 'x'.repeat(500) }, true).ok, true);
});

test('transcribe validation: mime, base64, data URL, caps', () => {
  const audio = Buffer.from('fake-audio').toString('base64');
  assert.deepEqual(
    validateTranscribe({ audio_base64: audio, mime: 'audio/webm;codecs=opus' }, false),
    { ok: true, audio_base64: audio, mime: 'audio/webm' },
  );
  assert.equal(validateTranscribe({ audio_base64: audio, mime: 'audio/mp4' }, false).ok, true);
  assert.equal(validateTranscribe({ audio_base64: `data:audio/mp4;base64,${audio}` }, false).mime, 'audio/mp4');
  assert.equal(validateTranscribe({ audio_base64: audio, mime: 'text/html' }, false).status, 400);
  assert.equal(validateTranscribe({ audio_base64: '!!!not-base64!!!', mime: 'audio/webm' }, false).status, 400);
  assert.equal(validateTranscribe({ mime: 'audio/webm' }, false).status, 400);
  const big = 'A'.repeat(2 * 1024 * 1024 + 4);
  assert.equal(validateTranscribe({ audio_base64: big, mime: 'audio/webm' }, true).status, 413);
  assert.equal(validateTranscribe({ audio_base64: big, mime: 'audio/webm' }, false).ok, true);
});

test('rate limiter blocks after limit and recovers after window', () => {
  const limiter = createRateLimiter(3, 60_000);
  const t0 = 1_000_000;
  assert.equal(limiter.allow('1.2.3.4', t0), true);
  assert.equal(limiter.allow('1.2.3.4', t0 + 1), true);
  assert.equal(limiter.allow('1.2.3.4', t0 + 2), true);
  assert.equal(limiter.allow('1.2.3.4', t0 + 3), false);
  assert.equal(limiter.allow('5.6.7.8', t0 + 3), true); // per-key
  assert.equal(limiter.allow('1.2.3.4', t0 + 60_001), true);
});
