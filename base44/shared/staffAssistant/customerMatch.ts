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
// Canonical phone: digits only, without a leading +1/1 country code on an 11-digit NANP number.
export const canonPhone = (p: any) => { const d = digits(p); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };
const FILLER = new Set(['at', 'phone', 'number', 'num', 'no', 'cell', 'mobile', 'tel', 'ph', 'customer', 'client', 'with', 'for', 'named', 'called', 'the', 'find', 'lookup', 'look', 'up', 'search', 'email', 'and']);
const added = (c: any) => String(c.created_date || '').slice(0, 10);
// Choice labels are unique within the list: "Name (…1234)", plus "· added YYYY-MM-DD" when the name
// and phone tail repeat (or there is no phone), so tapping one always resolves to one customer.
export function customerLabels(list: any[]) {
  return list.map((c) => {
    const p = last4(c.phone);
    const twin = list.some((o) => o !== c && normName(o.full_name) === normName(c.full_name) && last4(o.phone) === p);
    const parts = [p && `…${p}`, (!p || twin) && added(c) && `added ${added(c)}`].filter(Boolean);
    return { label: `${c.full_name || 'Customer'}${parts.length ? ` (${parts.join(' · ')})` : ''}`, customer_id: c.id };
  });
}

const CHIP = /\((?:(?:…|\.\.\.)\s*(\d{4}))?(?:\s*·\s*)?(?:added (\d{4}-\d{2}-\d{2}))?\)\s*$/;
const chipOf = (s: any) => { const m = String(s ?? '').trim().match(CHIP); return m && (m[1] || m[2]) ? m : null; };
export const isChip = (s: any) => !!chipOf(s);

// The customer to look up: a chip tapped this turn wins; an earlier chip still wins while the
// planner repeats the same (shorter) name, so follow-up answers don't re-open the same question.
// The planner sometimes passes only the name ("Tarek") although staff typed a phone too: keep it.
const PHONE_IN_TEXT = /(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/;
export function withTypedPhone(ctx: any, named: any) {
  if (!named || isChip(named) || digits(named).length >= 7) return named;
  const text = String(ctx?.latestUser ?? '');
  // "change John's phone to 613…" — that number is the new value, not who to look up.
  if (/\b(change|update|set|edit|replace|correct)\b/i.test(text)) return named;
  const m = text.match(PHONE_IN_TEXT);
  return m ? `${named} ${m[0]}` : named;
}
export function customerAsked(ctx: any, named: any) {
  if (isChip(ctx.latestUser)) return ctx.latestUser;
  const chip = ctx.recentChip;
  if (!chip) return named;
  if (!named) return ctx.page ? named : chip;
  const words = normName(String(chip).replace(CHIP, '')).split(' ');
  const t = parseCustomerQuery(named).tokens;
  return t.length && t.every((x) => words.some((w) => w.startsWith(x))) ? chip : named;
}

export function parseCustomerQuery(raw: any) {
  let q = String(raw ?? '').trim();
  let tail = '', day = '';
  const chip = chipOf(q);
  if (chip) { tail = chip[1] || ''; day = chip[2] || ''; q = q.slice(0, chip.index).trim(); }
  const email = (q.match(/[^\s@]+@[^\s@]+\.[^\s@]+/) || [''])[0].toLowerCase();
  const rest = email ? q.replace(email, ' ') : q;
  // Filler words ("Tarek at phone 613…") are not part of the name.
  const words = normName(rest.replace(/[\d()+.]/g, ' ')).split(' ').filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w));
  const name = (kept.length ? kept : words).join(' ');
  const tokens = name.split(' ').filter((t) => t.length >= 2);
  const d = canonPhone(rest);
  const phone = d.length >= 7 || (d.length >= 4 && !tokens.length) ? d : '';
  return { name, tokens, email, phone, last4: tail, day };
}

const nameWords = (c: any) => normName(c.full_name).split(' ').filter(Boolean);
const allTokens = (c: any, tokens: string[]) => { const w = nameWords(c); return tokens.every((t) => w.some((x) => x.startsWith(t))); };
const anyToken = (c: any, tokens: string[]) => { const w = nameWords(c); return tokens.some((t) => t.length >= 3 && w.some((x) => x.startsWith(t))); };
// Same number: canonical 10-digit NANP equality, a 7-digit local number stored without area code,
// or (for a partial query) the stored number ending with / containing the typed digits.
export const phoneHit = (c: any, d: string) => {
  const p = canonPhone(c.phone), q = canonPhone(d);
  if (!p || !q) return false;
  if (q.length >= 10) return p === q || (p.length === 7 && q.endsWith(p));
  return q.length >= 7 ? p.endsWith(q) : p.includes(q);
};
// Server-side pre-filter on the last 4 digits, tolerant of spaces/punctuation inside the stored value.
const tailRegex = (d: string) => d.slice(-4).split('').join('\\D*');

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
  if (q.email) rows = (await scan(ctx, { email: { $regex: `^${esc(q.email)}$`, $options: 'i' } })).filter((c: any) => String(c.email || '').trim().toLowerCase() === q.email);
  if (!rows.length && q.phone) {
    rows = (await scan(ctx, { phone: { $regex: tailRegex(q.phone) } })).filter((c: any) => phoneHit(c, q.phone));
    // A name given with the phone narrows shared numbers (exact name first), never empties the result.
    if (rows.length > 1 && q.tokens.length) {
      const exact = rows.filter((c: any) => normName(c.full_name) === q.name);
      const all = rows.filter((c: any) => allTokens(c, q.tokens));
      rows = exact.length ? exact : all.length ? all : rows;
    }
  }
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
  if (q.day) rows = rows.filter((c: any) => added(c) === q.day);
  return { rows, suggestions, searched: q };
}