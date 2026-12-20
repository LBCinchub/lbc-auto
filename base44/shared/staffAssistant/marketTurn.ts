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
  sources: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string' } } } }
} };
const clean = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[\r\n\[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: any, max = 100000) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < max ? v : null);
const pair = (a: any, b: any, max?: number) => { const lo = num(a, max); const hi = num(b, max); return lo !== null && hi !== null && lo <= hi ? [lo, hi] : null; };
const URL_RE = /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s<>()]*)?$/i;
export function sanitizeMarket(r: any, currency: string) {
  if (!r || r.found === false) return null;
  if (String(r.currency || '').toUpperCase() !== currency) return null;
  const total = pair(r.low, r.high);
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s: any) => { const url = clean(s?.url, 300); const ok = URL_RE.test(url) ? url : ''; return { name: clean(s?.name, 80) || (ok ? new URL(ok).hostname.replace(/^www\./, '') : ''), url: ok }; }).filter((s: any) => s.name).slice(0, 6);
  if (!total || !sources.length) return null;
  return { total, parts: pair(r.parts_low, r.parts_high), hours: pair(r.labor_hours_low, r.labor_hours_high, 200), rate: pair(r.labor_rate_low, r.labor_rate_high, 2000), assumptions: (Array.isArray(r.assumptions) ? r.assumptions : []).map((a: any) => clean(a, 160)).filter(Boolean).slice(0, 6), sources };
}
async function research(llm: any, req: any, jobLabel: string) {
  const scopeLabel = SCOPE_LABEL[req.scope as keyof typeof SCOPE_LABEL] || 'Online Market Price Range';
  const prompt = `Use The Internet To Research Current, Public Online Pricing For ${scopeLabel.toLowerCase()} In ${req.location} For The Repair Below, In ${req.currency}. Price The Job For This Vehicle. Include How Prices Are Calculated: Separate Parts And Labor, Any Trim, Engine Or Location, And Whether The Source Is For A Dealer, Independent Shop, Or Parts Store. Do Not Use Or Look For Shop Records. If You Can Not Find Clear, Sourced Pricing, Say So And Return {"found": false}. Vehicle: ${req.vehicle.label}${req.trim ? ` Trim/Engine: ${req.trim}` : ''}. Job: ${jobLabel}. Return A Single JSON Object: {"found": true, "currency": "${req.currency}", "low": number, "high": number, "parts_low": number | null, "parts_high": number | null, "labor_hours_low": number | null, "labor_hours_high": number | null, "labor_rate_low": number | null, "labor_rate_high": number | null, "assumptions": string[], "sources": [{"name": string, "url": string}] }`;
  try {
    const r = await withDeadline(() => llm({ model: 'gemini_3_flash', add_context_from_internet: true, response_json_schema: SCHEMA, prompt }), MARKET_MS);
    return sanitizeMarket(r, req.currency);
  } catch (e) { console.warn('market research failed', (e as any)?.message || e); return null; }
}
const money = (n: number, cur: string) => `${SYM[cur] || '$'}${Number(n).toFixed(2)}`;
const range = ([lo, hi]: number[], cur: string) => `${money(lo, cur)} - ${money(hi, cur)}`;
// Market pricing for the SAME chat thread. Returns a labelled section to append
// to the shop price reply, or null when there is nothing reliable to show —
// a null section leaves the shop price reply untouched, so a failed or
// unanswerable market lookup never blocks or rewrites a shop price answer.
// `context` is the vehicle, customer, job and phone the handler already
// resolved from earlier messages in this thread, so follow-ups keep them.
export async function marketPricingSection(llm: any, messages: any[], context: any = {}) {
  const req: any = parseMarketRequest(messages);
  const contextVehicle = typeof context.vehicle === 'string' && context.vehicle ? parseVehicle(context.vehicle) : null;
  const contextJob = typeof context.job === 'string' && context.job ? parseJob(context.job, true) : null;
  const vehicle = req.vehicle.used ? req.vehicle : (contextVehicle?.used ? contextVehicle : req.vehicle);
  const job = req.job.complete ? req.job : (contextJob?.complete || contextJob?.name ? contextJob : req.job);
  const merged = { ...req, vehicle, job };
  const questions = marketQuestions(merged);
  if (questions.length) return null;
  const vehicleLabel = vehicle.used ? title(vehicle) : 'vehicle';
  const jobLabel = job.label || job.name || 'job';
  const m = await research(llm, merged, jobLabel);
  if (!m) return null;
  const scopeLabel = SCOPE_LABEL[merged.scope as keyof typeof SCOPE_LABEL] || 'Online Market Price Range';
  const out = [
    `Market pricing (online research) — ${scopeLabel}: ${jobLabel} — ${vehicleLabel}`,
    `Online market guidance, not your shop quote. ${title(merged.location)} · ${merged.currency} · ${scopeLabel}${merged.trim === 'Not Specified' ? ' · Trim Not Specified' : ''}.`,
    '',
    '**Estimated Range**',
    `${range(m.total, merged.currency)} (${scopeLabel})`,
    '',
    '**Assumptions**',
    ...(m.parts && merged.scope !== 'labor_only' ? [`- Parts: ${range(m.parts, merged.currency)}`] : []),
    ...(m.hours && merged.scope !== 'parts_only' ? [`- Labor: ${m.hours[0]}-${m.hours[1]}h${m.rate ? ` At ${money(m.rate[0], merged.currency)}-${money(m.rate[1], merged.currency)}/h` : ''}`] : []),
    ...m.assumptions.map((a: any) => `- ${a}`),
    '- Excludes Tax And Shop Fees Unless Stated. Prices Change; Verify Before Quoting.',
    '',
    '**Sources**',
    ...m.sources.map((s: any) => (s.url ? `- [${s.name}](${s.url})` : `- ${s.name}`)),
    '',
    'Market pricing only — not a shop quote. This range does not use your invoices, service history, estimates or shop prices. Estimate lines are priced only from shop-verified sources (shop price library, inventory, past invoices, the shop labour rate, or a price the owner types).',
  ];
  return {
    section: out.join('\n'),
    staff: { tool_results: [{ label: 'Online Market Research', status: 'ok', count: m.sources.length }, { label: 'Shop Records', status: 'not_used' }], read_only: true, market: true },
    audit: ['market.research'],
  };
}
