// Regression: LBC Auto AI customer lookup by phone (reported: Tarek, 613-314-1994).
// Read-only synthetic data; nothing is created or modified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCustomers, parseCustomerQuery, canonPhone, phoneHit, withTypedPhone, customerAsked } from '../base44/shared/staffAssistant/customerMatch.ts';

const scope = { userId: 'uA', tenant: 'a@shop.com' };
const C = [
  { id: 't1', created_by_id: 'uA', shop_owner_email: 'a@shop.com', full_name: 'Tarek', phone: '6133141994' },
  { id: 't2', created_by_id: 'uA', shop_owner_email: 'a@shop.com', full_name: 'Tarek Samara', phone: '(613) 314-1994' },
  { id: 't3', created_by_id: 'uA', shop_owner_email: 'a@shop.com', full_name: 'Lbc', phone: '+1 613 314 19 94' },
  { id: 't4', created_by_id: 'uA', shop_owner_email: 'a@shop.com', full_name: 'Abou Tarek', phone: '6135136858' },
  { id: 'tX', created_by_id: 'uB', shop_owner_email: 'b@shop.com', full_name: 'Tarek', phone: '6133141994' },
];
// Fake store honours the phone/name regex the lookup sends, like the real database.
const match = (row, q) => Object.entries(q).every(([k, v]) => {
  if (k === '$or') return v.some((o) => match(row, o));
  if (v && typeof v === 'object' && '$regex' in v) return new RegExp(v.$regex, v.$options || '').test(String(row[k] ?? ''));
  return row[k] === v;
});
const ctx = { scope, svc: { Customer: { filter: async (q) => C.filter((r) => match(r, q)) } } };
const ids = async (q) => (await findCustomers(ctx, q)).rows.map((c) => c.id).sort();

test('canonical NANP phone', () => {
  for (const f of ['613-314-1994', '(613) 314-1994', '613 314 1994', '613.314.1994', '+1 613 314 1994', '1-613-314-1994', '16133141994'])
    assert.equal(canonPhone(f), '6133141994', f);
  assert.equal(phoneHit({ phone: '314-1994' }, '613-314-1994'), true);
  assert.equal(phoneHit({ phone: '6135136858' }, '613-314-1994'), false);
});

test('613-314-1994 in every common format finds all 3 shop records sharing it, never another shop', async () => {
  for (const f of ['613-314-1994', '(613) 314-1994', '613 314 1994', '+1 613 314 1994', '1-613-314-1994', '6133141994'])
    assert.deepEqual(await ids(f), ['t1', 't2', 't3'], f);
});

test('name + phone narrows to the exact customer; filler words ignored', async () => {
  assert.deepEqual(parseCustomerQuery('Tarek at phone 613-314-1994').tokens, ['tarek']);
  assert.deepEqual(await ids('Tarek at phone 613-314-1994'), ['t1']);
  assert.deepEqual(await ids('Tarek Samara 613 314 1994'), ['t2']);
  assert.deepEqual(await ids('Bob 613-314-1994'), ['t1', 't2', 't3']);
});

test('a phone staff typed is kept when only the name reaches the lookup', async () => {
  const c = { latestUser: 'Create an estimate for Tarek at phone 613-314-1994' };
  assert.equal(withTypedPhone(c, 'Tarek'), 'Tarek 613-314-1994');
  assert.equal(withTypedPhone(c, customerAsked(c, 'Tarek')), 'Tarek 613-314-1994');
  assert.deepEqual(await ids(withTypedPhone(c, 'Tarek')), ['t1']);
  assert.equal(withTypedPhone({ latestUser: 'change Tarek phone to 613-314-1994' }, 'Tarek'), 'Tarek');
  assert.equal(withTypedPhone({ latestUser: 'estimate for Tarek' }, 'Tarek'), 'Tarek');
});

test('unknown number returns no match (no fabricated record)', async () => {
  assert.deepEqual(await ids('613-999-0000'), []);
});