import { money } from './ui';
import type { totals as totalsFn } from './Totals';

/** Discount, taxes and grand total block shared by every transaction document. */
export default function DocTotals({ t, currency, outstanding, children }: { t: ReturnType<typeof totalsFn>; currency?: string; outstanding?: number; children?: React.ReactNode }) {
  const m = (x: number) => money(x, currency);
  return (
    <div className="ed-totals">
      {children}
      <dl>
        <div><dt>Total ({t.qty} qty)</dt><dd>{m(t.gross)}</dd></div>
        {t.lineDiscount > 0 && <div><dt>Line discounts</dt><dd>− {m(t.lineDiscount)}</dd></div>}
        <div><dt>Net total</dt><dd>{m(t.net)}</dd></div>
        {t.discount > 0 && <div><dt>Additional discount</dt><dd>− {m(t.discount)}</dd></div>}
        {t.taxes.map((x, i) => <div key={i}><dt>{x.description} ({x.rate}%)</dt><dd>{m(x.amount)}</dd></div>)}
        {t.freight > 0 && <div><dt>Freight</dt><dd>{m(t.freight)}</dd></div>}
        <div className="ed-grand"><dt>Grand total</dt><dd>{m(t.grand)}</dd></div>
        {t.roundOff !== 0 && <div><dt>Rounded total</dt><dd>{m(t.rounded)}</dd></div>}
        {outstanding != null && <div><dt>Outstanding</dt><dd>{m(outstanding)}</dd></div>}
      </dl>
    </div>
  );
}
