import type { GNode, Graph } from '../../api/erp';
export const W = 212, H = 92, GX = 84, GY = 26;

export type Placed = GNode & { level: number; x: number; y: number; children: string[]; hasKids: boolean };

/** Layered left-to-right layout from the real edges (longest path = column, barycentre ordering = row). Pure: unit-tested. */
export function layout(g: Graph, collapsed: Set<string>): { nodes: Placed[]; edges: { from: Placed; to: Placed }[]; width: number; height: number } {
  const ids = new Set(g.nodes.map((n) => n.id));
  const out = new Map<string, string[]>(); const inn = new Map<string, string[]>();
  g.nodes.forEach((n) => { out.set(n.id, []); inn.set(n.id, []); });
  g.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to).forEach((e) => { out.get(e.from)!.push(e.to); inn.get(e.to)!.push(e.from); });
  // hide everything reachable only through a collapsed node
  const hidden = new Set<string>();
  const roots = g.nodes.filter((n) => inn.get(n.id)!.length === 0).map((n) => n.id);
  // Discover rootless components before applying collapse, so hidden branches stay hidden.
  const reachable = (starts: string[], blocked: Set<string>) => {
    const found = new Set<string>();
    const pending = [...starts];
    while (pending.length) {
      const id = pending.pop()!;
      if (found.has(id)) continue;
      found.add(id);
      if (!blocked.has(id)) for (const next of out.get(id)!) pending.push(next);
    }
    return found;
  };
  const covered = reachable(roots, new Set());
  if (covered.size < ids.size) {
    // A back edge closes a cycle. Anchor at its entry, never at a downstream leaf.
    const active = new Set<string>();
    const visit = (id: string) => {
      if (covered.has(id)) return;
      if (active.has(id)) {
        roots.push(id);
        for (const next of reachable([id], new Set())) covered.add(next);
        return;
      }
      active.add(id);
      for (const parent of inn.get(id)!) visit(parent);
      active.delete(id);
    };
    for (const id of ids) visit(id);
  }
  const shown = reachable(roots, collapsed);
  g.nodes.forEach((n) => { if (!shown.has(n.id)) hidden.add(n.id); });
  const vis = g.nodes.filter((n) => !hidden.has(n.id));
  const level = new Map<string, number>();
  
  const depth = (id: string, stack: Set<string>): number => {
    if (level.has(id)) return level.get(id)!;
    if (stack.has(id)) return -1;                                    // defensive: break cycles
    stack.add(id);
    const d = Math.max(-1, ...inn.get(id)!.filter((p) => !hidden.has(p) && !collapsed.has(p)).map((p) => depth(p, stack))) + 1;
    stack.delete(id); level.set(id, d);  return d;
  };
  vis.forEach((n) => depth(n.id, new Set()));
  const cols = new Map<number, GNode[]>();
  vis.forEach((n) => { const l = level.get(n.id)!; cols.set(l, [...(cols.get(l) ?? []), n]); });
  const order = new Map<string, number>();
  [...cols.keys()].sort((a, b) => a - b).forEach((l) => {
    const col = cols.get(l)!;
    col.sort((a, b) => bary(a) - bary(b) || a.number.localeCompare(b.number));
    col.forEach((n, i) => order.set(n.id, i));
    function bary(n: GNode) { const ps = inn.get(n.id)!.filter((p) => order.has(p) && !collapsed.has(p)); return ps.length ? ps.reduce((s, p) => s + order.get(p)!, 0) / ps.length : 1e6; }
  });
  const tallest = Math.max(1, ...[...cols.values()].map((c) => c.length));
  const placed = new Map<string, Placed>();
  cols.forEach((col, l) => col.forEach((n, i) => {
    const offset = ((tallest - col.length) * (H + GY)) / 2;
    placed.set(n.id, { ...n, level: l, x: l * (W + GX), y: offset + i * (H + GY), children: out.get(n.id)!, hasKids: out.get(n.id)!.length > 0 });
  }));
  const nodes = [...placed.values()];
  const edges = g.edges.filter((e) => e.from !== e.to && !collapsed.has(e.from) && placed.has(e.from) && placed.has(e.to)).map((e) => ({ from: placed.get(e.from)!, to: placed.get(e.to)! }));
  const levels = Math.max(0, ...nodes.map((n) => n.level)) + 1;
  return { nodes, edges, width: levels * W + (levels - 1) * GX, height: tallest * H + (tallest - 1) * GY };
}
