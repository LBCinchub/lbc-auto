// Tenant-scoped customer lookup for the staff assistant: exact name, case-insensitive / partial name
// (every word in any order, "Mokhtar Samara" finds "Mokhtar Tarek Samara"), phone in any format,
// email, and the "Name (…1234)" choice chips the assistant itself offers. Every row is ownership-checked.
import { ownerQuery, owned } from './scope.ts';
import { esc } from './validate.ts';

const SCAN = 200;
export const digits = (s: any) => String(s ?? '').replace(/\D/g, '');
export const normName = (s: any) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9'\s-]/g, ' ').replace(/['-]/g, '').replace(/\s+/g, ' ').trim();
export const last4 = (p: any) => digits(p).slice(-4);
export const customerLabel = (c: any) => `${c.full_name || 'Customer'}${last4(c.phone) ? ` (…${last4(c.phone)})` : ''}`;

const CHIP = /\((?:…|\.\.\.|\u2026)?\s*(\d{4})\)\s*$/;
export const isChip = (s: any) => CHIP.test(String(s ?? '').trim());

export function parseCustomerQuery(raw: any) {
  let q = String(raw ?? '').trim();
  let tail = '';
  const chip = q.match(CHIP);
  if (chip) { tail = chip[1]; q = q.slice(0, chip.index).trim(); }
  const email = (q.match(/[^\s@]+@[^\s@]+\.[^\s@]+/) || [''])[0].toLowerCase();
  const rest = email ? q.replace(email, ' ') : q;
  const name = normName(rest.replace(/[\d()+.]/g, ' '));
  const tokens = name.split(' ').filter((t) => t.length >= 2);
  const d = digits(rest);
  const phone = d.length >= 7 || (d.length >= 4 && !tokens.length) ? d : '';
  return { name, tokens, email, phone, last4: tail };
}

const nameWords = (c: any) => normName(c.full_name).split(' ').filter(Boolean);
const allTokens = (c: any, tokens: string[]) => { const w = nameWords(c); return tokens.every((t) => w.some((x) => x.startsWith(t))); };
const anyToken = (c: any, tokens: string[]) => { const w = nameWords(c); return tokens.some((t) => t.length >= 3 && w.some((x) => x.startsWith(t))); };
const phoneHit = (c: any, d: string) => { const p = digits(c.phone); return !!p && (d.length >= 7 ? p.endsWith(d.slice(-10)) || d.endsWith(p) : p.includes(d)); };

async function scan(ctx: any, query: any) {
  const rows = await ctx.svc.Customer.filter(ownerQuery('Customer', ctx.scope, query), '-updated_date', SCAN, 0);
  return rows.filter((r: any) => owned(r, ctx.scope));
}

// -> { rows: confident matches, suggestions: near matches when nothing matched fully, searched }
export async function findCustomers(ctx: any, raw: any) {
  const q = parseCustomerQuery(raw);
  const byId = new Map<string, any>();
  const add = (rs: any[]) => rs.forEach((r) => byId.set(r.id, r));
  let rows: any[] = [];
  let suggestions: any[] = [];
  if (q.email) rows = await scan(ctx, { email: { $regex: `^${esc(q.email)}$`, $options: 'i' } });
  if (!rows.length && q.phone) rows = (await scan(ctx, { phone: { $regex: esc(q.phone.slice(-4)) } })).filter((c: any) => phoneHit(c, q.phone));
  if (!rows.length && q.tokens.length) {
    const longest = [...q.tokens].sort((a, b) => b.length - a.length)[0];
    const pool = await scan(ctx, { full_name: { $regex: esc(longest), $options: 'i' } });
    add(pool);
    const exact = pool.filter((c: any) => normName(c.full_name) === q.name);
    rows = exact.length ? exact : pool.filter((c: any) => allTokens(c, q.tokens));
    if (!rows.length) {
      // Near matches (a typo or a missing word): offered as choices, never picked automatically.
      for (const t of q.tokens.filter((t) => t.length >= 3 && t !== longest)) add(await scan(ctx, { full_name: { $regex: esc(t), $options: 'i' } }));
      suggestions = [...byId.values()].filter((c) => anyToken(c, q.tokens)).slice(0, 6);
    }
  }
  if (q.last4) rows = rows.filter((c: any) => last4(c.phone) === q.last4);
  return { rows, suggestions, searched: q };
}