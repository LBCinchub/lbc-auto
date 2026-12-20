// Text for the price turn. Every figure names its source; history is always dated and marked
// "Not A Current Price"; missing prices are asked for, never invented.
const $ = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;

function currentLines(f: any, qty: number | null) {
  const out: string[] = [];
  for (const r of f.library.rows.filter((x: any) => x.last_unit_cost != null).slice(0, 3)) {
    out.push(r.type === 'labor'
      ? `- ${r.item_name} (Labor): $${r.last_unit_cost} ${r.unit ?? 'each'}${qty ? ` x ${qty} = $${(r.last_unit_cost * qty).toFixed(2)}` : ''}`
      : `- ${r.item_name} (Part): $${r.last_unit_cost} ${r.unit ?? 'each'}${qty ? ` x ${qty} = $${(r.last_unit_cost * qty).toFixed(2)}` : ''}`);
  }
  for (const p of f.inventory.rows.slice(0, 2)) {
    out.push(`- ${p.name}${p.part_number ? ` (${p.part_number})` : ''}: $${p.unit_price ?? p.cost} ${p.unit_of_measure ?? ''}${p.quantity_on_hand != null ? ` - ${p.quantity_on_hand} In Stock` : ''}`);
  }
  return out;
}

const histLine = (h: any) => `- ${h.date || 'Undated'}: ${h.item_name} $${(h.unit_cost ?? h.unit_price ?? 0).toFixed(2)} x ${h.quantity ?? 1} = $${((h.unit_cost ?? h.unit_price ?? 0) * (h.quantity ?? 1)).toFixed(2)} (${h.source})`;

export function priceReply({ mode, found, vehicle, vehicleFrom, fromEarlier, qty, job }: any) {
  const head = mode === 'history' ? 'Past Charges' : 'Current Price';
  const out = [`**${head}: ${found.map((f: any) => f.vehicle || f.title).join(', ')}**`];
  if (fromEarlier) out.push('Item Taken From Your Earlier Message In This Chat.');
  if (vehicleFrom) out.push(`Vehicle From ${vehicleFrom === 'history' ? 'A Previous Message In This Chat' : 'Your Message'}.`);
  const missing: string[] = [];
  for (const f of found) {
    const cur = currentLines(f, qty);
    if (cur.length) out.push(...cur);
    else if (mode === 'current') missing.push(f.vehicle || f.title);
    if (mode === 'history' || (mode === 'current' && !cur.length)) {
      for (const h of f.history.slice(0, 4)) out.push(histLine(h));
      if (f.history.length > 4) out.push('...And More On The Record.');
    }
    if (f.laborRate != null) out.push(`- Shop Labor Rate: $${f.laborRate} Per Hour`);
    if (f.laborHours != null) out.push(`- Book Time: ${f.laborHours} h`);
  }
  if (mode === 'current') {
    if (missing.length) {
      if (missing.length === 1) out.push(`No Current Price For ${missing[0]}. Give A Price (Or A Range) And I Will Use It.`);
      else out.push(`No Current Price For ${missing.join(', ')}. Give A Price (Or A Range) For Each.`);
    }
    out.push('', 'No Supplier Catalog Or Licensed Labor Guide Is Connected, So Supplier Quotes And Book Hours Are Not Included. Saved Prices Are Not Vehicle-Specific; Fitment Not Verified. Market Pricing Is Researched Online And Added To This Same Reply, Labelled As Market Pricing, When A Price Is Needed. Estimate Lines Are Still Priced Only From Shop-Verified Sources.');
    if (job) out.push('', `Tip: To Check A Different Job On ${vehicle || 'The Vehicle'}, Say E.g. "Price For Front Brakes".`);
    if (!found.length) out.push('', 'Tip: Include The Year, Make, Model And Trim For An Exact Price (E.g. 2019 Honda Civic EX 2.0L).');
    if (found.length && !qty && vehicle) out.push('', 'Tip: Add The Quantity If It Is More Than One (E.g. "For Two").');
  }
  if (mode === 'history') out.push('', 'These Are Past Charges, Not Current Prices.');
  return out.join('\n');
}
