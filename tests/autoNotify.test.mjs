// Automatic invoice / repair-order customer messages: synthetic two-shop fixtures, mocked SMS and
// email only. No live records, no network, no real Twilio or email.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runAutoNotify, resolveOwningShop } from "../base44/shared/autoNotify.ts";

const A = "shop-a@example.test", B = "shop-b@example.test";
const shopA = { id: "uA", email: A, business_name: "Maple Auto" };
const shopB = { id: "uB", email: B, business_name: "Birch Garage", notif_email_invoice_ready: true };
const custA = { id: "cA", created_by_id: "uA", full_name: "Jane", phone: "613-555-0199", email: "jane@example.test" };
const custB = { id: "cB", created_by_id: "uB", full_name: "Bob", phone: "613-555-0111", email: "bob@example.test" };
const invA = { id: "iA", created_by_id: "uA", invoice_number: "INV-A1", customer_id: "cA", vehicle_info: "2019 Honda Civic", total: 412.5, status: "unpaid" };
const invB = { id: "iB", created_by_id: "uB", invoice_number: "INV-B1", customer_id: "cB", vehicle_info: "2020 Ford F-150", total: 99, status: "unpaid" };
const roA = { id: "rA", created_by_id: "uA", order_number: "RO-A1", customer_id: "cA", vehicle_info: "2019 Honda Civic", status: "completed" };

function env(seed = {}) {
  const t = { User: [shopB, shopA], Customer: [custA, custB], Invoice: [invA, invB], RepairOrder: [roA], ...seed }; // inverse owner order
  const api = (k) => ({
    async get(id) { const r = (t[k] || []).find((x) => x.id === id); if (!r) throw Object.assign(new Error("nf"), { status: 404 }); return structuredClone(r); },
    async filter(q) { return (t[k] || []).filter((r) => Object.entries(q).every(([f, v]) => r[f] === v)).map((r) => structuredClone(r)); },
    async list() { throw new Error("must never list users"); },
  });
  const sms = [], emails = [];
  const deps = { db: new Proxy({}, { get: (_, k) => api(k) }), sendSms: async (phone, message) => { sms.push({ phone, message }); }, sendEmail: async (e) => { emails.push(e); } };
  return { deps, sms, emails, t };
}
const create = (data) => ({ event: { type: "create", entity_id: data.id }, data });
const update = (data, old_data) => ({ event: { type: "update", entity_id: data.id }, data, old_data });

test("invoice created: each shop's own name, its own customer, despite inverse user order", async () => {
  const e = env();
  assert.deepEqual((await runAutoNotify("invoice", create(invA), e.deps)).sent, ["sms"]);
  assert.deepEqual(e.sms, [{ phone: "613-555-0199", message: "Maple Auto: Your 2019 Honda Civic is ready for pickup! Invoice INV-A1 total: $412.50." }]);
  const rB = await runAutoNotify("invoice", create(invB), e.deps);
  assert.deepEqual(rB.sent, ["sms", "email"]);
  assert.match(e.sms[1].message, /^Birch Garage: /);
  assert.equal(e.emails[0].to, "bob@example.test");
  assert.equal(e.emails[0].subject, "Birch Garage - Invoice Update");
  assert.ok(!JSON.stringify([e.sms, e.emails]).includes("LBC Auto") && !e.sms.some((m) => m.message.includes("Maple") && m.phone === custB.phone));
});

test("invoice paid: one payment message; partial payments and ordinary saves send nothing", async () => {
  const paid = { ...invA, status: "paid" };
  const e = env({ Invoice: [paid, invB] });
  await runAutoNotify("invoice", update(paid, invA), e.deps);
  assert.deepEqual(e.sms.map((m) => m.message), ["Maple Auto: Payment received for invoice INV-A1 ($412.50). Thank you for your business!"]);
  assert.equal((await runAutoNotify("invoice", update({ ...invA, status: "partial" }, invA), e.deps)).skipped, "no_notification");
  assert.equal((await runAutoNotify("invoice", update(paid, paid), e.deps)).skipped, "no_notification");
  assert.equal(e.sms.length, 1);
});

test("stale or forged event data never sends; saved record is the authority", async () => {
  const e = env();
  // Event says paid, saved invoice is still unpaid.
  assert.equal((await runAutoNotify("invoice", update({ ...invA, status: "paid" }, invA), e.deps)).skipped, "stale_event");
  // Event-supplied tenant/customer/name are ignored: the saved invoice A goes to A's customer with A's name.
  await runAutoNotify("invoice", create({ ...invA, shop_owner_email: B, customer_id: "cB", vehicle_info: "Forged" }), e.deps);
  assert.equal(e.sms[0].phone, custA.phone);
  assert.match(e.sms[0].message, /^Maple Auto: Your 2019 Honda Civic/);
  assert.equal((await runAutoNotify("invoice", { event: { type: "create", entity_id: "iA" }, data: { ...invA, id: "iB" } }, e.deps)).skipped, "event_conflict");
  assert.equal((await runAutoNotify("invoice", create({ ...invA, id: "nope" }), e.deps)).skipped, "record_missing");
});

test("completed repair order: exactly one branded SMS; no status change sends nothing", async () => {
  const e = env();
  const r = await runAutoNotify("repair_order", update(roA, { ...roA, status: "in_progress" }), e.deps);
  assert.deepEqual(r.sent, ["sms"]);
  assert.deepEqual(e.sms, [{ phone: custA.phone, message: "Maple Auto: Great news! RO-A1 for your 2019 Honda Civic is completed and ready for pickup!" }]);
  assert.equal((await runAutoNotify("repair_order", update(roA, roA), e.deps)).skipped, "no_notification");
  assert.equal((await runAutoNotify("repair_order", create(roA), e.deps)).skipped, "no_notification");
  assert.equal((await runAutoNotify("repair_order", update({ ...roA, status: "delivered" }, roA), e.deps)).skipped, "stale_event");
  assert.equal(e.sms.length, 1);
});

