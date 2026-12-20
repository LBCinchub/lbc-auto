// Text for the price turn. Every figure names its source; history is always dated and marked
// "Not A Current Price"; missing prices are asked for, never filled in.
const $ = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;

function currentLines(f: any, qty: number | null) {
  const out: string[] = [];
  for (const r of f.library.rows.filter((x: any) => x.last_unit_price > 0).slice(0, 3)) {
    out.push(r.type === 'labor'
      ? `- ${r.item_name} (Labor): ${$(r.last_unit_price)}/Hr · Saved In Your Price Library (Last Used Rate). Hours Not Included.`
      : `- ${r.item_name} (Part): ${$(r.last_unit_price)} Each${qty ? ` · Qty ${qty} = ${$(r.last_unit_price * qty)} Before Tax` : ''} · Saved In Your Price Library (Last Used Price).`);
  }
  for (const p of f.inventory.rows.slice(0, 2)) {
    out.push(`- ${p.name}${p.part_number ? ` (${p.part_number})` : ''}: Retail ${$(p.sale_price)} Each${qty ? ` · Qty ${qty} = ${$(p.sale_price * qty)} Before Tax` : ''} · Inventory Sale Price${p.quantity != null ? `, ${p.quantity} On Hand` : ''}. Your Unit Cost Is Not Shown In Chat.`);
  }
  return out;
}

const histLine = (h: any) => `- ${h.date || 'Undated'} · ${h.invoice_number || 'Invoice'}: ${h.name}${h.type ? ` (${h.type === 'labor' ? 'Labor' : 'Part'})` : ''} ${h.quantity} × ${$(h.unit_price)}${h.type === 'labor' ? '/Hr' : ''}${h.customer_name ? ` · ${h.customer_name}` : ''}${h.vehicle_info ? `, ${h.vehicle_info}` : ''}`;

export function priceReply({ mode, found, vehicle, vehicleFrom, fromEarlier, qty, laborRate }: any) {
  const head = mode === 'history' ? 'Past Charges' : 'Price Check';
  const out = [`**${head}: ${found.map((f: any) => f.label).join(', ')}${vehicle.complete ? ` - ${vehicle.label}` : ''}**`];
  if (fromEarlier) out.push('Item Taken From Your Earlier Message.');
  if (vehicleFrom) out.push(`Vehicle From ${vehicleFrom}.`);
  const missing: string[] = [];
  for (const f of found) {
    const cur = currentLines(f, qty);
    if (found.length > 1) out.push('', `**${f.label}**`);
    if (mode === 'history') {
      out.push('', 'From Your Past Invoices (Historical, Not A Current Price):');
      if (f.history.rows.length) out.push(...f.history.rows.slice(0, 3).map(histLine));
      else out.push(f.history.status === 'unavailable' ? 'Your Past Invoices Could Not Be Checked Right Now.' : 'No Past Invoice In Your Shop Has This Item.');
      if (cur.length) out.push('', 'Current Saved Price (For Comparison):', ...cur);
      continue;
    }
    out.push('', 'Current Saved Prices (Your Shop):');
    if (cur.length) out.push(...cur);
    else {
      out.push(f.library.status === 'unavailable' || f.inventory.status === 'unavailable' ? 'Your Price Library Or Inventory Could Not Be Checked Right Now.' : 'No Saved Price In Your Price Library Or Inventory.');
      missing.push(f.label);
    }
    const h = f.history.rows[0];
    if (h) out.push('', 'History Only (Not A Current Price):', `${histLine(h)} (Charged Then)`);
  }
  if (laborRate !== undefined) out.push('', laborRate != null ? `Shop Labor Rate: ${$(laborRate)}/Hr (Settings). That Is A Rate, Not Hours.` : 'Shop Labor Rate: Not Set In Settings.');
  if (mode === 'current') out.push('Labor Hours: Not Verified Here. Ask "Labor Time For ..." To Check Your Shop History.');
  out.push('', 'No Supplier Catalog Or Licensed Labor Guide Is Connected, So Supplier Quotes And Book Hours Are Not Included. Saved Prices Are Not Vehicle-Specific; Fitment Not Verified. Market Pricing Is Researched Online And Added To This Same Reply, Labelled As Market Pricing, When A Price Is Needed. Estimate Lines Are Still Priced Only From Shop-Verified Sources.');
  const asks: string[] = [];
  if (missing.length) asks.push(`What Price Should I Use For ${missing.join(', ')}? (Or Add It To Your Price Library.) Prices Are Never Guessed.`);
  if (!vehicle.complete && mode === 'current') asks.push('Which Vehicle? Give Year, Make And Model So Fitment And Labor Can Be Checked.');
  if (asks.length) out.push('', '**Need From You**', ...asks.map((a) => `- ${a}`));
  const sum = (k: string) => (found.some((f: any) => f[k].status === 'ok') ? 'ok' : found.some((f: any) => f[k].status === 'unavailable') ? 'unavailable' : 'no_results');
  const job = found.map((f: any) => f.label).join(' And ');
  return {
    reply: out.join('\n'),
    staff: {
      tool_results: [
        { label: 'Shop Price Library', module: 'Price Library', status: sum('library') },
        { label: 'Parts Inventory', module: 'Parts', status: sum('inventory') },
        { label: mode === 'history' ? 'Past Invoices' : 'Past Invoices (History Only)', module: 'Invoices', status: sum('history') },
        { label: 'Supplier Catalog', status: 'not_connected' }, { label: 'Labor Guide', status: 'not_connected' },
      ],
      options: mode === 'current' ? [`Labor Time For ${job}${vehicle.complete ? ` ${vehicle.label}` : ''}`] : [],
      read_only: true,
    },
    audit: ['price_library.search', 'parts.search', 'invoices.history'],
  };
}
