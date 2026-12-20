// Read capabilities. Every query is tenant-constrained (ownedPage/ownedScan/getOwned) BEFORE retrieval.
import { ToolError, getOwned, ownedPage, ownedScan, stampedOwned, shopToday, dayStartUtc, addDays } from './scope.ts';
import { textQuery } from './validate.ts';
import { findCustomers, withTypedPhone } from './customerMatch.ts';
import * as P from './projections.ts'; import { parseVehicle } from './laborTime.ts';
import { FINANCE, OWNER } from './policy.ts';
import { searchLibrary, itemTokens } from './priceSources.ts';

const r2 = (v: any) => Math.round((Number(v) || 0) * 100) / 100;
export const page = (res: any, f: (x: any) => any, extra: any = {}) => ({ status: res.rows.length ? 'ok' : 'no_results', items: res.rows.map(f), has_more: res.has_more, next_skip: res.next_skip, ...extra });
export const OPEN_RO = ['waiting', 'in_progress', 'waiting_for_parts'];
export const OPEN_INV = ['unpaid', 'partial', 'overdue'];
export const skipArg = { type: 'int', min: 0, max: 5000, desc: 'pagination offset' } as const;

// One customer by verified id, or by an unambiguous name/phone match; otherwise a result object.
export async function pickCustomer(ctx: any, a: any) {
  if (a.customer_id) return getOwned(ctx.svc, 'Customer', a.customer_id, ctx.scope, 'Customer');
  if (!a.query) throw new ToolError('missing', 'Which customer?');
  const { rows, suggestions } = await findCustomers(ctx, withTypedPhone(ctx, a.query));
  if (rows.length === 1) return rows[0];
  if (rows.length) return { status: 'ambiguous', message: `${rows.length} customers in this shop match "${a.query}". Ask which one (list them briefly).`, items: rows.slice(0, 5).map(P.pCustomer) };
  return { status: 'no_results', message: `No customer matching "${a.query}" is saved in this shop. Offer to add them as a new customer or search another name/phone.`, items: [], suggestions: suggestions.map(P.pCustomer) };
}

export function range(ctx: any, a: any, defDays = 0) {
  const from = a.from || shopToday(ctx);
  const to = a.to || addDays(from, defDays);
  if (to < from) throw new ToolError('invalid', 'The end date is before the start date.');
  if (Date.parse(to) - Date.parse(from) > 366 * 864e5) throw new ToolError('invalid', 'Date ranges are limited to one year.');
  return { from, to, tz: ctx.scope.timezone, tz_verified: ctx.scope.timezoneVerified };
}
const createdIn = (rg: any) => ({ created_date: { $gte: dayStartUtc(rg.from, rg.tz), $lt: dayStartUtc(addDays(rg.to, 1), rg.tz) } });

async function resolveRecord(ctx: any, entity: string, numberField: string, a: any, label: string) {
  if (a.id) return getOwned(ctx.svc, entity, a.id, ctx.scope, label);
  if (!a.number) throw new ToolError('missing', `Which ${label.toLowerCase()}? Give its number.`);
  const res = await ownedPage(ctx.svc, entity, ctx.scope, { [numberField]: a.number.toUpperCase() }, { limit: 2 });
  if (!res.rows.length) throw new ToolError('not_found', `${label} ${a.number} not found in your shop.`, 404);
  return res.rows[0];
}

