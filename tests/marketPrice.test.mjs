// Online Market Price Range mode: asks for missing details, researches online only (no shop records),
// labels the range as online guidance, never writes. Synthetic store and model; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore } from './helpers/fakeShopStore.mjs';
import { handleStaffTurn } from '../base44/shared/staffAssistant/handler.ts';
import { marketIntent, routeMarket, parseMarketRequest, parseLocation, parseScope, MARKET_ASK } from '../base44/shared/staffAssistant/marketPrice.ts';
import { sanitizeMarket } from '../base44/shared/staffAssistant/marketTurn.ts';

const NOW = Date.parse('2026-12-02T01:20:00Z');
const A = { id: 'uA', email: 'a@shop.com', business_name: 'A Shop', subscription_status: 'active', labor_rate: 145, timezone: 'America/Toronto' };
const FULL = 'Online market price range for front left axle replacement on a 2019 Honda Civic EX 2.0L in Ottawa, ON, parts and labor';
const GOOD = { found: true, currency: 'CAD', low: 380, high: 720, parts_low: 120, parts_high: 380, labor_hours_low: 1.5, labor_hours_high: 2.5, labor_rate_low: 120, labor_rate_high: 160,
  assumptions: ['Aftermarket To OEM CV Axle'], sources: [{ name: 'RepairPal', url: 'https://repairpal.com/estimator/honda/civic/cv-axle' }, { name: 'Local Shop Survey', url: 'javascript:alert(1)' }] };

async function setup() {
  const s = createStore();
  const a = s.client('uA');
  await a.Invoice.create({ customer_id: 'c1', total: 999, customer_name: 'Secret Invoice', line_items: [{ name: 'Front Axle', total: 999 }] });
  await a.Estimate.create({ customer_id: 'c1', vehicle_id: 'v1', estimate_number: 'EST-SECRET', grand_total: 888 });
  const touched = new Set();
  const raw = s.client('service_1');
  const svc = new Proxy(raw, { get: (t, k) => { touched.add(k); return t[k]; } });
  return { s, svc, touched };
}
const turn = (env, msgs, { research = GOOD, log = [], market_mode, webLlm } = {}) => {
  const llm = async (p) => { log.push(p); if (p.add_context_from_internet) return structuredClone(research); return { calls: [], unsupported: 'none' }; };
  return handleStaffTurn({ userDb: env.s.client('uA'), svc: env.svc, user: A, llm, webLlm, now: NOW,
    body: { messages: typeof msgs === 'string' ? [{ role: 'user', content: msgs }] : msgs, market_mode } });
};

test('intent: only explicit market phrasing routes; plain price, shop and write questions do not', () => {
  assert.ok(marketIntent('online market price for axle replacement 2019 civic'));
  assert.ok(!marketIntent('how much does a front axle replacement cost for a 2019 honda civic'), 'plain price questions use this shop\'s saved prices');
  assert.ok(!marketIntent('how much did we charge for the axle on invoice 1001'));
  assert.ok(!marketIntent('price lib brake labor'));
  assert.ok(!marketIntent('labor time front axle 2019 civic'));
  assert.ok(!routeMarket([{ role: 'user', content: 'create an estimate for the axle job' }], true), 'explicit estimate request leaves the mode');
  assert.ok(routeMarket([{ role: 'user', content: 'axle replacement for a 2019 civic' }], true), 'mode toggle routes any repair question');
});

test('parsing: location, currency, scope, trim and job without pricing words', () => {
  const r = parseMarketRequest([{ role: 'user', content: FULL }]);
  assert.equal(r.vehicle.label, '2019 Honda Civic 2.0L');
  assert.equal(r.trim, '2.0L');
  assert.equal(r.job.label, 'Axle');
  assert.deepEqual(r.job.sides, ['front', 'left']);
  assert.equal(r.location, 'Ottawa');
  assert.equal(r.currency, 'CAD');
  assert.equal(r.scope, 'parts_and_labor');
  assert.equal(parseLocation('in Phoenix').currency, 'USD');
  assert.equal(parseLocation('Springfield, USD').found, 'Springfield');
  assert.equal(parseScope('parts only please'), 'parts_only');
  assert.equal(parseScope('labor only'), 'labor_only');
});

