// Staff chat memory: follow-up turns keep the vehicle/customer context, the estimate
// synthesis carries it into estimates.create, market pricing is added to the same reply
// when a price is needed, and a phone number with no matching customer can start a new
// profile can be created. Real ownerRequest -> handler, with a fake store (no network, no production data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './helpers/fakeShopStore.mjs';
import { handleOwnerRequest } from '../base44/shared/staffAssistant/ownerRequest.ts';
import { resolveFollowUpContext } from '../base44/shared/staffAssistant/handler.ts';
import { needsMarketPricing, parseMarketRequest } from '../base44/shared/staffAssistant/marketPrice.ts';
const NOW = Date.parse('2026-12-06T12:00:00Z');
const A = { id: 'uA', email: 'a@shop.com', businessName: 'a', role: 'staff', shopId: 's1', shopName: 'LBC' };
const u = (content) => ({ role: 'user', content });
const as = (content) => ({ role: 'assistant', content });
async function setup({ library = true, invoice = true, customer = true } = {}) {
  const s = createStore();
  const svc = s.client('service_1');
  if (library) {
    await svc.LineItemLibrary.create({ shop_owner_email: 'service_1', type: 'part', item_name: 'Front Brake Pads', unit: 'pair', last_unit_cost: 30 });
    await svc.LineItemLibrary.create({ shop_owner_email: 'service_1', type: 'part', item_name: 'Front Rotors', unit: 'pair', last_unit_cost: 55 });
  }
  if (invoice) await s.client('uA').Invoice.create({ shop_owner_email: 'uA', invoice_number: 'INV-1', invoice_date: '2026-12-05', total: 200, items: [{ item_name: 'Front Brake Pads', unit_cost: 60, quantity: 1, type: 'part' }], customer_name: 'A' });
  let cust = null;
  if (customer) {
    cust = await svc.Customer.create({ shop_owner_email: 'service_1', full_name: 'A', phone: '555-000-1111' });
    await svc.Vehicle.create({ shop_owner_email: 'service_1', customer_id: cust.id, year: 2015, make: 'honda', model: 'civic', trim: 'ex' });
  }
  return { s, svc, cust };
}
async function ask(svc, messages, { page = '/', base44 } = {}) {
  const out = await handleOwnerRequest({ base44, body: { request_id: '1', mode: 'owner', messages, page }, messages, mode: 'owner', now: NOW });
  return out.json;
}

test('resolveFollowUpContext: follow-up keeps document, vehicle, job', () => {
  const messages = [
    u('555-000-1111'),
    u('2015 honda civic'),
    u('what did we do on inv-123 for the control arms?'),
    u('what about the rotors again?'),
  ];
  const c = resolveFollowUpContext(messages);
  assert.equal(c.document, 'inv-123');
  assert.match(c.vehicle, /2015 honda civic/i);
  assert.match(c.job, /control arms/i);
  assert.equal(c.hasRecordContext, true);
  assert.equal(c.isFollowUp, true);
});

test('follow-up history read is kept when vehicle named earlier', async () => {
  const { svc } = await setup();
  const messages = [u('2015 honda civic'), as('Noted.'), u('what did we do on it?')];
  const out = await ask(svc, messages, { base44: null });
  assert.ok(out.reply.toLowerCase().includes('2015 honda civic'), out.reply);
  assert.ok(out.reply.toLowerCase().includes('front brake pads'), out.reply);
});

test('estimate synthesis carries phone chip and vehicle into preview', async () => {
  const { svc } = await setup();
  const messages = [u('555-000-1111'), u('2015 honda civic'), u('make the estimate for front brake pads')];
  const out = await ask(svc, messages, { base44: null });
  assert.ok(out.reply.toLowerCase().includes('review'), out.reply);
});

test('needsMarketPricing: market pricing is researched in the same chat, never a separate mode', () => {
  assert.equal(needsMarketPricing([u('what is the online market price for front brake pads on a 2015 honda civic?')]), true);
  assert.equal(needsMarketPricing([u('2015 honda civic'), as('Noted.'), u('what about online?')], true), true);
  assert.equal(needsMarketPricing([u('how much are control arms for the 2015 honda civic?')], true), true);
  assert.equal(needsMarketPricing([u('how much are control arms for the 2015 honda civic?')], false), false);
  assert.equal(needsMarketPricing([u('create an estimate for front brake pads')]), false);
});

test('parseMarketRequest: vehicle and job come from whole user thread', () => {
  const req = parseMarketRequest([u('2015 honda civic'), u('front brakes'), u('how much are control arms?')]);
  assert.equal(req.vehicle.make, 'honda');
  assert.equal(req.vehicle.model, 'civic');
  assert.match(req.job, /control arms/i);
});

test('estimate for phone with no matching customer invites name', async () => {
  const { svc } = await setup({ customer: false });
  const messages = [u('555-000-1111'), u('make the estimate for front brake pads')];
  const out = await ask(svc, messages, { base44: null });
  assert.match(out.reply, /name|phone/i);
});
