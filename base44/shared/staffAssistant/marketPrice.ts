// Online Market Price Range: intent routing and request parsing (pure, no data access).
// This mode never reads shop invoices, history, estimates or prices, and never writes.
import { parseVehicle, parseJob, missingQuestions, stripInstructions, VIN_RE, MAKES } from './laborTime.ts';
import { laborThread } from './laborTurn.ts';
export const MARKET_ASK = 'For An Online Market Price Range';
const EXPLICIT_RE = /\b(online|market)\s+(market\s+)?(price|prices|pricing|cost|costs|rate|rates)\b|\bmarket\s+(price\s+)?range\b|\bgoing\s+rates?\b|\baverage\s+(price|cost)s?\b/i;
const WRITE_RE = /\b(create|make|write|save|draft|build|send|book)\b[^.?!]*\b(estimate|quote|invoice|order|appointment)s?\b/i;
const FOLLOW_UP_BLOCK = /\b(show|list|create|make|write|save|unpaid|invoices?|appointments?|customers?|estimates?|orders?)\b/i;

export function marketIntent(t: string) {
  const s = String(t || '');
  if (WRITE_RE.test(s)) return false;
  // Web research only when asked for by name (or the Market toggle). A plain "how much for X" is a
  // question about THIS shop's prices and goes to the shop price turn, never to the web.
  return EXPLICIT_RE.test(s);
}

