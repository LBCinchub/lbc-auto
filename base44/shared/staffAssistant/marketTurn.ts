// Online Market Price Range, in the same staff chat thread. Researches current
// public online pricing and returns a clearly labelled market-pricing section
// to append to the shop price reply in the SAME thread — never a separate turn,
// mode or chat. The section carries the listed price range and its sources.
// It never reads shop invoices, history, estimates, price library or shop
// inventory, and it never sets an estimate line: estimate lines are priced
// only from shop-verified sources (shop price library, inventory, past
// invoices, the shop labour rate, or a price the owner types).
import { title, parseVehicle, parseJob } from './laborTime.ts';
import { SCOPE_LABEL, parseMarketRequest, marketQuestions } from './marketPrice.ts';
import { withDeadline } from './deadline.ts';
export const MARKET_MS = 45000;
const SYM: Record<string, string> = { CAD: '$', USD: '$', AUD: '$', GBP: '£', EUR: '€' };
const NUM = { type: 'number' };
const SCHEMA = { type: 'object', properties: {
  found: { type: 'boolean' }, currency: { type: 'string' },
  low: NUM, high: NUM, parts_low: NUM, parts_high: NUM,
  labor_hours_low: NUM, labor_hours_high: NUM, labor_rate_low: NUM, labor_rate_high: NUM,
  assumptions: { type: 'array', items: { type: 'string' } },
  sources: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string' } } } },
} };
const clean = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[\r\n[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: any, max = 100000) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < max ? v : null);
const pair = (a: any, b: any, max?: number) => { const lo = num(a, max), hi = num(b, max); return lo !== null && hi !== null && lo <= hi ? [lo, hi] : null; };
const URL_RE = /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s<>()]*)?$/i;
export function sanitizeMarket(r: any, currency: string) {
  if (!r || r.found === false) return null;
  if (String(r.currency || '').toUpperCase() !== currency) return null;
  const total = pair(r.low, r.high);
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s: any) => { const url = clean(s?.url, 300); const ok = URL_RE.test(url) ? url : ''; return { name: clean(s?.name, 80) || (ok ? new URL(ok).hostname.replace(/^www\./, '') : ''), url: ok }; }).filter((s: any) => s.name).slice(0, 6);
  if (!total || !sources.length) return null; // no range without named sources
  return {
    total,
    parts: pair(r.parts_low, r.parts_high),
    hours: pair(r.labor_hours_low, r.labor_hours_high, 200),
    rate: pair(r.labor_rate_low, r.labor_rate_high, 2000),
    assumptions: (Array.isArray(r.assumptions) ? r.assumptions : []).map((a: any) => clean(a, 160)).filter(Boolean).slice(0, 6),
    sources,
  };
}
async function research(llm: any, req: any, jobLabel: string) {
  const scopeLabel = SCOPE_LABEL[req.scope as keyof typeof SCOPE_LABEL] || 'Online Market Price Range';
  try {
    const r = await withDeadline(llm({ model: 'gemini_3_flash', add_context_from_internet: true, response_json_schema: SCHEMA, prompt: `Research CURRENT publicly available online pricing for this auto repair. Use only what you find online; if you cannot find it, say so rather than guessing.

Repair: ${jobLabel}
Vehicle: ${req.vehicle.label}
Trim: ${req.trim}
Location: ${req.location}
Range Covers: ${scopeLabel}

Return JSON: found; currency (exactly ${req.currency}; convert if a source uses another currency and say so); low; high; parts_low; parts_high; labor_hours_low; labor_hours_high; labor_rate_low; labor_rate_high; assumptions (a short list, if any); sources (a list of named links, each with a real name and URL, no more than 6).` }), MARKET_MS);
    return sanitizeMarket(r, req.currency);
  } catch (e) { console.error('market research failed', (e as any)?.code || (e as any)?.name); return null; }
}
const money = (n: number, cur: string) => `${SYM[cur] || ''}${Math.round(n).toLocaleString('en-US')}`;
const range = ([a, b]: number[], cur: string) => `${money(a, cur)} - ${money(b, cur)} ${cur}`;
// Market pricing for the SAME chat thread. Returns a labelled section to append
// to the shop price reply, or a section asking for the details still missing;
// a null result is only for a failed or unanswerable market lookup, so it
// never blocks or rewrites a shop price answer.
// `context` is the vehicle, customer, job and phone the handler already
// resolved from earlier messages in this thread, so follow-ups keep them.
export async function marketPricingSection(llm: any, messages: any[], context: any = {}) {
  const req: any = parseMarketRequest(messages);
  const contextVehicle = typeof context.vehicle === 'string' && context.vehicle ? parseVehicle(context.vehicle) : null;
  const contextJob = typeof context.job === 'string' && context.job ? parseJob(context.job) : null;
  const vehicle = contextVehicle?.used ? contextVehicle : req.vehicle;
  const job = contextJob?.complete || contextJob?.name ? contextJob : req.job;
  const merged = { ...req, vehicle, job, location: req.location || context.shopLocation || 'Ottawa, ON', currency: req.currency || context.currency || 'CAD', scope: req.scope || 'parts_and_labor' };
  const questions = [...marketQuestions(merged), ...(merged.job?.needsSide ? ['Which side - left, right, or both?'] : [])];
  if (questions.length) return { section: `Market Pricing (Online Research) - Before I can check market pricing, I need: ${questions.join(' ')}`, staff: { marketQuestions: questions } };
  const vehicleLabel = [merged.vehicle.label, merged.trim !== 'Not Specified' && merged.trim !== merged.vehicle.engine ? merged.trim : ''].filter(Boolean).join(' ');
  const side = merged.job.sides?.length ? ` (${title(merged.job.sides.join(' '))})` : '';
  const jobLabel = `${merged.job.label}${side}`;
  const scopeLabel = SCOPE_LABEL[merged.scope as keyof typeof SCOPE_LABEL] || 'Online Market Price Range';
  const m = await research(llm, merged, jobLabel);
  if (!m) return null;
  const out = [
    `Market Pricing (Online Research) — ${scopeLabel}: ${jobLabel} — ${vehicleLabel}`,
    `Online Market Guidance, Not Your Shop Quote. ${title(merged.location)} · ${merged.currency} · ${scopeLabel}${merged.trim === 'Not Specified' ? ' · Trim Not Specified' : ''}.`,
    '',
    '**Estimated Range**',
    `${range(m.total, merged.currency)} (${scopeLabel})`,
    '',
    '**Assumptions**',
    ...(m.parts && merged.scope !== 'labor_only' ? [`- Parts: ${range(m.parts, merged.currency)}`] : []),
    ...(m.hours && merged.scope !== 'parts_only' ? [`- Labor: ${m.hours[0]}-${m.hours[1]} h${m.rate ? ` At ${money(m.rate[0], merged.currency)}-${money(m.rate[1], merged.currency)}/h` : ''}`] : []),
    ...m.assumptions.map((a: any) => `- ${a}`),
    '- Excludes Tax And Shop Fees Unless Stated. Prices Change; Verify Before Quoting.',
    '',
    '**Sources**',
    ...m.sources.map((s: any) => (s.url ? `- [${s.name}](${s.url})` : `- ${s.name}`)),
    '',
    'Market Pricing Only — Not A Shop Quote. This Range Does Not Use Your Invoices, Service History, Estimates Or Shop Prices. Estimate Lines Are Priced Only From Shop-Verified Sources (Shop Price Library, Inventory, Past Invoices, The Shop Labour Rate, Or A Price The Owner Types).',
  ];
  return {
    section: out.join('\n'),
    staff: { tool_results: [{ label: 'Online Market Research', status: 'ok', count: m.sources.length }, { label: 'Shop Records', status: 'not_used' }], read_only: true, market: true },
    audit: ['market.research'],
  };
}
