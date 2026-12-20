// "How much now" / "what did we charge last time" turns. Deterministic routing before the planner,
// read-only, no model call: figures come only from this shop's records, each labelled with its source.
// Current price order: saved Price Library > inventory retail > configured labor rate (a rate, not hours).
// Past invoices are dated history, never a current price. Nothing known -> say so and ask.
import { roleAllows, OWNER } from './policy.ts';
import { CAPABILITIES } from './registry.ts';
import { parseVehicle, parseJob, stripInstructions, laborIntent, title, MAKES } from './laborTime.ts';
import { contextVehicle } from './laborTurn.ts';
import { searchLibrary, searchInventory, historyLines } from './priceSources.ts';
import { priceReply } from './priceReply.ts';

const PRICE_RE = /\bhow\s+much\b|\b(price|prices|pricing|cost|costs|quote)\b|\bwhat\s+(do|would|should|will)\s+(we|i|you)\s+charge\b/i;
const NOT_PRICE = /\bhow\s+much\s+(oil|coolant|fluid|torque|time|longer|power|horse\s*power|hp|weight|pressure|psi|freon|refrigerant|boost|play|room|lift)\b|\bdoes\s+it\s+(hold|take|weigh)\b/i;
const HISTORY_RE = /\b(last\s+time|did\s+we\s+(charge|bill)|we\s+charged|charged\s+(before|previously|last)|previous(ly)?|in\s+the\s+past|price\s+history|historical|what\s+did\s+\w+\s+(charge|pay|bill))\b/i;
const MONEY_WORD = /\b(charge[ds]?|bill(ed)?|pa(y|id)|price[ds]?|cost)\b/i;
// Questions about documents, balances or shop totals stay with the record tools.
const RECORD_RE = /\b(inv|est|ro)-[a-z0-9]+|\b(invoices?|balance|owe[sd]?|owing|unpaid|overdue|deposit|payroll|revenue|made|collected|expenses?|sales|summary|report)\b/i;
const ESTIMATE_ASK = /\b(create|make|write|build|prepare|start)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:new\s+)?(estimate|quote)\b/i;
const RECORD_MSG = /\b(show|list|find|open|customers?|invoices?|estimates?|orders?|appointments?|balance|unpaid|phone|know|history|records?|work\s+done|done\s+on|last\s+work|what\s+was)\b/i;
const PRICE_STOP = new Set(['price', 'prices', 'pricing', 'cost', 'costs', 'much', 'now', 'today', 'currently', 'current', 'right', 'charge', 'charging', 'bill', 'billed', 'pay', 'paid', 'it', 'is', 'are', 'time', 'previous', 'history', 'historical', 'past', 'go', 'going', 'sell', 'selling', 'retail', 'again', 'these', 'those', 'day', 'typically', 'x', 'qty', 'each', 'per', 'one', 'ones', 'pair', 'like', 'run', 'cust', 'customer']);
const QTY_RE = /\bx\s*(\d{1,2})\b|\bqty\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:x|pcs?|pieces?|sets?|tires?|tyres?|quarts?|litres?|liters?|units?)\b/i;

export function routePrice(messages: any[]): 'current' | 'history' | null {
  const latest = messages.filter((m) => m.role === 'user').at(-1)?.content || ''; const earlierText = messages.filter((m) => m.role === 'user').slice(0, -1).map((m) => String(m.content)).join(String.fromCharCode(10));
const hasRecordContext = parseVehicle(earlierText).used.size > 0 || /\b(invoice|invoices|estimate|estimates|repair\s+order|customer|history|records?|vehicle)\b/i.test(earlierText);
  // An explicit Price Library lookup ("price lib brake") keeps using the Shop Price Library tool.
  if (!latest || RECORD_RE.test(latest) || ESTIMATE_ASK.test(latest) || laborIntent(latest) || NOT_PRICE.test(latest) || /\bprice[\s_]*lib(rary)?\b/i.test(latest)) return null;
  if ((HISTORY_RE.test(latest) && MONEY_WORD.test(latest)) || (hasRecordContext && (/\bhow\s+much\s+did\s+(?:that|it|this)\s+cost\b/i.test(latest) || /\bwhat\s+did\s+(?:that|it|this)\s+cost\b/i.test(latest) || /\bhow\s+much\s+was\s+(?:that|it|this)\b/i.test(latest) || (!priceItems(latest).length && /\b(that|it|this|them|those)\b/i.test(latest))))) return 'history';
  return PRICE_RE.test(latest) ? 'current' : null;
}

