// Staff chat pricing: real ownerRequest -> handler -> price turn / planner guard, against an
// in-memory synthetic store (no network, no production data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './helpers/fakeShopStore.mjs';
import { handleOwnerRequest } from '../base44/shared/staffAssistant/ownerRequest.ts';
import { routePrice, priceItems } from '../base44/shared/staffAssistant/priceTurn.ts';
import { CAPABILITIES } from '../base44/shared/staffAssistant/registry.ts';
import { planPrompt } from '../base44/shared/staffAssistant/planner.ts';
const NOW = Date.parse('2026-12-06T12:00:00Z');
const A = { id: 'uA', email: 'a@shop.com', business_name: 'A Shop', subscription_status: 'active', labor_rate: 120, tax_rate: 13, timezone: 'America/Toronto' };
const B = { id: 'uB', email: 'b@shop.com', business_name: 'B Shop', subscription_status: 'active', labor_rate: 90, tax_rate: 13, timezone: 'America/Toronto' };
const u = (content) => ({ role: 'user', content });
const as = (content) => ({ role: 'assistant', content });
async function setup({ library = true, invoice = true, user = A } = {}) {
  const s = createStore();
  const svc = s.client('service_1');
  if (library) {
    await svc.LineItemLibrary.create({ shop_owner_email: 'a@shop.com', item_name: 'Front Brake Pad Set', type: 'part', last_unit_price: 89, times_used: 4 });
    await svc.LineItemLibrary.create({ shop_owner_email: 'a@shop.com', item_name: 'Rear Brake Pads', type: 'part', last_unit_price: 75, times_used: 2 });
  }
  if (invoice) await s.client('uA').Invoice.create({ invoice_number: 'INV-H1', invoice_date: '2026-05-01', customer_name: 'Tarek', vehicle_info: '2015 Honda Civic', total: 120, line_items: [{ type: 'part', name: 'Front Brake Pads', quantity: 1, unit_price: 120, total: 120 }] });
  // Another shop with very different prices for the same item: must never appear for shop A.
  await svc.LineItemLibrary.create({ shop_owner_email: 'b@shop.com', item_name: 'Front Brake Pad Set', type: 'part', last_unit_price: 5.55, times_used: 9 });
  await s.client('uB').Invoice.create({ invoice_number: 'INV-B1', invoice_date: '2026-06-01', total: 7.77, line_items: [{ type: 'part', name: 'Front Brake Pads', quantity: 1, unit_price: 7.77, total: 7.77 }] });
  const reads = { Invoice: 0 };
  const counted = new Proxy(svc, { get: (t, n) => { if (n in reads) reads[n]++; return t[n]; } });
  return { s, svc: counted, reads, user };
}
async function ask(env, messages, { planner = { calls: [], unsupported: 'none' }, page, user = env.user } = {}) {
  const calls = [];
  const base44 = {
    auth: { me: async () => user }, entities: env.s.client(user.id), asServiceRole: { entities: env.svc },
    integrations: { Core: { InvokeLLM: async (p) => { calls.push(p); return p.response_json_schema ? planner : 'general advice reply'; } } },
  };
  const out = await handleOwnerRequest({ base44, body: { mode: 'owner', messages, page }, messages, mode: 'owner', now: NOW });
  return { ...out.json, llmCalls: calls };
}

