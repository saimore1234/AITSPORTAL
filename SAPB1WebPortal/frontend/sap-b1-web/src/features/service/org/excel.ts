/* Excel import/export through exceljs (loaded only when used). */
type Row = Record<string, string | number | boolean | null | undefined>;
async function lib() { return (await import('exceljs')).default; }
function save(buf: ArrayBuffer, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = name; a.click(); URL.revokeObjectURL(a.href); }

export async function exportSheets(file: string, sheets: { name: string; columns: { header: string; key: string; width?: number }[]; rows: Row[] }[]) {
  const X = await lib(); const wb = new X.Workbook(); wb.creator = 'AITS Portal';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31)); ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 22 }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2A5B' } };
    s.rows.forEach((r) => ws.addRow(r)); ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
  }
  save(await wb.xlsx.writeBuffer(), file);
}

/** Reads the first worksheet: row 1 = headers, following rows = data. Empty rows are skipped. */
export async function readSheet(file: File): Promise<Record<string, string>[]> {
  if (file.size > 5_000_000) throw new Error('The file is larger than 5 MB.');
  const X = await lib(); const wb = new X.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0]; if (!ws) throw new Error('The workbook has no worksheet.');
  const heads: string[] = []; ws.getRow(1).eachCell((c, i) => { heads[i] = String(c.text ?? '').trim(); });
  const out: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return; const o: Record<string, string> = {}; let any = false;
    heads.forEach((h, i) => { if (!h) return; const cell = row.getCell(i); const v = cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text ?? ''; if (String(v).trim()) any = true; o[h] = String(v).trim(); });
    if (any) out.push(o);
  });
  return out;
}

export const TEMPLATES: Record<string, { file: string; headers: string[]; sample: string[] }> = {
  employees: { file: 'employees-template.xlsx', headers: ['Employee ID', 'Full Name', 'Company', 'Department Code', 'Designation', 'Reporting Manager ID', 'Email', 'Alternate Email', 'Mobile', 'Alternate Contact', 'Location', 'Employee Type', 'Joining Date', 'Status', 'Remarks'], sample: ['E1001', 'Asha Verma', 'Company name as in the portal', 'ACC', 'Accounts Executive', 'E1000', 'asha@company.com', '', '+91 98765 43210', '', 'Mumbai', 'Executive', '2025-04-01', 'Active', ''] },
  departments: { file: 'departments-template.xlsx', headers: ['Code', 'Name', 'Parent Code', 'Company', 'Email', 'Phone', 'Location', 'Status'], sample: ['ACC', 'Accounts Department', 'HO', 'Company name as in the portal', 'accounts@company.com', '+91 22 5555 0100', 'Mumbai', 'Active'] },
  contacts: { file: 'external-contacts-template.xlsx', headers: ['Company', 'Category', 'Contact Person', 'Designation', 'Email', 'Phone', 'Remarks'], sample: ['Customer company name', 'Account Office', 'Ramesh Pillai', 'Accounts Manager', 'ramesh@client.com', '+91 99000 11111', ''] },
  assignments: { file: 'project-assignments-template.xlsx', headers: ['Project', 'Employee ID', 'Contact Email', 'Role', 'Start Date', 'Notes'], sample: ['Project name or PRJ-0010', 'E1001', '', 'Site Engineer', '2026-01-05', ''] },
};
export async function downloadTemplate(kind: string, roles?: string[], types?: string[]) {
  const t = TEMPLATES[kind]!; const X = await lib(); const wb = new X.Workbook(); const ws = wb.addWorksheet('Data');
  ws.addRow(t.headers).font = { bold: true }; ws.addRow(t.sample); t.headers.forEach((_, i) => { ws.getColumn(i + 1).width = 24; });
  const help = wb.addWorksheet('Instructions'); help.addRows([['Fill one row per record below the header row; delete the sample row before importing.'], ['Company, Department Code and Reporting Manager ID must already exist in the portal (or earlier in the same file for the manager).'],
    ...(types && kind === 'employees' ? [['Employee Type: ' + types.join(', ')]] : []), ...(roles && kind === 'assignments' ? [['Role: ' + roles.join(', ')]] : []), ['Use the dry-run (validate) step first: nothing is saved until you confirm.']]);
  help.getColumn(1).width = 110; save(await wb.xlsx.writeBuffer(), t.file);
}