test("owner preferences: per shop and per channel", async () => {
  const off = env({ User: [shopB, { ...shopA, notif_sms_invoice_ready: false, notif_sms_repair_status: false }] });
  assert.equal((await runAutoNotify("invoice", create(invA), off.deps)).skipped, "disabled");
  assert.equal((await runAutoNotify("repair_order", update(roA, { ...roA, status: "waiting" }), off.deps)).skipped, "disabled");
  assert.equal(off.sms.length + off.emails.length, 0);
  // Shop B's email preference never applies to shop A.
  const e = env();
  await runAutoNotify("invoice", create(invA), e.deps);
  assert.equal(e.emails.length, 0);
  const emailOnly = env({ User: [shopB, { ...shopA, notif_sms_repair_status: false, notif_email_repair_status: true }] });
  assert.deepEqual((await runAutoNotify("repair_order", update(roA, { ...roA, status: "waiting" }), emailOnly.deps)).sent, ["email"]);
  assert.equal(emailOnly.emails[0].subject, "Maple Auto - Repair Order Update");
  assert.equal(emailOnly.sms.length, 0);
});

test("missing or foreign customer, or no contact: skipped", async () => {
  const missing = env({ Invoice: [{ ...invA, customer_id: "gone" }] });
  assert.equal((await runAutoNotify("invoice", create(invA), missing.deps)).skipped, "customer_missing");
  const foreign = env({ Invoice: [{ ...invA, customer_id: "cB" }] });
  assert.equal((await runAutoNotify("invoice", create(invA), foreign.deps)).skipped, "customer_foreign");
  const stampedForeign = env({ Customer: [{ ...custA, shop_owner_email: B }, custB] });
  assert.equal((await runAutoNotify("invoice", create(invA), stampedForeign.deps)).skipped, "customer_foreign");
  const noPhone = env({ Customer: [{ ...custA, phone: "" }, custB] });
  assert.equal((await runAutoNotify("invoice", create(invA), noPhone.deps)).skipped, "no_contact");
  for (const x of [missing, foreign, stampedForeign, noPhone]) assert.equal(x.sms.length + x.emails.length, 0);
});

test("service-stamped customer of the same shop is allowed", async () => {
  const e = env({ Customer: [{ ...custA, created_by_id: "service_x", shop_owner_email: A }, custB] });
  assert.deepEqual((await runAutoNotify("invoice", create(invA), e.deps)).sent, ["sms"]);
});

test("missing, conflicting or ambiguous ownership or shop name: skipped", async () => {
  const cases = [
    [{ Invoice: [{ ...invA, shop_owner_email: B }] }, "owner_conflict"],
    [{ Invoice: [{ ...invA, shop_owner_email: A, shop_email: B }] }, "owner_conflict"],
    [{ Invoice: [{ ...invA, created_by_id: "service_x" }] }, "owner_unknown"],
    [{ Invoice: [{ ...invA, created_by_id: "service_x", shop_owner_email: A }], User: [shopB, shopA, { id: "uA2", email: A, business_name: "Copy" }] }, "owner_ambiguous"],
    [{ Invoice: [{ ...invA, created_by_id: "uGone" }] }, "owner_unknown"],
    [{ User: [shopB, { ...shopA, business_name: "   " }] }, "shop_name_missing"],
  ];
  for (const [seed, reason] of cases) {
    const e = env(seed);
    assert.equal((await runAutoNotify("invoice", create(invA), e.deps)).skipped, reason, reason);
    assert.equal(e.sms.length + e.emails.length, 0);
  }
  const ok = env({ Invoice: [{ ...invA, created_by_id: "service_x", shop_owner_email: A }] });
  assert.equal((await resolveOwningShop(ok.deps.db, ok.t.Invoice[0])).name, "Maple Auto");
});

test("source guards: no first-user lookup, admin-only entry points, no duplicate status SMS", () => {
  const inv = readFileSync("base44/functions/notifyInvoiceUpdate/entry.ts", "utf8");
  const ro = readFileSync("base44/functions/notifyRepairOrderUpdate/entry.ts", "utf8");
  const legacy = readFileSync("base44/functions/sendRepairStatusUpdate/entry.ts", "utf8");
  for (const src of [inv, ro, legacy]) {
    assert.ok(!/User\.list|users\[0\]/.test(src));
    assert.ok(/user\.role !== 'admin'/.test(src));
  }
  // Owner directive (Dec 30 2026): automatic notifications are retired. The workflow
  // entry points must not reach the shared sender at all — they return the disabled
  // skip, and their code (comments stripped) references no sending mechanism.
  assert.ok(!inv.includes("runAutoNotify") && !ro.includes("runAutoNotify"));
  assert.ok(inv.includes("automatic_notifications_disabled") && ro.includes("automatic_notifications_disabled"));
  assert.ok(!/twilio|sendSMS|SendEmail/i.test(inv.replace(/\/\/.*$/gm, "")));
  assert.ok(!/twilio|sendSMS|SendEmail/i.test(ro.replace(/\/\/.*$/gm, "")));
  // The overlapping workflow's function can no longer text anyone.
  assert.ok(!/twilio|sendSMS|fetch\(|SendEmail|Customer/i.test(legacy.replace(/\/\/.*$/gm, "")));
  const shared = readFileSync("base44/shared/autoNotify.ts", "utf8");
  assert.ok(shared.includes("invoke('sendSMS'") && !/LBC Auto Services/.test(shared));
});