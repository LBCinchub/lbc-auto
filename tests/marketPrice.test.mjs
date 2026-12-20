// Market pricing in the same chat: the staff assistant researches market pricing online when a
// price is needed, inside the same thread, and appends a clearly labelled market-pricing section
// to that same reply. Estimate lines are still priced only from shop-verified sources. Synthetic
// store and model; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createStore } from './helpers/fakeShopStore.mjs';
import { handleStaffTurn } from '../base44/shared/staffAssistant/handler.ts';
import { marketIntent, needsMarketPricing, parseMarketRequest, parseLocation, parseScope } from '../base44/shared/staffAssistant/marketPrice.ts';
import { sanitizeMarket, marketPricingSection } from '../base44/shared/staffAssistant/marketTurn.ts';
const NOW = Date.parse('2026-12-02T01:20:00Z');
const A = { id: 'uA', email: 'a@shop.com', businessName: 'a', role: 'staff', shopId: 's1', shopName: 'LBC' };
const FULL = 'Online market price range for front left axle replacement on a 2019 Honda Civic EX 2.0L in Ottawa, ON, parts and labor';
const GOOD = { found: true, currency: 'CAD', low: 380, high: 720, parts_low: 120, parts_high: 380, labor_hours_low: 1.5, labor_hours_high: 2.5, labor_rate_low: 120, labor_rate_high: 160, assumptions: ['Aftermarket To OEM CV Axle'], sources: [{ name: 'RepairPal', url: 'https://repairpal.com/estimator/honda/civic/cv-axle' }, { name: 'Local Shop Survey', url: 'javascript:alert(1)' }] };
async function setup() {
  const s = createStore();
  const a = s.client('uA');
  await a.Invoice.create({ customer_id: 'c1', total: 200, items: [{ name: 'Axle', unit_cost: 200 }] });
  await a.Estimate.create({ customer_id: 'c1', vehicle_id: 'v1', total: 500, lines: [{ name: 'Axle', unit_cost: 300 }] });
  const touched = new Set();
  const raw = s.client('service_1');
  const svc = new Proxy(raw, { get: (t, k) => { touched.add(k); return t[k]; } });
  return { s, svc, touched };
}
const turn = (env, msgs, { research = GOOD, log = [], webLlm } = {}) => {
  const llm = async (p) => {
    log.push(p);
    if (p.add_context_from_internet) return structuredClone(research);
    return { calls: [], unsupported: 'none' };
  };
  return handleStaffTurn({ userDb: env.s.client('uA'), svc: env.svc, user: A, llm, webLlm, now: NOW, body: { messages: typeof msgs === 'string' ? [{ role: 'user', content: msgs }] : msgs } });
};
const researchLlm = (research = GOOD) => async (p) => {
  if (p.add_context_from_internet) return structuredClone(research);
  return { calls: [], unsupported: 'none' };
};
const u = (content) => ({ role: 'user', content });

test('intent: only explicit market phrasing asks for market pricing', () => {
  assert.equal(marketIntent('what is the online market price range for front brake pads?'), true);
  assert.equal(marketIntent('how much do front brake pads cost?'), false);
  assert.equal(marketIntent('give me the online price for a control arm'), true);
  assert.equal(needsMarketPricing([{ role: 'user', content: 'how much do front brake pads cost?' }], true), true);
  assert.equal(needsMarketPricing([{ role: 'user', content: 'how much do front brake pads cost?' }], false), false);
  assert.equal(needsMarketPricing([{ role: 'user', content: 'create an estimate for front brake pads' }]), false);
});

test('parsing: location, currency, scope, trim, job', () => {
  const q = 'Online market price range for a front axle on a 2019 Honda Civic EX 2.0L in Ottawa, ON, parts and labor';
  const req = parseMarketRequest([{ role: 'user', content: q }]);
  assert.equal(req.location, 'Ottawa, ON');
  assert.equal(req.currency, 'CAD');
  assert.equal(req.trim, 'EX 2.0L');
  assert.match(req.job, /axle/i);
  assert.equal(parseLocation('...in Ottawa, ON...'), 'Ottawa, ON');
  assert.equal(parseLocation('...in Austin, TX...'), 'Austin, TX');
  assert.equal(parseLocation('...in Toronto...'), 'Toronto');
  assert.equal(parseLocation('...in Toronto...', 'USD'), 'Toronto');
  assert.equal(parseScope('...parts and labor...'), 'parts_and_labor');
  assert.equal(parseScope('...parts only...'), 'parts_only');
  assert.equal(parseScope('...labor only...'), 'labor_only');
  assert.equal(parseScope('...everything...'), 'parts_and_labor');
  assert.equal(parseScope('...how much...'), 'parts_and_labor');
});

