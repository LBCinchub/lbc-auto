// Automatic customer messages for invoices and repair orders (entity workflows).
// Shop identity comes ONLY from the authoritative saved record: its creator (created_by_id cannot be
// set by a client) or, for service-created records, its single shop stamp resolving to exactly one user.
// Never from the event payload, the current actor, or "the first user". Any missing, conflicting or
// ambiguous ownership, customer or shop name skips safely with nothing sent.
import { owned } from './staffAssistant/scope.ts';
import { isServiceCreated } from './shopProvenance.ts';

const lc = (v: any) => String(v ?? '').trim().toLowerCase();
const one = (v: any) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const money = (v: any) => (Number(v) || 0).toFixed(2);
const getOrNull = (api: any, id: any) => (id ? api.get(id).then((r: any) => r?.data || r || null).catch(() => null) : Promise.resolve(null));
const skip = (reason: string) => ({ sent: [] as string[], skipped: reason });

// The shop that owns a saved record, or a skip reason.
export async function resolveOwningShop(db: any, rec: any) {
  if (!rec) return { error: 'record_missing' };
  const stamps = [...new Set([rec.shop_owner_email, rec.shop_email].map(lc).filter(Boolean))];
  if (stamps.length > 1) return { error: 'owner_conflict' };
  let shop: any = null;
  if (isServiceCreated(rec)) {
    if (!stamps.length) return { error: 'owner_unknown' };
    const users = await db.User.filter({ email: stamps[0] }).catch(() => []);
    const matches = (users || []).filter((u: any) => lc(u.email) === stamps[0]);
    if (matches.length !== 1) return { error: matches.length ? 'owner_ambiguous' : 'owner_unknown' };
    shop = matches[0];
  } else {
    shop = await getOrNull(db.User, rec.created_by_id);
  }
  if (!shop?.id || !shop?.email) return { error: 'owner_unknown' };
  const scope = { userId: String(shop.id), tenant: lc(shop.email) };
  if (!owned(rec, scope)) return { error: 'owner_conflict' };
  const name = one(shop.business_name);
  if (!name) return { error: 'shop_name_missing' };
  return { shop, scope, name };
}

const INVOICE = { entity: 'Invoice', sms: 'notif_sms_invoice_ready', email: 'notif_email_invoice_ready', subject: 'Invoice Update' };
const REPAIR = { entity: 'RepairOrder', sms: 'notif_sms_repair_status', email: 'notif_email_repair_status', subject: 'Repair Order Update' };

// Which message (if any) this event calls for. Same triggers as before; no new sends on ordinary saves.
export function invoiceTrigger({ event, data, old_data }: any) {
  if (event?.type === 'create') return 'ready';
  if (event?.type === 'update' && old_data && data?.status === 'paid' && old_data.status !== 'paid') return 'paid';
  return null;
}
export function repairTrigger({ event, data, old_data }: any) {
  if (event?.type !== 'update' || !data || !old_data || data.status === old_data.status) return null;
  return data.status || null;
}

export function invoiceMessage(name: string, inv: any, trigger: string) {
  const vehicle = one(inv.vehicle_info) || 'your vehicle';
  const num = one(inv.invoice_number) || 'your invoice';
  return trigger === 'ready'
    ? `${name}: Your ${vehicle} is ready for pickup! Invoice ${num} total: $${money(inv.total)}.`
    : `${name}: Payment received for invoice ${num} ($${money(inv.total)}). Thank you for your business!`;
}
export function repairMessage(name: string, ro: any) {
  const vehicle = one(ro.vehicle_info) || 'your vehicle';
  const num = one(ro.order_number) || 'your order';
  switch (ro.status) {
    case 'in_progress': return `${name}: Your ${vehicle} (${num}) is now being worked on by ${one(ro.mechanic_name) || 'our team'}.`;
    case 'waiting_for_parts': return `${name}: ${num} is waiting for parts. We'll notify you once work resumes.`;
    case 'completed': return `${name}: Great news! ${num} for your ${vehicle} is completed and ready for pickup!`;
    case 'delivered': return `${name}: Thank you! ${num} has been delivered. Drive safe!`;
    default: return `${name}: Status update for ${num} - now: ${one(ro.status)}.`;
  }
}

// deps: { db (service-role entities), sendSms(phone, message), sendEmail({to, subject, body}) }
export async function runAutoNotify(kind: 'invoice' | 'repair_order', payload: any, deps: any) {
  const cfg = kind === 'invoice' ? INVOICE : REPAIR;
  const trigger = kind === 'invoice' ? invoiceTrigger(payload) : repairTrigger(payload);
  if (!trigger) return skip('no_notification');

  const eventId = payload?.event?.entity_id, dataId = payload?.data?.id;
  if (eventId && dataId && eventId !== dataId) return skip('event_conflict');
  const rec = await getOrNull(deps.db[cfg.entity], eventId || dataId);
  if (!rec) return skip('record_missing');
  // The saved record must still be in the state the event announced (stale or forged events never send).
  if (kind === 'invoice' ? trigger === 'paid' && rec.status !== 'paid' : rec.status !== trigger) return skip('stale_event');

  const owner: any = await resolveOwningShop(deps.db, rec);
  if (owner.error) return skip(owner.error);
  const smsOn = owner.shop[cfg.sms] !== false;
  const emailOn = owner.shop[cfg.email] === true;
  if (!smsOn && !emailOn) return skip('disabled');

  const customer = await getOrNull(deps.db.Customer, rec.customer_id);
  if (!customer) return skip('customer_missing');
  if (!owned(customer, owner.scope)) return skip('customer_foreign');
  const phone = one(customer.phone), email = one(customer.email);
  if (!(smsOn && phone) && !(emailOn && email)) return skip('no_contact');

  const message = kind === 'invoice' ? invoiceMessage(owner.name, rec, trigger) : repairMessage(owner.name, rec);
  const sent: string[] = [];
  if (smsOn && phone) { await deps.sendSms(phone, message); sent.push('sms'); }
  if (emailOn && email) { await deps.sendEmail({ to: email, subject: `${owner.name} - ${cfg.subject}`, body: message }); sent.push('email'); }
  return { sent, skipped: null };
}

// Production wiring: central sendSMS function and the platform email integration.
export const liveDeps = (base44: any) => ({
  db: base44.asServiceRole.entities,
  sendSms: (phone: string, message: string) => base44.asServiceRole.functions.invoke('sendSMS', { phone, message }),
  sendEmail: (e: any) => base44.asServiceRole.integrations.Core.SendEmail(e),
});