test('missing details: asks vehicle, trim/engine, location, currency and scope; no research, no records', async () => {
  const env = await setup();
  const log = [];
  const out = await turn(env, 'axle replacement for a 2019 honda', { market_mode: true, log });
  assert.ok(out.reply.startsWith(`${MARKET_ASK}, I Need:`));
  for (const q of [/Which Exact Vehicle/, /Which Side Or Axle/, /Which Trim And Engine/, /Which City Or Region/, /Which Currency/, /Parts And Labor, Parts Only, Or Labor Only/]) assert.match(out.reply, q);
  assert.equal(log.length, 0);
  const follow = await turn(env, [{ role: 'user', content: 'axle replacement for a 2019 honda' }, { role: 'assistant', content: out.reply },
    { role: 'user', content: 'civic ex, front left, Ottawa CAD, parts and labor' }], { log });
  assert.ok(follow.reply.startsWith('**Online Market Price Range: Axle (Front Left) - 2019 Honda Civic EX**'), follow.reply.split('\n')[0]);
});

test('full answer: sourced range with assumptions, labelled as online guidance, no shop data, no writes', async () => {
  const env = await setup();
  const log = [];
  const out = await turn(env, FULL, { log });
  const r = out.reply;
  assert.match(r, /Online Market Guidance, Not Your Shop Quote\. Ottawa · CAD · Parts And Labor\./);
  assert.match(r, /\*\*Estimated Range\*\*\n\$380 - \$720 CAD \(Parts And Labor\)/);
  assert.match(r, /- Parts: \$120 - \$380 CAD/);
  assert.match(r, /- Labor: 1\.5-2\.5 h At \$120-\$160\/h/);
  assert.match(r, /- \[RepairPal\]\(https:\/\/repairpal\.com\/estimator\/honda\/civic\/cv-axle\)/);
  assert.match(r, /- Local Shop Survey\n/, 'unsafe url dropped, name kept');
  assert.ok(!r.includes('javascript:'));
  assert.match(r, /Does Not Use Your Invoices, Service History, Estimates Or Shop Prices\. Nothing Was Created Or Saved\./);
  // The research prompt carries no shop data at all.
  assert.equal(log.length, 1);
  assert.equal(log[0].add_context_from_internet, true);
  assert.equal(log[0].model, 'gemini_3_flash');
  assert.ok(!/999|888|EST-SECRET|Secret Invoice|145|A Shop/.test(log[0].prompt));
  assert.deepEqual([...env.touched], ['StaffAssistantAction'], 'only the audit/rate-limit log is touched');
  assert.equal(env.s.tables.Estimate.length, 1);
  assert.equal(env.s.tables.Invoice.length, 1);
  assert.ok(!(env.s.tables.StaffAssistantAction || []).some((x) => x.kind !== 'turn'), 'no pending write');
  assert.deepEqual(out.staff.tool_results.map((x) => [x.label, x.status]), [['Online Market Research', 'ok'], ['Shop Records', 'not_used']]);
  assert.equal(out.staff.read_only, true);
  assert.equal(out.staff.confirmation, undefined);
});

test('no sources, wrong currency, bad numbers or a failed search: no range is given', async () => {
  assert.equal(sanitizeMarket({ ...GOOD, sources: [] }, 'CAD'), null);
  assert.equal(sanitizeMarket({ ...GOOD, currency: 'USD' }, 'CAD'), null);
  assert.equal(sanitizeMarket({ ...GOOD, low: 900, high: 100 }, 'CAD'), null);
  const env = await setup();
  const out = await turn(env, FULL, { research: { found: false } });
  assert.match(out.reply, /Could Not Find Reliable, Sourced Online Pricing/);
  assert.ok(!/Estimated Range/.test(out.reply));
  assert.equal(out.retryable, true);
  const slow = await turn(env, FULL, { webLlm: async () => { throw new Error('timeout'); } });
  assert.equal(slow.staff.tool_results[0].status, 'unavailable');
});

test('UI: explicit mode toggle is sent with the message, links open in a new tab', () => {
  const ui = readFileSync('src/components/shared/AutoAIBubble.jsx', 'utf8');
  assert.match(ui, /<AiModeToggle on=\{marketMode\}/);
  assert.match(ui, /market_mode: userMsg\.market \? true : undefined/);
  assert.match(readFileSync('src/components/shared/AiMessageBody.jsx', 'utf8'), /target="_blank" rel="noopener noreferrer"/);
  for (const f of ['src/components/invoices/OriginalInvoiceEditor.jsx', 'src/components/estimates/OriginalEstimateEditor.jsx']) assert.ok(!/market/i.test(readFileSync(f, 'utf8')));
});