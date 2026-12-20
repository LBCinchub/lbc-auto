// Staff AI answer fixes (Dec 20): vehicle history by year/make/model, no invented
// price items from history questions, vehicle-first price parsing, last-vehicle-wins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './helpers/fakeShopStore.mjs';
import { CAPABILITIES } from '../base44/shared/staffAssistant/registry.ts';
import { resolveStaffScope } from '../base44/shared/staffAssistant/scope.ts';
import { parseVehicle } from '../base44/shared/staffAssistant/laborTime.ts';
import { priceItems, findItems, routePrice } from '../base44/shared/staffAssistant/priceTurn.ts';
import { resolveFollowUpContext } from '../base44/shared/staffAssistant/handler.ts';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const A = { id: 'uA', email: 'a@shop.com', business_name: 'A Shop', subscription_status: 'active', labor_rate: 120, tax_rate: 13, timezone: 'America/Toronto' };
const u = (content) => ({ role: 'user', content });

async function setupJackson() {
  const s = createStore();
  const a = s.client('uA');
  const svc = s.client('service_1');
  const jackson = await a.Customer.create({ full_name: 'Jackson Doe', phone: '6135550101' });
  const civic = await a.Vehicle.create({ customer_id: jackson.id, year: 2007, make: 'Honda', model: 'Civic', vin: '1HGCM82633A654321', license_plate: 'JACK2007' });
  await a.Invoice.create({ customer_id: jackson.id, vehicle_id: civic.id, invoice_number: 'INV-J1', status: 'paid', invoice_date: '2026-11-15', total: 340, amount_paid: 340, line_items: [{ type: 'service', name: 'Front Control Arm Replacement', quantity: 1, unit_price: 340, total: 340 }] });
  await a.Invoice.create({ customer_id: jackson.id, vehicle_id: civic.id, invoice_number: 'INV-J2', status: 'unpaid', invoice_date: '2026-12-10', total: 90, amount_paid: 0, line_items: [{ type: 'service', name: 'Oil Change', quantity: 1, unit_price: 90, total: 90 }] });
  const ctx = { svc, scope: resolveStaffScope(A, NOW), now: new Date(NOW) };
  return { s, a, svc, jackson, civic, ctx };
}

test('vehicles.history: year/make/model finds the vehicle and its invoice lines', async () => {
  const { ctx } = await setupJackson();
  const out = await CAPABILITIES['vehicles.history'].run(ctx, { query: '2007 Honda Civic' });
  assert.equal(out.status, 'ok');
  assert.equal(out.items[0].vehicle.make, 'Honda');
  assert.equal(out.items[0].vehicle.model, 'Civic');
  assert.equal(out.items[0].vehicle.year, 2007);
  assert.ok(out.items[0].invoice_lines.some((l) => /control arm/i.test(l.name)), 'newest invoices line items are included');
});

test('vehicles.history: a VIN still finds the vehicle, an unknown year/make/model does not', async () => {
  const { ctx } = await setupJackson();
  const byVin = await CAPABILITIES['vehicles.history'].run(ctx, { query: '1HGCM82633A654321' });
  assert.equal(byVin.status, 'ok');
  assert.equal(byVin.items[0].vehicle.model, 'Civic');
  const missing = await CAPABILITIES['vehicles.history'].run(ctx, { query: '1999 Toyota Camry' });
  assert.equal(missing.status, 'no_results');
});

test('customers.get and customers.balance: most recent paid invoices are returned', async () => {
  const { ctx, jackson } = await setupJackson();
  const got = await CAPABILITIES['customers.get'].run(ctx, { customer_id: jackson.id });
  assert.equal(got.status, 'ok');
  assert.ok(got.items[0].paid_invoices.some((inv) => inv.invoice_number === 'INV-J1'));
  assert.ok(got.items[0].unpaid_invoices.some((inv) => inv.invoice_number === 'INV-J2'));
  const bal = await CAPABILITIES['customers.balance'].run(ctx, { customer_id: jackson.id });
  assert.equal(bal.status, 'ok');
  assert.ok(bal.items[0].paid_invoices.some((inv) => inv.invoice_number === 'INV-J1'));
});

test('history question does not invent a price item', () => {
  const items = findItems([{ role: 'user', content: "What do we know about Jackson's 2007 Honda Civic?" }, { role: 'user', content: 'how much now?' }]);
  assert.deepEqual(items, []);
  assert.equal(routePrice([{ role: 'user', content: "What do we know about Jackson's 2007 Honda Civic?" }, { role: 'user', content: 'how much did that cost?' }]), 'history');
});

test('priceItems: "control arms for the 2021 Ford Expedition" keeps control arms', () => {
  const items = priceItems('How much are control arms for the 2021 Ford Expedition?');
  assert.deepEqual(items.map((i) => i.label), ['Control Arm']);
  assert.equal(routePrice([{ role: 'user', content: 'How much are control arms for the 2021 Ford Expedition?' }]), 'current');
});

test('parseVehicle and follow-up context take the last vehicle named', () => {
  const v = parseVehicle('First a 2015 Honda Civic, then the 2021 Ford Expedition');
  assert.equal(v.year, '2021');
  assert.equal(v.make, 'ford');
  assert.equal(v.model, 'expedition');
  const ctx = resolveFollowUpContext([u('2015 honda civic'), u('2021 ford expedition'), u('what did we do on it?')]);
  assert.equal(ctx.vehicle, '2021 ford expedition');
});