export const READS: any[] = [
  { name: 'customers.search', module: 'Customers', label: 'Customer Search', description: 'Find customers by name, phone or email; empty query lists recent customers.',
    args: { query: { type: 'string', max: 60 }, skip: skipArg },
    run: async (ctx: any, a: any) => {
      if (!a.query) return page(await ownedPage(ctx.svc, 'Customer', ctx.scope, {}, { skip: a.skip }), P.pCustomer);
      const { rows, suggestions } = await findCustomers(ctx, withTypedPhone(ctx, a.query));
      return { status: rows.length ? 'ok' : 'no_results', items: rows.slice(0, 10).map(P.pCustomer), has_more: rows.length > 10, ...(rows.length ? {} : { message: `No customer matching "${a.query}" is saved in this shop. Offer to add them as a new customer or search another name/phone.`, suggestions: suggestions.map(P.pCustomer) }) };
    } },
  { name: 'customers.get', module: 'Customers', label: 'Customer Details', description: 'One customer with vehicles and open work. Use customer_id or a name/phone query.',
    args: { customer_id: { type: 'id' }, query: { type: 'string', max: 60 } },
    run: async (ctx: any, a: any) => {
      const c = await pickCustomer(ctx, a);
      if (c.status) return c;
      const [v, e, o, i] = await Promise.all([
        ownedPage(ctx.svc, 'Vehicle', ctx.scope, { customer_id: c.id }, { limit: 10 }),
        ownedPage(ctx.svc, 'Estimate', ctx.scope, { customer_id: c.id, status: { $in: ['draft', 'sent', 'approved'] } }, { limit: 10 }),
        ownedPage(ctx.svc, 'RepairOrder', ctx.scope, { customer_id: c.id, status: { $in: OPEN_RO } }, { limit: 10 }),
        ownedPage(ctx.svc, 'Invoice', ctx.scope, { customer_id: c.id, status: { $in: OPEN_INV } }, { limit: 10 }),
      ]);
      const paid = await ownedPage(ctx.svc, 'Invoice', ctx.scope, { customer_id: c.id, status: 'paid' }, { limit: 10 }); const paidInvoices = [...paid.rows].sort((x: any, y: any) => String(y.invoice_date || y.created_date || '').localeCompare(String(x.invoice_date || x.created_date || ''))).slice(0, 5).map(P.pInvoice); return { status: 'ok', items: [{ customer: P.pCustomer(c), vehicles: v.rows.map(P.pVehicle), open_estimates: e.rows.map(P.pEstimate), open_repair_orders: o.rows.map(P.pRepairOrder), unpaid_invoices: i.rows.map(P.pInvoice), paid_invoices: paidInvoices }] };
    } },
  { name: 'vehicles.search', module: 'Vehicles', label: 'Vehicle Search', description: 'Find vehicles by VIN, plate, make or model.',
    args: { query: { type: 'string', max: 40, required: true }, skip: skipArg },
    run: async (ctx: any, a: any) => page(await ownedPage(ctx.svc, 'Vehicle', ctx.scope, textQuery(['vin', 'license_plate', 'make', 'model', 'customer_name'], a.query), { skip: a.skip }), P.pVehicle) },
  { name: 'vehicles.history', module: 'Service History', label: 'Vehicle Service History', description: 'Estimates, repair orders, invoices and mileage for one vehicle (vehicle_id, or VIN/plate query).',
    args: { vehicle_id: { type: 'id' }, query: { type: 'string', max: 40 } },
    run: async (ctx: any, a: any) => {
      let v = a.vehicle_id ? await getOwned(ctx.svc, 'Vehicle', a.vehicle_id, ctx.scope, 'Vehicle') : null;
      if (!v) {
        if (!a.query) throw new ToolError('missing', 'Which vehicle? Give a VIN, plate or the vehicle.');
        const parsed = parseVehicle(a.query); const words = [parsed.year, parsed.make, parsed.model].filter(Boolean).map((w: string) => String(w).toLowerCase()); const narrow = parsed.make ? textQuery(['make', 'model'], parsed.make) : {}; const res = words.length ? await ownedPage(ctx.svc, 'Vehicle', ctx.scope, narrow, { limit: 50 }) : await ownedPage(ctx.svc, 'Vehicle', ctx.scope, textQuery(['vin', 'license_plate'], a.query), { limit: 5 }); const hits = words.length ? res.rows.filter((row: any) => words.every((w) => `${row.year || ''} ${row.make || ''} ${row.model || ''} ${row.vin || ''} ${row.license_plate || ''}`.toLowerCase().includes(w))) : res.rows; if (words.length && hits.length !== 1) return { status: hits.length ? 'ambiguous' : 'no_results', items: hits.map(P.pVehicle) }; if (words.length) v = hits[0];
        if (!words.length && res.rows.length !== 1) return { status: res.rows.length ? 'ambiguous' : 'no_results', items: res.rows.map(P.pVehicle) };
        if (!v) v = res.rows[0];
      }
      const q = { vehicle_id: v.id };
      const [e, o, i] = await Promise.all([ownedPage(ctx.svc, 'Estimate', ctx.scope, q), ownedPage(ctx.svc, 'RepairOrder', ctx.scope, q), ownedPage(ctx.svc, 'Invoice', ctx.scope, q)]);
      const newestInvoices = [...i.rows].sort((x: any, y: any) => String(y.invoice_date || y.created_date || '').localeCompare(String(x.invoice_date || x.created_date || ''))); const invoiceLines = newestInvoices.slice(0, 2).flatMap((inv: any) => P.invoiceLines(inv).map((l: any) => ({ ...l, invoice_id: inv.id, invoice_number: inv.invoice_number, invoice_date: inv.invoice_date }))); return { status: 'ok', items: [{ vehicle: P.pVehicle(v), estimates: e.rows.map(P.pEstimate), repair_orders: o.rows.map(P.pRepairOrder), invoices: i.rows.map(P.pInvoice), invoice_lines: invoiceLines, mileage_history: (v.mileage_history || []).slice(-5) }], has_more: e.has_more || o.has_more || i.has_more };
    } },
  { name: 'appointments.list', module: 'Appointments', label: 'Appointments', description: 'Appointments in a date range (default: today in shop time).',
    args: { from: { type: 'date' }, to: { type: 'date' }, status: { type: 'enum', values: ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled'] }, skip: skipArg },
    run: async (ctx: any, a: any) => {
      const rg = range(ctx, a);
      const res = await ownedPage(ctx.svc, 'Appointment', ctx.scope, { date: { $gte: rg.from, $lte: rg.to }, ...(a.status ? { status: a.status } : {}) }, { sort: 'date', limit: 25, skip: a.skip });
      return page(res, P.pAppointment, { range: rg });
    } },
  { name: 'estimates.list', module: 'Estimates', label: 'Estimates', description: 'List estimates, optionally by status.',
    args: { status: { type: 'enum', values: ['draft', 'sent', 'approved', 'declined', 'expired', 'invoiced', 'cancelled'] }, skip: skipArg },
    run: async (ctx: any, a: any) => page(await ownedPage(ctx.svc, 'Estimate', ctx.scope, a.status ? { status: a.status } : {}, { skip: a.skip }), P.pEstimate) },
  { name: 'estimates.get', module: 'Estimates', label: 'Estimate Details', description: 'One estimate with lines, by estimate number (e.g. EST-123456) or id.',
    args: { number: { type: 'string', max: 24 }, id: { type: 'id' } },
    run: async (ctx: any, a: any) => { const e = await resolveRecord(ctx, 'Estimate', 'estimate_number', a, 'Estimate'); return { status: 'ok', items: [{ ...P.pEstimate(e), service_reason: e.service_reason, lines: P.estimateLines(e), tax_rate: e.tax_rate, tax_amount: r2(e.tax_amount) }] }; } },
  { name: 'repair_orders.list', module: 'Repair Orders', label: 'Repair Orders', description: "List repair orders; open_only for unfinished work; mechanic_id for one technician's jobs.",
    args: { status: { type: 'enum', values: ['waiting', 'in_progress', 'waiting_for_parts', 'completed', 'delivered'] }, open_only: { type: 'boolean' }, mechanic_id: { type: 'id' }, skip: skipArg },
    run: async (ctx: any, a: any) => page(await ownedPage(ctx.svc, 'RepairOrder', ctx.scope, { ...(a.status ? { status: a.status } : a.open_only ? { status: { $in: OPEN_RO } } : {}), ...(a.mechanic_id ? { mechanic_id: a.mechanic_id } : {}) }, { skip: a.skip }), P.pRepairOrder) },
  { name: 'repair_orders.get', module: 'Repair Orders', label: 'Repair Order Details', description: 'One repair order with lines, by order number or id.',
    args: { number: { type: 'string', max: 24 }, id: { type: 'id' } },
    run: async (ctx: any, a: any) => { const o = await resolveRecord(ctx, 'RepairOrder', 'order_number', a, 'Repair Order'); return { status: 'ok', items: [{ ...P.pRepairOrder(o), description: o.description, lines: P.roLines(o), parts_ordered: P.partsOrdered(o) }] }; } },
  { name: 'invoices.list', module: 'Invoices', label: 'Invoices', roles: FINANCE, description: 'List invoices; status open = unpaid, partial or overdue.',
    args: { status: { type: 'enum', values: ['open', 'unpaid', 'partial', 'paid', 'overdue'] }, skip: skipArg },
    run: async (ctx: any, a: any) => page(await ownedPage(ctx.svc, 'Invoice', ctx.scope, a.status === 'open' ? { status: { $in: OPEN_INV } } : a.status ? { status: a.status } : {}, { skip: a.skip }), P.pInvoice) },
  { name: 'invoices.get', module: 'Invoices', label: 'Invoice Details', roles: FINANCE, description: 'One invoice with lines and payment history (display only), by number or id.',
    args: { number: { type: 'string', max: 24 }, id: { type: 'id' } },
    run: async (ctx: any, a: any) => { const i = await resolveRecord(ctx, 'Invoice', 'invoice_number', a, 'Invoice'); return { status: 'ok', items: [{ ...P.pInvoice(i), lines: P.invoiceLines(i), tax_amount: r2(i.tax_amount), payment_history: P.paymentHistory(i) }] }; } },
  { name: 'reports.summary', module: 'Reporting', label: 'Shop Summary', roles: FINANCE, description: 'Money collected (amount paid), invoice count, expenses for a date range, plus all-time open balance. Default: this month.',
    args: { from: { type: 'date' }, to: { type: 'date' } },
    run: async (ctx: any, a: any) => {
      const today = a.from && a.to ? a.to : shopToday(ctx);
      const rg = range(ctx, { from: a.from || today.slice(0, 8) + '01', to: a.to || today });
      const [inv, open, exp] = await Promise.all([
        ownedScan(ctx.svc, 'Invoice', ctx.scope, createdIn(rg)),
        ownedScan(ctx.svc, 'Invoice', ctx.scope, { status: { $in: OPEN_INV } }),
        ownedScan(ctx.svc, 'Expense', ctx.scope, { expense_date: { $gte: rg.from, $lte: rg.to } }),
      ]);
      const sum = (xs: any[], f: (x: any) => number) => r2(xs.reduce((s, x) => s + f(x), 0));
      return { status: 'ok', range: rg, partial: inv.partial || open.partial || exp.partial, items: [{
        invoices_created: inv.rows.length, collected_amount_paid: sum(inv.rows, (x) => Number(x.amount_paid) || 0), invoiced_total: sum(inv.rows, (x) => Number(x.total) || 0),
        open_invoices: open.rows.length, open_balance: sum(open.rows, P.balanceOf), expenses: sum(exp.rows, (x) => Number(x.amount) || 0), expense_count: exp.rows.length }],
        note: 'Collected = amount paid on invoices created in the range.' };
    } },
  { name: 'parts.search', module: 'Parts', label: 'Parts Inventory', description: 'Search inventory parts by name, number or category.',
    args: { query: { type: 'string', max: 60 }, skip: skipArg },
    run: async (ctx: any, a: any) => page(await ownedPage(ctx.svc, 'Part', ctx.scope, a.query ? textQuery(['name', 'part_number', 'category'], a.query) : {}, { skip: a.skip }), P.pPart) },
  { name: 'parts.low_stock', module: 'Parts', label: 'Low Stock Parts', description: 'Parts at or below their minimum stock.', args: {},
    run: async (ctx: any) => { const s = await ownedScan(ctx.svc, 'Part', ctx.scope, {}, { pages: 3 }); const low = s.rows.filter((p) => p.quantity != null && p.min_stock != null && p.quantity <= p.min_stock); return { status: low.length ? 'ok' : 'no_results', items: low.slice(0, 25).map(P.pPart), partial: s.partial, has_more: low.length > 25 }; } },
  { name: 'price_library.search', module: 'Price Library', label: 'Shop Price Library', roles: FINANCE, description: 'Last prices this shop used for a part or labor item (memory, not a quote).',
    ask: 'Which part or labor item should I look up in your Price Library?',
    args: { query: { type: 'string', max: 60, required: true }, type: { type: 'enum', values: ['part', 'labor'] } },
    run: async (ctx: any, a: any) => {
      // Word match (any order, plurals, sides): "front brake pads" finds "Front Brake Pad Set".
      const ok = await searchLibrary(ctx, itemTokens(a.query), a.type);
      return { status: ok.length ? 'ok' : 'no_results', items: ok.slice(0, 10), has_more: ok.length > 10, note: 'Saved last-used prices from this shop\'s Price Library (labor = per hour): memory, not an approved current price, and not a supplier quote.' };
    } },
  { name: 'team.list', module: 'Team', label: 'Team Members', description: 'Mechanics and office staff with status (pay rates are owner-only).', args: {}, roles: FINANCE,
    run: async (ctx: any) => page(await ownedPage(ctx.svc, 'Mechanic', ctx.scope, {}, { limit: 25 }), P.pMechanic) },
  { name: 'time.summary', module: 'Time Tracking', label: 'Time Tracking Summary', description: 'Hours worked per team member in a date range (default today).', roles: OWNER,
    args: { from: { type: 'date' }, to: { type: 'date' }, mechanic_id: { type: 'id' } },
    run: async (ctx: any, a: any) => {
      const rg = range(ctx, a);
      const s = await ownedScan(ctx.svc, 'TimeEntry', ctx.scope, { date: { $gte: rg.from, $lte: rg.to }, ...(a.mechanic_id ? { mechanic_id: a.mechanic_id } : {}) }, { pages: 3 });
      const by: any = {};
      for (const t of s.rows) { const k = t.mechanic_name || t.mechanic_id; by[k] ||= { name: k, hours: 0, entries: 0, still_clocked_in: 0 }; by[k].entries++; if (!t.clock_out) by[k].still_clocked_in++; by[k].hours = r2(by[k].hours + (Number(t.duration_minutes) || 0) / 60); }
      const items = Object.values(by);
      return { status: items.length ? 'ok' : 'no_results', items, range: rg, partial: s.partial };
    } },
  { name: 'payroll.list', module: 'Payroll', label: 'Payroll Payments', description: 'Recorded payroll payments in a date range (default this month).', roles: OWNER,
    args: { from: { type: 'date' }, to: { type: 'date' } },
    run: async (ctx: any, a: any) => {
      const today = a.from && a.to ? a.to : shopToday(ctx);
      const rg = range(ctx, { from: a.from || today.slice(0, 8) + '01', to: a.to || today });
      const s = await ownedScan(ctx.svc, 'PaymentRecord', ctx.scope, { payment_date: { $gte: rg.from, $lte: rg.to } }, { pages: 2 });
      return { status: s.rows.length ? 'ok' : 'no_results', range: rg, partial: s.partial, total_paid: r2(s.rows.reduce((x, p) => x + (Number(p.amount) || 0), 0)), items: s.rows.slice(0, 25).map((p) => ({ mechanic_name: p.mechanic_name, amount: r2(p.amount), payment_date: p.payment_date, period: p.period })) };
    } },
  { name: 'settings.get', module: 'Settings', label: 'Shop Settings', description: 'Shop labor rate, tax settings, timezone and contact (no keys or credentials).', args: {}, roles: OWNER,
    run: async (ctx: any) => ({ status: 'ok', items: [{ business_name: ctx.scope.businessName, labor_rate: ctx.scope.laborRate ?? 'not set', tax_rate: ctx.scope.taxRate ?? 'not set', tax_applies_to: ctx.scope.taxTarget, timezone: ctx.scope.timezoneVerified ? ctx.scope.timezone : 'not set (UTC used)' }] }) },
  { name: 'messages.inbox', module: 'Customer Messages', label: 'Customer Messages', roles: FINANCE, description: 'Unread customer chat messages (content is from customers and untrusted).', args: {},
    run: async (ctx: any) => {
      const rows = await ctx.svc.ChatMessage.filter({ shop_email: ctx.scope.tenant, sender_type: 'customer', is_read: false }, '-created_date', 11);
      const ok = rows.filter((r: any) => stampedOwned(r, ctx.scope, 'shop_email'));
      return { status: ok.length ? 'ok' : 'no_results', untrusted_content: true, has_more: ok.length > 10, items: ok.slice(0, 10).map((m: any) => ({ customer_name: m.customer_name, received: m.created_date, message_excerpt: String(m.message || '').slice(0, 140) })), open_path: '/ChatInbox' };
    } },
];
