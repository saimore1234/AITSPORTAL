/** Evaluate simple Frappe visibility expressions without executing remote JavaScript.
 * Unknown expressions stay visible so required fields remain accessible.
 */
export function fieldVisible(expression: string | undefined, values: Record<string, unknown>, isNew: boolean): boolean {
  if (!expression?.trim()) return true;
  const raw = expression.trim();
  const truth = (v: unknown) => v !== undefined && v !== null && v !== '' && v !== false && v !== 0 && v !== '0';
  const value = (key: string): unknown => key === '__islocal' ? (isNew ? 1 : 0) :
    key === 'docstatus' ? values[key] ?? 0 : values[key];
  if (!raw.startsWith('eval:')) return /^[A-Za-z_][\w]*$/.test(raw) ? truth(value(raw)) : true;
  function term(input: string): boolean | undefined {
    const s = input.trim();
    const simple = s.match(/^(!?)doc\.([A-Za-z_][\w]*)$/);
    if (simple) return simple[1] ? !truth(value(simple[2])) : truth(value(simple[2]));
    const cmp = s.match(/^doc\.([A-Za-z_][\w]*)\s*(===|!==|==|!=|>=|<=|>|<)\s*(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?)|(true|false))$/);
    if (!cmp) return undefined;
    const a = value(cmp[1]);
    const literal = cmp[3] ?? cmp[4] ?? cmp[5] ?? cmp[6];
    const equal = String(a ?? '') === literal || (cmp[6] !== undefined && truth(a) === (literal === 'true'));
    switch (cmp[2]) {
      case '==' : case '===': return equal;
      case '!=' : case '!==': return !equal;
      case '>': return Number(a) > Number(literal);
      case '<': return Number(a) < Number(literal);
      case '>=': return Number(a) >= Number(literal);
      case '<=': return Number(a) <= Number(literal);
    }
    return undefined;
  }
  const groups = raw.slice(5).split('||').map(g => g.split('&&').map(term));
  if (groups.some(g => g.some(v => v === undefined))) return true;
  return groups.some(g => g.every(Boolean));
}
