// Staff chat memory: follow-up turns keep the vehicle/customer context, the estimate
// synthesis carries it into estimates.create, market pricing is routed for estimate
// follow-ups, and a phone number with no matching customer invites a name so a new
// profile can be created. Real ownerRequest -> handler, against an in-memory synthetic
// store (no network, no production data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './helpers/fakeShopStore.mjs';
import { handleOwnerRequest } from '../base44/shared/staffAssistant/ownerRequest.ts';
import { resolveFollowUpContext } from '../base44/shared/staffAssistant/handler.ts';
import { routeMarket, parseMarketRequest } from '../base44/shared/staffAssistant/marketPrice.ts';
const NOW = Date.parse('2026-12-06T12:00:00Z');
const A = { id: 'uA', email: 'a@shop.com', business_name: 'A Shop', subscription_status: 'active', labor_rate: 120, tax_rate: 13, timezone: 'America/Toronto' };
const u = (content) => ({ role: 'user', content });
const as = (content) => ({ role: 'assistant', content });
async function setup({ library = true, invoice = true, user = A, customer = false } = {}) {
  const s = createStore();
  const svc = s.client('service_1');
  if (library) {
    await svc.LineItemLibrary.create({ shop_owner_email: 'a@shop.com', item_name: 'Front Brake Pad Set', type: 'part', last_unit_price: 89, times_used: 4 });
    await svc.LineItemLibrary.create({ shop_owner_email: 'a@shop.com', item_name: 'Rear Brake Pads', type: 'part', last_unit_price: 75, times_used: 2 });
  }
  if (invoice) await s.client('uA').Invoice.create({ invoice_number: 'INV-H1', invoice_date: '2026-05-01', customer_name: 'Tarek', vehicle_info: '2015 Honda Civic', total: 120, line_items: [{ type: 'part', name: 'Front Brake Pads', quantity: 1, unit_price: 120, total: 120 }] });
  let cust = null;
  if (customer) {
    cust = await svc.Customer.create({ shop_owner_email: 'a@shop.com', full_name: 'Tarek', phone: '5551234567' });
    await svc.Vehicle.create({ shop_owner_email: 'a@shop.com', customer_id: cust.id, year: 2015, make: 'Honda', model: 'Civic' });
  }
  return { s, svc, user, cust };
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

test('resolveFollowUpContext: a follow-up keeps the document, vehicle and job from earlier messages', () => {
  const ctx = resolveFollowUpContext([u('show invoice INV-H1'), as('From Invoices: INV-H1 front brake pads $120.'), u('ok do the rotors need replacing too?')]);
  assert.equal(ctx.document, 'INV-H1');
  assert.equal(ctx.job, 'front brake pads');
  assert.equal(ctx.hasRecordContext, true);
  assert.equal(ctx.isFollowUp, true);
  const v = resolveFollowUpContext([u('2015 honda civic'), as('Noted.'), u('ok do the rotors need replacing too?')]);
  assert.equal(v.vehicle, '2015 honda civic');
  assert.equal(v.hasRecordContext, true);
  assert.equal(v.isFollowUp, true);
});
test('follow-up history read is kept when the vehicle was named earlier', async () => {
  const env = await setup();
  const planner = { calls: [{ name: 'vehicles.history', args: [{ key: 'query', value: 'it' }] }], unsupported: 'none' };
  const r = await ask(env, [u('2015 honda civic'), as('Noted the 2015 Honda Civic.'), u('ok do the rotors need replacing too?')], { planner, page: '/InvoiceDetail/x1' });
  assert.equal(r.reply, 'general advice reply');
  assert.notEqual(r.staff, undefined);
  assert.equal(r.staff.tool_results[0].status, 'no_results');
});
test('estimate synthesis carries the phone chip and vehicle from earlier messages into the preview', async () => {
  const env = await setup({ customer: true });
  const planner = { calls: [{ name: 'customers.balance', args: [] }], unsupported: 'none' };
  const r = await ask(env, [u('Tarek (…4567)'), u('2015 honda civic'), as('Noted.'), u('create an estimate for front brake pads')], { planner });
  assert.equal(r.reply, 'Review the details below. Nothing is saved until you press Confirm.');
  assert.equal(r.staff.tool_results[0].status, 'awaiting_confirmation');
  assert.equal(r.confirmation.title, 'Create Estimate For Tarek');
  assert.equal(r.confirmation.fields.find((f) => f.label === 'Customer').after, 'Tarek');
  assert.equal(r.confirmation.fields.find((f) => f.label === 'Vehicle').after, '2015 Honda Civic');
  assert.equal(r.confirmation.fields.find((f) => f.label === 'Work').after, 'front brake pads');
  assert.match(r.confirmation.fields.find((f) => f.label === '1. front brake pads').after, /\$89\.00/);
});
test('routeMarket: a short price follow-up in an estimate thread is a market-pricing question', () => {
  assert.equal(routeMarket([u('create an estimate for Tarek'), as('Sure — which vehicle and job?'), u('how much are control arms for the 2015 honda civic?')]), true);
  assert.equal(routeMarket([u('show me the 2015 honda civic'), as('Here it is.'), u('how much are control arms for the 2015 honda civic?')]), false);
});
test('parseMarketRequest: the vehicle and job come from the whole user thread', () => {
  const req = parseMarketRequest([u('create an estimate for Tarek'), u('2015 honda civic'), as('Got it.'), u('how much are front brake pads?')]);
  assert.equal(req.vehicle.used, true);
  assert.equal(req.job.complete, true);
});
test('estimate for a phone number with no matching customer invites the name to create a profile', async () => {
  const env = await setup();
  const planner = { calls: [{ name: 'customers.balance', args: [{ key: 'customer', value: '5551234567' }] }], unsupported: 'none' };
  const r = await ask(env, [u('5551234567'), as('Thanks — I have that number.'), u('create an estimate for front brake pads')], { planner });
  assert.match(r.reply, /No profile matches phone 5551234567/);
  assert.match(r.reply, /reply with the customer's name and a new profile will be created with that phone number/);
  assert.equal(r.staff.tool_results[0].status, 'needs_input');
});
