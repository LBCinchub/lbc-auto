// Prices / labor hours from THIS shop's own past invoices (tenant-scoped scan), preferring the same
// vehicle, then the same customer, then the rest of the shop, most recent first. Never invented.
import { ownedScan } from './scope.ts';

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'to', 'new', 'replace', 'replacement', 'install', 'with', 'on', 'job']);
const r2 = (v: number) => Math.round(v * 100) / 100;
export const itemWords = (s: any) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
  .filter((w) => w && !STOP.has(w)).map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
export const lineName = (l: any) => String(l?.name || l?.description || '').trim();
// Every word the staff used for the item appears in the invoice line (any order, plural-insensitive).
export function sameItem(want: any, have: any) {
  const w = itemWords(want);
  const h = new Set(itemWords(have));
  return w.length > 0 && w.every((x) => h.has(x));
}

export function loadInvoices(ctx: any) {
  if (!ctx._invoices) ctx._invoices = ownedScan(ctx.svc, 'Invoice', ctx.scope, {}, { pages: 2, size: 200 }).then((r: any) => r.rows);
  return ctx._invoices;
}

const WHERE = ['This Vehicle', 'This Customer', 'Your Shop'];
export async function historyMatch(ctx: any, line: any, customer: any, vehicle: any) {
  const rows = await loadInvoices(ctx);
  let best: any = null;
  for (const inv of rows) {
    const tier = vehicle && inv.vehicle_id === vehicle.id ? 0 : inv.customer_id === customer.id ? 1 : 2;
    const date = String(inv.invoice_date || inv.created_date || '');
    for (const l of inv.line_items || []) {
      if ((l.type && l.type !== line.type) || !(l.unit_price > 0) || !sameItem(line.name, lineName(l))) continue;
      if (!best || tier < best.tier || (tier === best.tier && date > best.date)) best = { tier, date, inv, l };
    }
  }
  if (!best) return null;
  return {
    unit_price: r2(best.l.unit_price),
    quantity: best.l.quantity > 0 ? best.l.quantity : null,
    source: `Invoice ${best.inv.invoice_number || ''} (${WHERE[best.tier]}, ${best.date.slice(0, 10)})`.replace('Invoice  (', 'Past Invoice ('),
  };
}