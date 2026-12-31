import type { NavItem } from '../layouts/navigation';
import { canAccessPath, type AccessSnapshot } from './evaluate';

/** Filters the navigation tree down to what the user may view. A group with no
 *  accessible children is dropped. Used by every menu (sidebar, mobile "More"). */
export function filterNavigation(items: NavItem[], access: AccessSnapshot): NavItem[] {
  const out: NavItem[] = [];
  for (const item of items) {
    if (item.children) {
      const children = item.children.filter((c) => (!c.to.endsWith('/whatsapp')||access.fullAccess)&&canAccessPath(access, c.to));
      if (children.length > 0) out.push({ ...item, children });
    } else if (item.to === undefined || canAccessPath(access, item.to)) {
      out.push(item);
    }
  }
  // Merge display groups only after applying the original route permissions.
  function combine(source: string, target: string, label: string, group: string, prefix = '') {
    const from = out.find(i => i.key === source);
    if (!from) return;
    const index = out.findIndex(i => i.key === target);
    const pages = (from.children ?? (from.to ? [{ to: from.to, label: from.label }] : []))
      .map(c => ({ ...c, label: prefix + c.label, group }));
    if (index >= 0) {
      const existing = out[index];
      const base = existing.children ?? (existing.to ? [{ to: existing.to, label: existing.label, end: true }] : []);
      out[index] = { ...existing, label, children: [...base, ...pages] };
    } else {
      out[out.indexOf(from)] = { ...from, key: target, label, children: pages };
      return;
    }
    out.splice(out.indexOf(from), 1);
  }
  combine('production', 'ppc', 'Manufacturing', 'Production (SAP B1)', 'SAP ');
  combine('advcrm', 'crm', 'CRM', 'CRM Workspace', 'Workspace · ');
  const financeIndex = out.findIndex(i => i.key === 'finance');
  if (financeIndex >= 0) out[financeIndex] = { ...out[financeIndex], key: 'accounting', label: 'Accounting' };
  return out;
}

/** First route in the (already filtered) navigation, used to land users who can't see the home page. */
export function firstAccessibleRoute(items: NavItem[], access: AccessSnapshot): string | null {
  const filtered = filterNavigation(items, access);
  for (const item of filtered) {
    if (item.children) return item.children[0].to;
    if (item.to) return item.to;
  }
  return null;
}
