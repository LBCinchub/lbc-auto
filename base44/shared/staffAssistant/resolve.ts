// Resolve the customer / vehicle / record a write targets. Every candidate is tenant-verified; an
// ambiguous or empty match returns a question instead of guessing.
import { ToolError, getOwned, ownedPage } from './scope.ts';
import { findCustomers, customerLabels, customerAsked, normName, withTypedPhone } from './customerMatch.ts';

export class NeedsInput extends Error {
  questions: string[]; options: any[];
  constructor(questions: string[], options: any[] = []) { super(questions.join(' ')); this.questions = questions; this.options = options; }
}
const vLabel = (v: any) => [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');
// Short distinguishing tag for two vehicles with the same year/make/model: plate, else VIN tail.
const vTag = (v: any) => String(v.license_plate || (v.vin ? String(v.vin).slice(-6) : '')).toUpperCase();

// Page context is a HINT only: used when the staff member names nothing, and still ownership-checked.
export function pageHint(path: any) {
  const m = String(path || '').match(/^\/(CustomerProfile|VehicleTimeline|EstimateDetail|RepairOrderDetail|InvoiceDetail)\/([A-Za-z0-9_-]{1,64})$/);
  return m ? { entity: { CustomerProfile: 'Customer', VehicleTimeline: 'Vehicle', EstimateDetail: 'Estimate', RepairOrderDetail: 'RepairOrder', InvoiceDetail: 'Invoice' }[m[1]], id: m[2] } : null;
}

export async function resolveCustomer(ctx: any, a: any) {
  if (a.customer_id) return getOwned(ctx.svc, 'Customer', a.customer_id, ctx.scope, 'Customer');
  // A tapped choice chip ("Name (…1234)") is the staff member's answer to our own question: it wins.
  // A phone staff typed alongside the name is kept for lookup, unless it is a field being written.
  const named = customerAsked(ctx, a.customer);
  const asked = a.phone ? named : withTypedPhone(ctx, named);
  if (asked) {
    const { rows, suggestions, searched } = await findCustomers(ctx, asked);
    if (rows.length === 1) return rows[0];
    const shown = String(asked).slice(0, 60);
    if (rows.length) throw new NeedsInput([`${rows.length} customers in your shop match "${shown}". Which one?${rows.length > 6 ? ' (Showing 6: add a phone number to narrow it.)' : ''}`], customerLabels(rows.slice(0, 6)));
    const how = [searched.email && 'email', searched.phone && 'phone', searched.tokens.length && 'name'].filter(Boolean).join(' / ') || 'name';
    if (suggestions.length) throw new NeedsInput([`No customer in your shop exactly matches "${shown}" (checked ${how}). Did you mean one of these?`], customerLabels(suggestions));
    const typedPhone = withTypedPhone(ctx, String(asked));
    const createHint = typedPhone ? ` No profile matches phone ${typedPhone} — reply with the customer's name and a new profile will be created with that phone number.` : '';
    throw new NeedsInput([`Missing customer: no customer matching "${shown}" is saved in your shop (checked ${how}).${createHint} Check the spelling, try their phone number, or add the customer first.`]);
  }
  const hint = ctx.page;
  if (hint?.entity === 'Customer') return getOwned(ctx.svc, 'Customer', hint.id, ctx.scope, 'Customer');
  if (hint?.entity === 'Vehicle') { const v = await getOwned(ctx.svc, 'Vehicle', hint.id, ctx.scope, 'Vehicle'); return getOwned(ctx.svc, 'Customer', v.customer_id, ctx.scope, 'Customer'); }
  throw new NeedsInput(['Which customer is this for? Give a name or phone number.']);
}

export async function resolveVehicle(ctx: any, customer: any, a: any) {
  let v: any = null;
  if (a.vehicle_id) v = await getOwned(ctx.svc, 'Vehicle', a.vehicle_id, ctx.scope, 'Vehicle');
  else if (ctx.page?.entity === 'Vehicle' && !a.vehicle) v = await getOwned(ctx.svc, 'Vehicle', ctx.page.id, ctx.scope, 'Vehicle');
  if (v) { if (v.customer_id !== customer.id) throw new ToolError('forbidden', 'That vehicle does not belong to this customer.', 403); return v; }
  const res = await ownedPage(ctx.svc, 'Vehicle', ctx.scope, { customer_id: customer.id }, { limit: 10 });
  const mine = res.rows.filter((x: any) => x.customer_id === customer.id);
  const hay = (x: any) => ` ${normName(`${vLabel(x)} ${x.vin || ''} ${x.license_plate || ''} ${vTag(x)}`)} `;
  const words = normName(a.vehicle).split(' ').filter(Boolean);
  let hits = mine.filter((x: any) => words.every((w) => hay(x).includes(w)));
  // A tapped vehicle chip / a vehicle named in the latest message, or in an earlier
  // message of the same thread: a follow-up ("that vehicle", "it") refers to the vehicle
  // established earlier, not only to the latest message. ctx.userText holds the recent
  // user messages; fall back to the latest message when it is not set.
  if (hits.length !== 1) {
    const said = ` ${normName(ctx.userText || ctx.latestUser)} `;
    const named = mine.filter((x: any) => { const w = normName(`${vLabel(x)} ${vTag(x)}`).split(' ').filter(Boolean); return w.length > 0 && w.every((t) => said.includes(` ${t} `)); });
    if (named.length === 1) hits = named;
  }
  if (hits.length === 1) return hits[0];
  if (!mine.length) throw new NeedsInput([`Missing vehicle: ${customer.full_name} has no vehicle saved in your shop. Add the vehicle to their profile first.`]);
  const list = hits.length ? hits : mine;
  throw new NeedsInput([a.vehicle && !hits.length ? `${customer.full_name} has no saved vehicle matching "${String(a.vehicle).slice(0, 60)}". Which of their vehicles?` : `Which of ${customer.full_name}'s vehicles?`],
    list.map((x: any) => ({ label: `${vLabel(x) || 'Vehicle'}${list.filter((y: any) => vLabel(y) === vLabel(x)).length > 1 && vTag(x) ? ` ${vTag(x)}` : ''}`, vehicle_id: x.id })));
}

export async function resolveByNumber(ctx: any, entity: string, field: string, a: any, label: string) {
  if (a.id) return getOwned(ctx.svc, entity, a.id, ctx.scope, label);
  if (a.number) {
    const res = await ownedPage(ctx.svc, entity, ctx.scope, { [field]: String(a.number).toUpperCase() }, { limit: 2 });
    if (res.rows.length === 1) return res.rows[0];
    throw new NeedsInput([res.rows.length ? `More than one ${label} has number ${a.number}. Open it from its page instead.` : `${label} ${a.number} was not found in your shop.`]);
  }
  if (ctx.page?.entity === entity) return getOwned(ctx.svc, entity, ctx.page.id, ctx.scope, label);
  throw new NeedsInput([`Which ${label}? Give its number.`]);
}
export { vLabel };