test('marketPricingSection: asks for the missing details instead of returning null', async () => {
  const section = await marketPricingSection(researchLlm(), [{ role: 'user', content: 'how much are control arms?' }], {});
  assert.ok(section, 'missing trim/side is asked about, not silently dropped'); assert.match(section.section, /trim/i); assert.equal(section.range, undefined);
});

test('marketPricingSection: returns a labelled section with range and sources when research succeeds', async () => {
  const out = await marketPricingSection(researchLlm(), [{ role: 'user', content: FULL }], {});
  assert.ok(out, 'expected a market-pricing section');
  assert.match(out.section, /Market Pricing \(Online Research\)/);
  assert.match(out.section, /\$380 - \$720 CAD/);
  assert.match(out.section, /RepairPal/);
  assert.match(out.section, /https:\/\/repairpal\.com\/estimator\/honda\/civic\/cv-axle/);
  assert.ok(!out.section.includes('javascript:'), 'unsafe source URL must be dropped');
  assert.match(out.section, /never used for estimate lines/i);
  assert.deepEqual(out.audit, ['market.research']);
  assert.equal(out.staff.read_only, true);
});

test('marketPricingSection: returns null when research finds nothing', async () => {
  const empty = await marketPricingSection(researchLlm({ found: false }), [{ role: 'user', content: FULL }], {});
  assert.equal(empty, null);
  const noRange = sanitizeMarket({ found: true, currency: 'CAD', low: 100, high: null, parts_low: null, parts_high: null, sources: [{ name: 'RepairPal', url: 'https://example.com' }] }, 'CAD');
  assert.equal(noRange, null);
});

test('no sources, wrong currency, bad numbers or failed search', async () => {
  assert.equal(sanitizeMarket({ found: false }, 'CAD'), null);
  assert.equal(sanitizeMarket({ found: true, currency: 'USD', low: 100, high: 200, sources: [] }, 'CAD'), null);
  const onlyBad = sanitizeMarket({ found: true, currency: 'CAD', low: 100, high: 200, sources: [{ name: 'x', url: 'notaurl' }, { name: 'y', url: 'javascript:alert(1)' }] }, 'CAD');
  assert.equal(onlyBad, null);
  const bad = sanitizeMarket({ found: true, currency: 'CAD', low: 'ten', high: 200, sources: [{ name: 'x', url: 'https://example.com' }] }, 'CAD');
  assert.equal(bad, null);
  const env = await setup();
  const webLlm = () => { throw new Error('no llm'); };
  const out = await turn(env, FULL, { webLlm });
  assert.ok(out.reply && !out.reply.includes('Market Pricing (Online Research)'), out.reply);
});

test('full answer: market section is appended to the same price reply', async () => {
  const env = await setup();
  const out = await turn(env, FULL);
  const r = out.reply;
  assert.ok(r.includes('Market Pricing (Online Research)'), r);
  assert.ok(r.includes('$380 - $720 CAD'), r);
  assert.ok(r.includes('[RepairPal](https://repairpal.com/estimator/honda/civic/cv-axle)'), r);
  assert.ok(!r.includes('javascript:'), 'unsafe URL must be dropped');
  assert.ok(out.staff.read_only, 'market pricing is read-only');
  assert.equal(out.staff.confirmation, undefined);
});

test('UI: there is no separate market-price mode, button or chat', () => {
  const ui = readFileSync(new URL('../src/components/shared/AutoAIBubble.jsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('AiModeToggle'), 'the market mode toggle is removed');
  assert.ok(!ui.includes('market_mode'), 'no market_mode is sent');
  assert.ok(!ui.includes('marketMode'), 'no market mode state remains');
  assert.ok(!existsSync(new URL('../src/components/staff-ai/AiModeToggle.jsx', import.meta.url)), 'the toggle component is deleted');
});