test('routing: current vs history vs records vs non-price', () => {
  assert.equal(routePrice([u('how much for front brake pads on a 2015 honda civic now?')]), 'current');
  assert.equal(routePrice([u('what did we charge last time for front brake pads?')]), 'history');
  for (const t of ['how much does Tarek owe?', 'show invoice INV-1', 'create an estimate for Tarek front pads', 'how much oil does a 2015 civic take?', 'labor time for front pads 2015 civic', 'what is my labor rate', 'what causes P0301?']) assert.equal(routePrice([u(t)]), null, t);
  assert.deepEqual(priceItems('how much for front brake pads and rotors on a 2015 honda civic', new Set(['2015', 'honda', 'civic'])).map((i) => i.label), ['Front Brake Pad', 'Front Rotor']);
  assert.deepEqual(priceItems('how much for front brake pads on a 2027 benz e63s now?').map((i) => i.label), ['Front Brake Pad']);
});
test('saved price differs from history: saved price is current, invoice is dated history only, no model call', async () => {
  const env = await setup();
  const r = await ask(env, [u('how much for front brake pads on a 2015 honda civic now?')]);
  assert.match(r.reply, /Current Saved Prices[\s\S]*Front Brake Pad Set \(Part\): \$89\.00 Each · Saved In Your Price Library/);
  assert.match(r.reply, /History Only \(Not A Current Price\):\n- 2026-05-01 · INV-H1: Front Brake Pads \(Part\) 1 x \$120\.00[\s\S]*Charged Then/);
  assert.ok(r.reply.indexOf('$89.00') < r.reply.indexOf('$120.00'));
  assert.match(r.reply, /Shop Labor Rate: \$120\.00\/Hr \(Settings\)\. That Is A Rate, Not Hours\./);
  assert.match(r.reply, /No Supplier Catalog Or Licensed Labor Guide Is Connected/);
  assert.equal(r.llmCalls.length, 0);
  assert.equal(r.staff.read_only, true);
});
test('invoice missing but library present: saved price, no history invented', async () => {
  const env = await setup({ invoice: false });
  const r = await ask(env, [u('price for rear brake pads 2015 honda civic')]);
  assert.match(r.reply, /Rear Brake Pads \(Part\): \$75\.00 Each/);
  assert.doesNotMatch(r.reply, /Front Brake Pad Set|History Only/);
  assert.equal(r.staff.tool_results.find((t) => t.module === 'Invoices').status, 'no_results');
});
test('nothing saved anywhere: asks for the price, invents none', async () => {
  const env = await setup({ library: false, invoice: false, user: { ...A, labor_rate: null } });
  const r = await ask(env, [u('how much for a water pump on a 2015 honda civic?')]);
  assert.doesNotMatch(r.reply, /\$\d/);
  assert.match(r.reply, /No Saved Price In Your Price Library Or Inventory/);
  assert.match(r.reply, /What Price Should I Use For Water Pump\?/);
  assert.match(r.reply, /Shop Labor Rate: Not Set/);
});
test('history question: dated past charges, labelled historical, current saved price only for comparison', async () => {
  const env = await setup();
  const r = await ask(env, [u('what did we charge Tarek last time for front brake pads?')]);
  assert.match(r.reply, /From Your Past Invoices \(Historical, Not A Current Price\):\n- 2026-05-01 · INV-H1: Front Brake Pads \(Part\) 1 x \$120\.00 · Tarek, 2015 Honda Civic/);
  assert.match(r.reply, /Current Saved Price \(For Comparison\):\n- Front Brake Pad Set/);
});
test('"how much now?" follow-up uses the earlier item; after an invoice view it asks instead of re-reading the invoice', async () => {
  const env = await setup();
  const r = await ask(env, [u('front brake pads 2015 honda civic'), as('Typical parts: pads, hardware.'), u('how much now?')]);
  assert.match(r.reply, /Item Taken From Your Earlier Message[\s\S]*\$89\.00/);
  const env2 = await setup();
  const r2 = await ask(env2, [u('show invoice INV-H1'), as('From Invoices: INV-H1, Front Brake Pads $120.'), u('how much now?')]);
  assert.match(r2.reply, /Which Part Or Service Should I Price\?/);
  assert.equal(env2.reads.Invoice, 0);
  assert.equal(r2.llmCalls.length, 0);
});

test('general follow-up after an invoice: the proposed invoice/history read is kept for the vehicle named earlier', async () => {
  // The follow-up refers to the vehicle/invoice from the earlier messages, so the
  // history read is re-run for that vehicle instead of being dropped.
  for (const [name, expected] of [['vehicles.history', { status: 'no_results', reads: 0 }], ['invoices.get', { status: 'ok', reads: 1 }]]) {
    const env = await setup();
    const planner = { calls: [{ name, args: name === 'invoices.get' ? [{ key: 'number', value: 'INV-H1' }] : [{ key: 'query', value: 'Tarek civic' }] }], unsupported: 'none' };
    const r = await ask(env, [u('show invoice INV-H1'), as('From Invoices: INV-H1 front brake pads $120.'), u('ok do the rotors need replacing too?')], { planner, page: '/InvoiceDetail/x1' });
    assert.equal(r.reply, 'general advice reply');
    assert.notEqual(r.staff, undefined);
    assert.equal(r.staff.tool_results[0].status, expected.status, name);
    assert.equal(env.reads.Invoice, expected.reads, name);
  }
  // An explicit invoice question still reads the invoice.
  const env = await setup();
  const r = await ask(env, [u('show invoice INV-H1')], { planner: { calls: [{ name: 'invoices.get', args: [{ key: 'number', value: 'INV-H1' }] }], unsupported: 'none' } });
  assert.equal(r.staff.tool_results[0].status, 'ok');
});
test('cross-shop isolation: neither shop sees the other\'s saved or historical prices', async () => {
  const env = await setup();
  const a = await ask(env, [u('how much for front brake pads 2015 honda civic?')]);
  assert.doesNotMatch(a.reply, /5\.55|7\.77|INV-B1/);
  const b = await ask(env, [u('how much for front brake pads 2015 honda civic?')], { user: B });
  assert.match(b.reply, /\$5\.55/);
  assert.match(b.reply, /INV-B1/);
  assert.doesNotMatch(b.reply, /89\.00|120\.00|INV-H1|Tarek/);
});
test('Shop Price Library tool gets word-matched results and the planner is told to carry the item forward', async () => {
  const env = await setup();
  const ctx = { svc: env.svc, scope: { tenant: 'a@shop.com', userId: 'uA' } };
  const res = await CAPABILITIES['price_library.search'].run(ctx, { query: 'front brake pads' });
  assert.deepEqual(res.items.map((i) => [i.item_name, i.last_unit_price]), [['Front Brake Pad Set', 89]]);
  const p = planPrompt([u('x')], '2026-12-06', '', 'owner');
  assert.match(p, /use that item as the query/);
  assert.match(p, /Current prices come from price_library\.search/);
});