const ESTIMATE_RE = /\b(create|make|write|build|prepare|start)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:new\s+)?(estimate|quote)\b/i;
const PRICE_QUESTION = /\b(?:how much|price|cost|pricing|what(?:'s| is) (?:the )?(?:price|cost))\b/i;

export function routeMarket(messages: any[], modeOn = false) {
  const latest = messages.filter((m) => m.role === 'user').at(-1)?.content || '';
  if (WRITE_RE.test(latest)) return false; // an explicit estimate request goes to the confirmed write flow
  if (modeOn || marketIntent(latest)) return true;
  const thread = laborThread(messages, MARKET_ASK);
  if (thread.length > 1 && latest.split(/\s+/).length <= 20 && !FOLLOW_UP_BLOCK.test(latest)) return true;
  // Pricing a job for an estimate: a short follow-up price question in an estimate
  // thread is a market-pricing question too, even when the owner did not repeat
  // "online"/"market" in that message. The market range is reported in the reply;
  // estimate lines are still priced only from shop-verified sources.
  const earlierUsers = messages.filter((m) => m.role === 'user').slice(0, -1);
  const estimateThread = earlierUsers.some((m) => ESTIMATE_RE.test(m.content || ''));
  return estimateThread && PRICE_QUESTION.test(latest) && latest.split(/\s+/).length <= 20 && !FOLLOW_UP_BLOCK.test(latest);
}

const TRIM_RE = /\b(base|lx|ex|ex-l|exl|si|dx|se|le|xle|xse|sport|limited|touring|sx|gt|gts|sl|sv|sr|platinum|lariat|xl|xlt|denali|lt|ls|ltz|premier|rs|ss|sel|titanium|st|laredo|overland|trailhawk|rubicon|sahara|trd|hybrid|awd|4wd|fwd|4x4)\b/i;
const UNSURE_RE = /\b(not\s+sure|unsure|unknown|don'?t\s+know|any\s+trim|no\s+idea)\b/i;
const CUR_RE = /\b(cad|usd|eur|gbp|aud)\b|(c\$|ca\$|us\$|£|€)|\b(canadian|us|american|australian)\s+dollars?\b/i;
const CUR_MAP: Record<string, string> = { cad: 'CAD', usd: 'USD', eur: 'EUR', gbp: 'GBP', aud: 'AUD', 'c$': 'CAD', 'ca$': 'CAD', 'us$': 'USD', '£': 'GBP', '€': 'EUR', canadian: 'CAD', us: 'USD', american: 'USD', australian: 'AUD' };
const CA = 'canada|ontario|quebec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island|toronto|ottawa|montreal|vancouver|calgary|edmonton|winnipeg|halifax|hamilton|mississauga|kingston|gatineau|london ontario|quebec city|regina|saskatoon|victoria|windsor|brampton|oshawa|barrie|sudbury';
const US = 'united states|usa|america|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|los angeles|chicago|houston|phoenix|dallas|miami|seattle|denver|boston|atlanta|detroit|buffalo';
const OTHER: [RegExp, string][] = [[/\b(united kingdom|england|scotland|wales|london)\b/i, 'GBP'], [/\b(australia|sydney|melbourne|brisbane|perth)\b/i, 'AUD']];
const CA_RE = new RegExp(`\\b(${CA})\\b`, 'i');
const US_RE = new RegExp(`\\b(${US})\\b`, 'i');
const ABBR_CA = /\b(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE|PEI)\b/; // uppercase only ("on" is a normal word)
const ABBR_US = /\b(US|USA|NY|CA|TX|FL|IL|OH|MI|PA|NJ|WA|GA|NC|AZ|MA)\b/;
const POSTAL_RE = /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i;
const ZIP_RE = /\b\d{5}(-\d{4})?\b/;
const NAMED_RE = /\b(?:in|near|around)\s+([A-Z][A-Za-z.'-]+(?:,?\s+[A-Z][A-Za-z.'-]+){0,2})/;
const BEFORE_CUR_RE = /\b([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)?)\s*,?\s*(?:CAD|USD|EUR|GBP|AUD)\b/;
export function parseCurrency(text: string) {
  const m = String(text || '').match(CUR_RE);
  return m ? CUR_MAP[(m[1] || m[2] || m[3]).toLowerCase()] || '' : '';
}
export function parseLocation(text: string) {
  const t = String(text || '');
  const ca = t.match(CA_RE)?.[1] || t.match(ABBR_CA)?.[1] || t.match(POSTAL_RE)?.[0];
  if (ca) return { found: ca, currency: 'CAD' };
  const us = t.match(US_RE)?.[1] || t.match(ZIP_RE)?.[0];
  if (us) return { found: us, currency: 'USD' };
  for (const [re, cur] of OTHER) { const m = t.match(re); if (m) return { found: m[1], currency: cur }; }
  const named = [t.match(NAMED_RE)?.[1], t.match(BEFORE_CUR_RE)?.[1]].find((x) => x && !MAKES.includes(x.toLowerCase().split(/\s+/)[0]));
  if (named) return { found: named, currency: t.match(ABBR_US) ? 'USD' : '' };
  return { found: '', currency: '' };
}
export function parseScope(text: string): 'parts_and_labor' | 'parts_only' | 'labor_only' | '' {
  const t = String(text || '');
  if (/\b(labou?r\s+only|only\s+(the\s+)?labou?r|just\s+(the\s+)?labou?r|no\s+parts|customer\s+(supplies|brings)\s+parts)\b/i.test(t)) return 'labor_only';
  if (/\b(parts?\s+only|only\s+(the\s+)?parts?|just\s+(the\s+)?parts?|no\s+labou?r|diy)\b/i.test(t)) return 'parts_only';
  if (/\bparts\s*(and|&|\+|with|plus)\s*labou?r\b|\blabou?r\s*(and|&|\+|with|plus)\s*parts\b|\b(both|all)[\s-]*in|installed|out[\s-]*the[\s-]*door)\b/i.test(t)) return 'parts_and_labor';
  return '';
}
export const SCOPE_LABEL = { parts_and_labor: 'Parts And Labor', parts_only: 'Parts Only', labor_only: 'Labor Only' } as const;

// Words that describe the pricing ask, not the repair; removed before reading the job.
const ASK_WORDS = /\b(online|market|price|prices|pricing|range|cost|costs|quote|average|going|rates?|how|much|does|do|would|will|should|is|are|what|it|in|near|around|parts?|labou?r|and|both|only|just|included|including|installed|all|out|door|diy|not|sure|unsure|unknown|cad|usd|eur|gbp|aud|canadian|american|dollars?)\b/gi;
export function parseMarketRequest(messages: any[]) {
  const thread = laborThread(messages, MARKET_ASK);
  const raw = thread.join('\n');
  const text = stripInstructions(raw);
  const vehicle = parseVehicle(text);
  const loc = parseLocation(raw);
  const trim = vehicle.engine || raw.match(TRIM_RE)?.[1]?.toUpperCase() || (VIN_RE.test(raw) ? 'By VIN' : '') || (UNSURE_RE.test(raw) ? 'Not Specified' : '');
  const scrub = (s: string) => stripInstructions(s).replace(loc.found ? new RegExp(loc.found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : /$^/, ' ')
    .replace(new RegExp(TRIM_RE.source, 'gi'), ' ').replace(POSTAL_RE, ' ').replace(ASK_WORDS, ' ');
  // The repair comes from the first message that names one; follow-ups only add details.
  let job = parseJob(scrub(thread[0] || ''), vehicle.used);
  if (!job.complete) job = parseJob(scrub(text), vehicle.used);
  else if (job.needsSide) job = { ...job, ...pick(parseJob(scrub(text), vehicle.used)) };
  // A follow-up in an estimate thread may name the vehicle or the job only in earlier
  // messages: fall back to the whole user thread before asking the owner again.
  const allUsers = messages.filter((m: any) => m.role === 'user').map((m: any) => m.content).join('\n');
  const resolvedVehicle = vehicle.used ? vehicle : parseVehicle(stripInstructions(allUsers));
  const resolvedJob = job.complete ? job : parseJob(scrub(allUsers), resolvedVehicle.used);
  const currency = parseCurrency(raw) || parseCurrency(allUsers) || loc.currency;
  const location = loc.found || parseLocation(allUsers).found;
  return { vehicle: resolvedVehicle, job: resolvedJob, trim, location, currency, scope: parseScope(raw) || parseScope(allUsers) };
}
const pick = (j: any) => (j.sides.length ? { sides: j.sides, needsSide: false } : {});
export function marketQuestions(req: any) {
  const q = missingQuestions(req.vehicle, req.job);
  if (!req.trim) q.push('Which Trim And Engine? (E.g. EX 2.0L), Or Say "Not Sure".');
  if (!req.location) q.push('Which City Or Region? (E.g. Ottawa, ON) Prices Vary By Location.');
  if (!req.currency) q.push('Which Currency? (E.g. CAD Or USD)');
  if (!req.scope) q.push('Should The Range Include Parts And Labor, Parts Only, Or Labor Only?');
  return q;
}
