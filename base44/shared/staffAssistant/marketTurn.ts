// Online Market Price Range turn. Researches current public online pricing and returns a clearly
// labelled low-high range with assumptions and sources. It receives NO shop data: no invoices,
// service history, estimates, price library or shop labor rate. It never creates or saves anything.
import { title } from './laborTime.ts';
import { MARKET_ASK, SCOPE_LABEL, parseMarketRequest, marketQuestions } from './marketPrice.ts';
import { withDeadline } from './deadline.ts';

export const MARKET_MS = 45000;
const SYM: Record<string, string> = { CAD: '$', USD: '$', AUD: '$', GBP: '£', EUR: '€' };
const NUM = { type: 'number' };
const SCHEMA = { type: 'object', properties: {
  found: { type: 'boolean' }, currency: { type: 'string' }, low: NUM, high: NUM, parts_low: NUM, parts_high: NUM,
  labor_hours_low: NUM, labor_hours_high: NUM, labor_rate_low: NUM, labor_rate_high: NUM,
  assumptions: { type: 'array', items: { type: 'string' } },
  sources: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string' } } } },
} };

const clean = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[\r\n[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: any, max = 100000) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < max ? v : null);
const pair = (a: any, b: any, max?: number) => { const lo = num(a, max), hi = num(b, max); return lo != null && hi != null && lo <= hi ? [lo, hi] : null; };
const URL_RE = /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s<>()]*)?$/i;

export function sanitizeMarket(r: any, currency: string) {
  if (!r || r.found === false) return null;
  if (String(r.currency || '').toUpperCase() !== currency) return null;
  const total = pair(r.low, r.high);
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s: any) => {
    const url = clean(s?.url, 300);
    const ok = URL_RE.test(url) ? url : '';
    return { name: clean(s?.name, 80) || (ok ? new URL(ok).hostname.replace(/^www\./, '') : ''), url: ok };
  }).filter((s: any) => s.name).slice(0, 6);
  if (!total || !sources.length) return null; // no range without named sources
  return { total, parts: pair(r.parts_low, r.parts_high), hours: pair(r.labor_hours_low, r.labor_hours_high, 200), rate: pair(r.labor_rate_low, r.labor_rate_high, 2000),
    assumptions: (Array.isArray(r.assumptions) ? r.assumptions : []).map((a: any) => clean(a, 160)).filter(Boolean).slice(0, 6), sources };
}

async function research(llm: any, req: any, jobLabel: string) {
  try {
    const r = await withDeadline(llm({
      model: 'gemini_3_flash', add_context_from_internet: true, response_json_schema: SCHEMA,
      prompt: `Research CURRENT publicly available online pricing for this auto repair. Use only what you find online now (repair-cost estimator sites, parts retailers, dealer and repair-shop price pages for the region). You have no access to any shop's own records; do not invent figures.
Repair: ${jobLabel}
Vehicle: ${req.vehicle.label}; Trim/Engine: ${req.trim}
Location: ${req.location}; Currency: ${req.currency}
Range Covers: ${SCOPE_LABEL[req.scope as keyof typeof SCOPE_LABEL]}
Return JSON: found; currency (exactly "${req.currency}"; convert if a source uses another currency and say so in assumptions); low and high for what the range covers; parts_low/parts_high if parts are included; labor_hours_low/high and labor_rate_low/high (per hour, regional) if labor is included; assumptions: up to 6 short items (OEM vs aftermarket parts, what is included, taxes and shop fees excluded unless stated, regional variation); sources: 1-6 pages you actually used, each with name and exact url. Never invent urls. If you cannot find reliable current pricing, return found false.`,
    }), MARKET_MS);
    return sanitizeMarket(r, req.currency);
  } catch (e: any) { console.error('market research failed', e?.code || e?.name); return null; }
}

const money = (n: number, cur: string) => `${SYM[cur] || ''}${Math.round(n).toLocaleString('en-US')}`;
const range = ([a, b]: number[], cur: string) => `${money(a, cur)} - ${money(b, cur)} ${cur}`;

export async function marketTurn(llm: any, messages: any[]) {
  const req = parseMarketRequest(messages);
  const questions = marketQuestions(req);
  if (questions.length) return { reply: `${MARKET_ASK}, I Need:\n${questions.map((q) => `- ${q}`).join('\n')}`, staff: { tool_results: [{ label: 'Online Market Research', status: 'needs_input' }], read_only: true, market: true }, audit: [] };

  const side = req.job.sides.length ? ` (${title(req.job.sides.join(' '))})` : '';
  const jobLabel = `${req.job.label}${side}`;
  const vehicleLabel = [req.vehicle.label, req.trim !== 'Not Specified' && req.trim !== req.vehicle.engine ? req.trim : ''].filter(Boolean).join(' ');
  const scopeLabel = SCOPE_LABEL[req.scope as keyof typeof SCOPE_LABEL];
  const m = await research(llm, req, jobLabel);
  const out = [`**Online Market Price Range: ${jobLabel} - ${vehicleLabel}**`,
    `Online Market Guidance, Not Your Shop Quote. ${title(req.location)} · ${req.currency} · ${scopeLabel}${req.trim === 'Not Specified' ? ' · Trim Not Specified' : ''}.`];
  if (!m) out.push('', 'I Could Not Find Reliable, Sourced Online Pricing For This Right Now. No Range Is Given Rather Than A Guess. Tap Retry Or Add The Trim, Engine Or A Nearby City.');
  else {
    out.push('', '**Estimated Range**', `${range(m.total, req.currency)} (${scopeLabel})`, '', '**Assumptions**');
    if (m.parts && req.scope !== 'labor_only') out.push(`- Parts: ${range(m.parts, req.currency)}`);
    if (m.hours && req.scope !== 'parts_only') out.push(`- Labor: ${m.hours[0]}-${m.hours[1]} h${m.rate ? ` At ${money(m.rate[0], req.currency)}-${money(m.rate[1], req.currency)}/h` : ''}`);
    m.assumptions.forEach((a) => out.push(`- ${a}`));
    out.push('- Excludes Tax And Shop Fees Unless Stated. Prices Change; Verify Before Quoting.');
    out.push('', '**Sources**', ...m.sources.map((s) => (s.url ? `- [${s.name}](${s.url})` : `- ${s.name}`)));
  }
  out.push('', '**Your Shop Quote Is Separate**', 'This Range Does Not Use Your Invoices, Service History, Estimates Or Shop Prices. Nothing Was Created Or Saved. To Build Your Own Quote, Ask "Create An Estimate"; Nothing Is Saved Until You Confirm.');
  return {
    reply: out.join('\n'),
    ...(m ? {} : { retryable: true }),
    staff: { tool_results: [{ label: 'Online Market Research', status: m ? 'ok' : 'unavailable', count: m?.sources.length || 0 }, { label: 'Shop Records', status: 'not_used' }], read_only: true, market: true },
    audit: ['market.research'],
  };
}