// Voice picker group labels must be VISIBLE in the live UI.
// Regression: a native <select>/<optgroup> rendered as a flat list with
// no Women/Men labels in browser verification (optgroup labels are
// flattened by some browsers / DOM text extraction). The picker must
// render real heading elements for each group instead.
// Pure source checks only — no network, no secrets, no shop data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const controls = readFileSync(new URL('../src/components/staff-ai/VoiceControls.jsx', import.meta.url), 'utf8');
const voiceLib = readFileSync(new URL('../src/lib/lbcVoice.js', import.meta.url), 'utf8');

test('voice groups are Women / Feminine, Men / Masculine, Neutral', () => {
  assert.match(voiceLib, /label: "Women \/ Feminine", voices: \["nova", "coral", "shimmer"\]/);
  assert.match(voiceLib, /label: "Men \/ Masculine", voices: \["onyx", "echo", "ash"\]/);
  assert.match(voiceLib, /label: "Neutral", voices: \["alloy", "ballad", "fable", "sage", "verse"\]/);
});

test('picker renders visible group headings, not a native optgroup select', () => {
  assert.doesNotMatch(controls, /<optgroup/);
  assert.doesNotMatch(controls, /<select/);
  // Heading element per group, with the label as its text content.
  assert.match(controls, /data-voice-group=\{group\.label\}/);
  assert.match(controls, /\{group\.label\}/);
  assert.match(controls, /role="group" aria-label=\{group\.label\}/);
  assert.match(controls, /role="listbox"/);
  assert.match(controls, /aria-expanded=\{pickerOpen\}/);
});

test('closed picker button shows current voice and its group', () => {
  assert.match(controls, /currentGroup = VOICE_GROUPS\.find/);
  assert.match(controls, /capVoice\(voice\)/);
  assert.match(controls, /currentGroup\.label/);
});

test('defaults and storage are unchanged: nova + lbc_voice', () => {
  assert.match(voiceLib, /DEFAULT_VOICE = "nova"/);
  assert.match(voiceLib, /VOICE_KEY = "lbc_voice"/);
  assert.match(voiceLib, /localStorage\.getItem\(VOICE_KEY\)/);
  assert.match(voiceLib, /localStorage\.setItem\(VOICE_KEY, voice\)/);
});

test('Preview, mic, Listen and auto-speak controls are preserved', () => {
  assert.match(controls, /Preview/);
  assert.match(controls, /fetchTtsAudio\(PREVIEW_TEXT, voice\)/);
  assert.match(controls, /export function MicButton/);
  assert.match(controls, /export function useMicRecorder/);
  assert.match(controls, /export function SpeakButton/);
  assert.match(controls, /"Listen"/);
  assert.match(controls, /Auto-speak/);
  assert.match(controls, /onAutoSpeakChange\(e\.target\.checked\)/);
});
