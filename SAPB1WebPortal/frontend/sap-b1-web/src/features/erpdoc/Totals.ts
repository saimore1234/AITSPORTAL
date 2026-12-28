export type TaxRow = { description?: string; rate?: unknown };

export type TotalsInput = { lines: { qty: unknown; rate: unknown; discount?: unknown }[]; docDiscountPct?: unknown; taxes?: TaxRow[]; freight?: unknown };

const n = (v: unknown) => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };
export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Same arithmetic as the Create screens: line = qty × rate × (1 − disc%); document discount on the net; taxes on the discounted net; round to 2 dp. */
export function totals(t: TotalsInput) {
  const gross = t.lines.reduce((s, l) => s + n(l.qty) * n(l.rate), 0);
  const net = t.lines.reduce((s, l) => s + n(l.qty) * n(l.rate) * (1 - n(l.discount) / 100), 0);
  const discount = net * (n(t.docDiscountPct) / 100);
  const taxable = net - discount;
  const taxes = (t.taxes ?? []).map((x) => ({ description: x.description ?? 'Tax', rate: n(x.rate), amount: round2(taxable * n(x.rate) / 100) }));
  const tax = taxes.reduce((s, x) => s + x.amount, 0);
  const freight = n(t.freight);
  const exact = taxable + tax + freight;
  const grand = round2(exact);
  return { gross: round2(gross), lineDiscount: round2(gross - net), net: round2(net), discount: round2(discount), taxes, tax: round2(tax), freight: round2(freight), grand, rounded: Math.round(grand), roundOff: round2(Math.round(grand) - grand), qty: t.lines.reduce((s, l) => s + n(l.qty), 0) };
}

/** Indian GST codes used by the portal tax dropdown ("GST18" → 18). Unknown codes give 0 so nothing is invented. */
export const taxRateOf = (code?: string) => { const m = /(\d+(?:\.\d+)?)/.exec(code ?? ''); return m && /gst|igst|cgst|sgst|vat|tax/i.test(code ?? '') ? Number(m[1]) : 0; };
