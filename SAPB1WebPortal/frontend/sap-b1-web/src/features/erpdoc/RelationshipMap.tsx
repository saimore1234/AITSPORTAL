import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Expand, List, Minus, Network, Plus, Scan, Shrink } from 'lucide-react';
import type { GNode, Graph } from '../../api/erp';
import { Empty, money } from './ui';

import { layout, W, H } from './relationshipLayout';
export { layout, type Placed } from './relationshipLayout';

const TONE: Record<string, string> = { Submitted: 'ok', Completed: 'ok', Paid: 'ok', Closed: 'ok', Cancelled: 'bad', Overdue: 'bad', Draft: 'draft', 'Portal draft': 'portal' };

export default function RelationshipMap({ graph, title = 'Relationship Map' }: { graph: Graph; title?: string }) {
  const nav = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [view, setView] = useState({ x: 16, y: 16, k: 1 });
  const [full, setFull] = useState(false);
  const [list, setList] = useState(false);
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const L = useMemo(() => layout(graph, collapsed), [graph, collapsed]);

  const fit = () => {
    const el = box.current; if (!el || !L.nodes.length) return;
    const k = Math.min(1.25, Math.max(0.3, Math.min((el.clientWidth - 32) / L.width, (el.clientHeight - 32) / L.height)));
    setView({ k, x: (el.clientWidth - L.width * k) / 2, y: Math.max(12, (el.clientHeight - L.height * k) / 2) });
  };
  useEffect(() => {
    const el = box.current;
    if (!el || list) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [L.width, L.height, full, list, L.nodes.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = () => setFull(!!document.fullscreenElement && document.fullscreenElement === box.current?.parentElement);
    document.addEventListener('fullscreenchange', h); return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  useEffect(() => { if (window.matchMedia('(max-width: 640px)').matches) setList(true); }, []);

  if (!graph.nodes.length) return <Empty title="No related documents">This document is not linked to any other document yet.</Empty>;

  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(2.2, Math.max(0.25, v.k * f)) }));
  const open = (n: GNode) => n.route && nav(n.route);

  return (
    <div className="ed-map" data-full={full || undefined}>
      <div className="ed-map-bar">
        <b><Network size={15} /> {title}</b><small>{graph.nodes.length} documents</small>
        <span className="ed-spacer" />
        <button type="button" className="doc-secondary" onClick={() => { setCollapsed(new Set()); setList(!list); }} aria-pressed={list}>{list ? <><Network size={14} /> Map</> : <><List size={14} /> Timeline</>}</button>
        {!list && <>
          <button type="button" className="doc-secondary" aria-label="Zoom out" onClick={() => zoom(0.8)}><Minus size={14} /></button>
          <button type="button" className="doc-secondary" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus size={14} /></button>
          <button type="button" className="doc-secondary" onClick={fit}><Scan size={14} /> Fit</button>
          <button type="button" className="doc-secondary" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={() => { const p = box.current?.parentElement; if (!p) return; if (document.fullscreenElement) void document.exitFullscreen(); else void p.requestFullscreen?.(); }}>{full ? <Shrink size={14} /> : <Expand size={14} />}</button>
        </>}
      </div>
      {list ? (
        <ol className="ed-map-list">
          {[...L.nodes].sort((a, b) => a.level - b.level || a.number.localeCompare(b.number)).map((n) => (
            <li key={n.id} data-current={n.current || undefined} style={{ marginLeft: Math.min(n.level, 5) * 14 }}>
              <button type="button" onClick={() => open(n)} disabled={!n.route}>
                <b>{n.type}</b> {n.number}<span className="ed-badge" data-tone={TONE[n.status] ?? 'draft'}>{n.status}</span>
                <small>{[n.date?.slice(0, 10), n.party, n.amount != null ? money(n.amount, n.currency) : ''].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <div className="ed-map-view" ref={box} style={full ? undefined : { height: Math.min(520, Math.max(190, L.height * 0.85 + 70)) }}
          onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 0.9); } }}
          onPointerDown={(e) => { if ((e.target as HTMLElement).closest('[data-node]')) return; drag.current = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { const d = drag.current; if (d) setView((v) => ({ ...v, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy })); }}
          onLostPointerCapture={() => { drag.current = null; }} onPointerUp={() => { drag.current = null; }}>
          <svg role="img" aria-label={`${title}: ${graph.nodes.length} linked documents`} width="100%" height="100%">
            <defs><marker id="ed-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor" /></marker></defs>
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {L.edges.map((e, i) => {
                const x1 = e.from.x + W, y1 = e.from.y + H / 2, x2 = e.to.x, y2 = e.to.y + H / 2, mx = (x1 + x2) / 2;
                return <path key={i} className="ed-edge" d={`M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2 - 2} ${y2}`} markerEnd="url(#ed-arrow)" fill="none" />;
              })}
              {L.nodes.map((n) => (
                <g key={n.id} data-node transform={`translate(${n.x} ${n.y})`} className="ed-node" data-current={n.current || undefined} data-origin={n.origin} data-tone={TONE[n.status] ?? 'draft'}>
                  <foreignObject width={W} height={H}>
                    <div className="ed-node-card" role="link" tabIndex={n.route ? 0 : -1} aria-label={`${n.type} ${n.number}, ${n.status}`}
                      onClick={() => open(n)} onKeyDown={(e) => { if (e.key === 'Enter') open(n); }}>
                      <div className="ed-node-t"><span>{n.type}</span><span className="ed-badge" data-tone={TONE[n.status] ?? 'draft'}>{n.status}</span></div>
                      <b>{n.number}</b>
                      <small>{[n.date?.slice(0, 10), n.party].filter(Boolean).join(' · ') || '—'}</small>
                      <small>{n.amount != null ? money(n.amount, n.currency) : ''}{n.outstanding ? ` · due ${money(n.outstanding, n.currency)}` : ''}{n.sync ? ` · ${n.sync}` : ''}</small>
                    </div>
                  </foreignObject>
                  {n.hasKids && (
                    <foreignObject x={W - 18} y={H - 18} width="26" height="26">
                      <button type="button" className="ed-node-toggle" aria-label={collapsed.has(n.id) ? 'Expand' : 'Collapse'} aria-expanded={!collapsed.has(n.id)}
                        onClick={(ev) => { ev.stopPropagation(); setCollapsed((c) => { const x = new Set(c); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x; }); }}>
                        <ChevronRight size={12} style={{ transform: collapsed.has(n.id) ? 'none' : 'rotate(90deg)' }} />
                      </button>
                    </foreignObject>
                  )}
                </g>
              ))}
            </g>
          </svg>
        </div>
      )}
      {graph.notes.length > 0 && <p className="ed-muted ed-map-notes">{graph.notes.join(' ')}</p>}
    </div>
  );
}