// Items named in one message ("front pads and rotors" -> two items; rotors inherit "front").
export function priceItems(text: string, vehicleUsed: Set<string> = new Set()) {
  const t = stripInstructions(text); const vehicle = parseVehicle(t); const used = new Set([...vehicleUsed, ...vehicle.used]);
  // Drop a trailing vehicle clause ("on a 2027 Benz E63s") so model codes never become item words. // Vehicle-first: the vehicle is parsed out before the item is taken.
  const part = (() => { const part0 = (t.match(/\bfor\s+(?:an?\s+|the\s+|some\s+|new\s+)?(.+)$/i)?.[1] || t).replace(new RegExp(`\\s+(?:on|for|in)\\s+(?:an?\\s+|the\\s+|his\\s+|her\\s+|my\\s+|our\\s+|this\\s+|that\\s+)?(?:(?:19|20)\\d\\d\\s+)?(${MAKES.join('|')}|benz)\\b.*$`, 'i'), ''); const part0Vehicle = parseVehicle(part0); const part0HasJob = parseJob(part0, part0Vehicle.used).tokens.some((w) => !PRICE_STOP.has(w)); const forIndex = t.toLowerCase().lastIndexOf(' for '); return part0Vehicle.used.size > 0 && !part0HasJob && forIndex >= 0 ? t.slice(0, forIndex) : part0; })();
    // .replace(new RegExp(`\\s+(?:on|for|in)\\s+(?:an?\\s+|the\\s+|his\\s+|her\\s+|my\\s+|our\\s+|this\\s+|that\\s+)?(?:(?:19|20)\\d\\d|${MAKES.join('|')}|benz)\\b.*$`, 'i'), '');
  let sides: string[] = [];
  return part.split(/\s+(?:and|&|plus)\s+|\+|,/i).map((seg) => {
    const job = parseJob(seg, used);
    const core = job.tokens.filter((w) => !PRICE_STOP.has(w) && !/\d{3,}/.test(w) && !/^(inv|est|ro)-/.test(w));
    if (!core.length) return null;
    if (job.sides.length) sides = job.sides;
    const words = [...sides, ...core];
    return { words, label: title(words.join(' ')) };
  }).filter(Boolean).slice(0, 4) as { words: string[]; label: string }[];
}

// The item comes from the latest message, else from the staff's own earlier non-record messages.
function findItems(messages: any[]) {
  const users = messages.filter((m) => m.role === 'user').map((m) => String(m.content)).slice(-6);
  const vehicleText = users.filter((u, i) => i === users.length - 1 || !RECORD_MSG.test(u)).join(' ');
  const vehicle = parseVehicle(stripInstructions(vehicleText));
  for (let i = users.length - 1; i >= 0; i--) {
    if (i < users.length - 1 && RECORD_MSG.test(users[i])) continue; if (i < users.length - 1 && !parseJob(users[i], vehicle.used).tokens.some((w) => !PRICE_STOP.has(w))) continue;
    const items = priceItems(users[i], vehicle.used);
    if (items.length) return { items, vehicle, fromEarlier: i < users.length - 1 };
  }
  return { items: [], vehicle, fromEarlier: false };
}

const safe = async (p: Promise<any[]>) => { try { const v = await p; return { status: v.length ? 'ok' : 'no_results', rows: v }; } catch (e: any) { console.error('price source failed', e?.name); return { status: 'unavailable', rows: [] as any[] }; } };

export async function priceTurn(ctx: any, messages: any[], mode: 'current' | 'history') {
  if (!roleAllows(ctx.scope.role, CAPABILITIES['price_library.search'])) {
    return { reply: 'Pricing Is Not Available For Your Role.', staff: { tool_results: [{ label: 'Pricing', status: 'forbidden_role' }], read_only: true }, audit: [] };
  }
  const { items, vehicle: parsed, fromEarlier } = findItems(messages);
  let vehicle = parsed, vehicleFrom = '';
  if (!vehicle.complete) { const cv = await contextVehicle(ctx); const p = cv && parseVehicle(cv.text); if (p?.complete) { vehicle = p; vehicleFrom = cv!.from; } }
  if (!items.length) {
    return { reply: 'Which Part Or Service Should I Price? Name It (E.g. "Front Brake Pads On A 2015 Honda Civic") And I\'ll Check Your Saved Prices. Nothing Is Guessed.',
      staff: { tool_results: [{ label: 'Shop Price Library', module: 'Price Library', status: 'needs_input' }], read_only: true }, audit: [] };
  }
  const latest = messages.filter((m) => m.role === 'user').at(-1)?.content || ''; const earlierText = messages.filter((m) => m.role === 'user').slice(0, -1).map((m) => String(m.content)).join(String.fromCharCode(10)); const earlierText = messages.filter((m) => m.role === 'user').slice(0, -1).map((m) => String(m.content)).join(String.fromCharCode(10));
const hasRecordContext = parseVehicle(earlierText).used.size > 0 || /\b(invoice|invoices|estimate|estimates|repair\s+order|customer|history|records?|vehicle)\b/i.test(earlierText);
  const qm = items.length === 1 ? String(latest).match(QTY_RE) : null;
  const qty = qm ? Number(qm[1] || qm[2] || qm[3]) : null;
  const found = await Promise.all(items.map(async (it) => ({
    ...it,
    library: await safe(searchLibrary(ctx, it.words)),
    inventory: await safe(searchInventory(ctx, it.words)),
    history: await safe(historyLines(ctx, it.words, messages.filter((m) => m.role === 'user').map((m) => m.content).join(' '))),
  })));
  const laborRate = roleAllows(ctx.scope.role, { roles: OWNER }) ? ctx.scope.laborRate : undefined;
  return priceReply({ mode, found, vehicle, vehicleFrom, fromEarlier, qty, laborRate });
}
