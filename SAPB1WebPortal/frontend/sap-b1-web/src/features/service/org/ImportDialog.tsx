import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { org, orgError } from './api';
import { Modal, Notice } from './ui';
import { useOrg } from './ctx';
import { downloadTemplate, readSheet } from './excel';

/** Excel import in two steps: validate every row (nothing saved), then import the valid rows. Rejected rows are listed with the reason. */
export function ImportDialog({ kind, title, onClose }: { kind: 'employees' | 'departments' | 'contacts' | 'assignments'; title: string; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [rows, setRows] = useState<Record<string, string>[]>(); const [check, setCheck] = useState<Awaited<ReturnType<typeof org.import>>>(); const [done, setDone] = useState<string>();
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function pick(file: File) {
    setError(''); setCheck(undefined); setDone(undefined); setBusy(true);
    try { const r = await readSheet(file); if (r.length === 0) throw new Error('The file has no data rows.'); if (r.length > 2000) throw new Error('At most 2000 rows can be imported at once.'); setRows(r); setCheck(await org.import(kind, r, false)); }
    catch (e) { setError(orgError(e)); setRows(undefined); } finally { setBusy(false); }
  }
  async function commit() {
    if (!rows) return; setBusy(true); setError('');
    try { const r = await org.import(kind, rows, true); setDone(`${r.accepted} row(s) imported${r.rejected ? `, ${r.rejected} skipped` : ''}.`); setCheck(r); setRows(undefined); bump(); } catch (e) { setError(orgError(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title={title} wide onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>{check && !done && check.accepted > 0 && <button className="btn btn-primary" disabled={busy} onClick={commit}>{busy ? 'Importing…' : `Import ${check.accepted} valid row(s)`}</button>}</>}>
      <div style={{ gridColumn: '1/-1', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-secondary" onClick={() => downloadTemplate(kind, lk.roles, lk.empTypes)}><FileDown size={14} /> Download template</button>
        <input type="file" accept=".xlsx" aria-label="Excel file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); }} disabled={busy || !!done} />
      </div>
      {error && <Notice>{error}</Notice>}
      {done && <Notice tone="ok">{done}</Notice>}
      {check && !done && <Notice tone={check.rejected ? 'warn' : 'ok'}>{check.accepted} of {check.accepted + check.rejected} row(s) are valid{check.rejected ? `; ${check.rejected} will be skipped.` : '. Nothing has been saved yet.'}</Notice>}
      {check && check.results.some((r) => !r.ok) && <div style={{ gridColumn: '1/-1', maxHeight: 260, overflow: 'auto' }}><table className="org-table"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{check.results.filter((r) => !r.ok).map((r) => <tr key={r.row}><td>{r.row}</td><td>{r.error}</td></tr>)}</tbody></table></div>}
    </Modal>
  );
}
