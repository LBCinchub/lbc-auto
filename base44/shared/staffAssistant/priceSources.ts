// This shop's own price sources (tenant-constrained before retrieval; never another shop):
// saved Price Library prices, inventory retail, and past invoice lines, which are dated HISTORY only.
// Item matching is word-based (any order, plural-insensitive) so "front brake pads" finds
// "Front Brake Pad Set"; a record naming a different side (rear vs front) never matches.
import { ownedPage, stampedOwned } from './scope.ts';
import { textQuery } from './validate.ts';
import { loadInvoices, lineName } from './historyPrice.ts';
import { stem, SIDE_WORDS } from './laborTime.ts';

const r2 = (v: any) => Math.round((Number(v) || 0) * 100) / 100;
const FILLER = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'to', 'new', 'set', 'kit', 'with', 'on', 'oem', 'pair', 'replace', 'replacement', 'install', 'job', 'labor', 'labour', 'part', 'parts']);
export const itemTokens = (s: any) => [...new Set(String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
  .filter((w) => w && !FILLER.has(w)).map(stem))];
const isSide = (w: string) => SIDE_WORDS.includes(w);

export function itemMatches(item: string[], name: any) {
  const have = new Set(itemTokens(name));
  const core = item.filter((w) => !isSide(w));
  if (!core.length || !core.every((w) => have.has(w))) return false;
  const sides = item.filter(isSide);
  const recSides = [...have].filter(isSide);
  return !sides.length || !recSides.length || sides.every((s) => have.has(s));
}
// Same words exactly (order, case, plurals and punctuation ignored): safe enough to save on an estimate.
export function sameWords(a: any, b: any) {
  const x = itemTokens(a), y = new Set(itemTokens(b));
  return x.length > 0 && x.length === y.size && x.every((w) => y.has(w));
}
// Regex prefilter on the longest word (prefix, so "battery" still finds "batteries"); words decide.
const key = (item: string[]) => { const w = item.filter((x) => !isSide(x)).sort((a, b) => b.length - a.length)[0] || ''; return w.length > 5 ? w.slice(0, 5) : w; };

export async function searchLibrary(ctx: any, item: string[], type?: string) {
  const k = key(item);
  if (!k) return [];
  const rows = await ctx.svc.LineItemLibrary.filter({ shop_owner_email: ctx.scope.tenant, ...textQuery(['item_name'], k), ...(type ? { type } : {}) }, '-times_used', 50);
  const words = item.join(' ');
  return rows.filter((r: any) => stampedOwned(r, ctx.scope) && itemMatches(item, r.item_name))
    .sort((a: any, b: any) => Number(sameWords(words, b.item_name)) - Number(sameWords(words, a.item_name)) || (b.times_used || 0) - (a.times_used || 0))
    .map((r: any) => ({ item_name: r.item_name, type: r.type, last_unit_price: r2(r.last_unit_price), times_used: r.times_used }));
}

export async function searchInventory(ctx: any, item: string[]) {
  const k = key(item);
  if (!k) return [];
  const { rows } = await ownedPage(ctx.svc, 'Part', ctx.scope, textQuery(['name'], k), { limit: 25 });
  return rows.filter((p: any) => itemMatches(item, p.name) && p.sale_price > 0)
    .map((p: any) => ({ name: p.name, part_number: p.part_number || '', sale_price: r2(p.sale_price), quantity: p.quantity }));
}

// Past invoice lines for this item, newest first. Zero-quantity (recommended) lines were never charged.
export async function historyLines(ctx: any, item: string[], text = '') {
  const said = new Set(itemTokens(text));
  const out: any[] = [];
  for (const inv of await loadInvoices(ctx)) {
    for (const l of inv.line_items || []) {
      if (!(l.unit_price > 0) || !(l.quantity > 0) || !itemMatches(item, lineName(l))) continue;
      out.push({ invoice_number: inv.invoice_number || '', date: String(inv.invoice_date || inv.created_date || '').slice(0, 10), customer_name: inv.customer_name || '', vehicle_info: inv.vehicle_info || '',
        type: l.type || '', name: lineName(l), quantity: l.quantity, unit_price: r2(l.unit_price), named: itemTokens(inv.customer_name).some((w) => w.length > 2 && said.has(w)) });
    }
  }
  return out.sort((a, b) => Number(b.named) - Number(a.named) || b.date.localeCompare(a.date));
}