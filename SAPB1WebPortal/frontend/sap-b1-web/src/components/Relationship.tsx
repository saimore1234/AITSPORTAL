import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type { RelatedDocument } from "../types";

type Node = Pick<
  RelatedDocument,
  "docNum" | "docEntry" | "routeSegment" | "documentType" | "isPortalDraft"
> & { status?: string };
type Props = {
  area: "sales" | "purchase";
  root: Node;
  related: RelatedDocument[];
  payments?: { docEntry: number; docNum: number }[];
};
const key = (n: Node & { isPortalDraft?: boolean }) => (n.isPortalDraft ? n.routeSegment + "/draft-" + n.docEntry : n.routeSegment + "/" + n.docEntry);
const levels = [
  "requests",
  "quotations",
  "orders",
  "deliveries",
  "grpo",
  "invoices",
  "credit-memos",
  "payments",
];
export default function Relationship({ area, root, related, payments }: Props) {
  const [expanded, expand] = useState(false);
  const [loaded, set] = useState<Record<string, RelatedDocument[]>>({});
  const [state, status] = useState("");
  const [zoom, scale] = useState(1);
  const [highlight, select] = useState("");
  const id = key(root);
  function withPayments(
    list: RelatedDocument[],
    items?: Props["payments"]
  ): RelatedDocument[] {
    return [
      ...list,
      ...(items ?? []).map((p) => ({
        ...p,
        routeSegment: "payments",
        direction: "Target" as const,
        documentType:
          area === "sales" ? "Incoming payment" : "Outgoing payment",
      })),
    ];
  }
  useEffect(() => {
    if (!expanded) return;
    let live = true;
    const controller = new AbortController();
    async function load() {
      const queue = withPayments(related, payments),
        seen = new Set([id]),
        result: Record<string, RelatedDocument[]> = {};
      let failed = 0;
      status("Tracing connections…");
      while (live && queue.length && seen.size < 60) {
        const item = queue.shift()!,
          k = key(item);
        if (
          item.isPortalDraft ||
          seen.has(k) ||
          !levels.includes(item.routeSegment) ||
          !Number.isInteger(item.docEntry)
        )
          continue;
        seen.add(k);
        try {
          const res = await apiClient.get("/" + area + "/" + k, {
            signal: controller.signal,
          });
          const d = res.data.data;
          const links: RelatedDocument[] =
            d.relatedDocuments ??
            d.appliedInvoices?.map(
              (i: { invoiceDocEntry: number; invoiceDocNum: number }) => ({
                direction: "Base",
                routeSegment: "invoices",
                documentType: area === "sales" ? "A/R Invoice" : "A/P Invoice",
                docEntry: i.invoiceDocEntry,
                docNum: i.invoiceDocNum,
              })
            ) ??
            [];
          result[k] = withPayments(links, d.appliedPayments);
          queue.push(...result[k]);
        } catch {
          failed++;
        }
      }
      if (live) {
        set(result);
        status(
          [
            failed ? failed + " documents unavailable" : "",
            queue.length ? "Limit reached · open a branch to continue" : "",
          ]
            .filter(Boolean)
            .join(" · ")
        );
      }
    }
    void load();
    return () => {
      live = false;
      controller.abort();
    };
  }, [expanded, area, id, related, payments]);
  const nodes = new Map([[id, root]]),
    edges = new Map<string, string[]>();
  for (const [k, links] of Object.entries({
    [id]: withPayments(related, payments),
    ...(expanded ? loaded : {}),
  })) {
    for (const n of links) {
      const v = key(n);
      if (
        !levels.includes(n.routeSegment) ||
        !Number.isInteger(n.docEntry) ||
        v === k
      )
        continue;
      if (!nodes.has(v)) nodes.set(v, n);
      const pair = n.direction === "Base" ? [v, k] : [k, v];
      edges.set(pair.join(">"), pair);
    }
  }
  const columns = [
    ...new Set([...nodes.values()].map((n) => n.routeSegment)),
  ].sort((a, b) => levels.indexOf(a) - levels.indexOf(b));
  const groups = columns.map((c) =>
    [...nodes.values()].filter((n) => n.routeSegment === c)
  );
  const H = Math.max(...groups.map((g) => g.length)) * 116 + 32,
    W = columns.length * 238;
  const coords = new Map<string, number[]>();
  groups.forEach((g, i) =>
    g.forEach((n, j) =>
      coords.set(key(n), [i * 238 + 12, (H - g.length * 116) / 2 + j * 116])
    )
  );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
        <strong className="mr-auto">
          Relationship map · {nodes.size} documents
        </strong>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            set({});
            status("");
            expand(!expanded);
          }}
        >
          {expanded ? "Direct links" : "Trace full chain"}
        </button>
        <button
          className="btn-secondary"
          type="button"
          aria-label="Zoom out"
          onClick={() => scale(Math.max(0.5, zoom - 0.15))}
        >
          −
        </button>
        <button
          className="btn-secondary"
          type="button"
          onClick={() => scale(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          className="btn-secondary"
          type="button"
          aria-label="Zoom in"
          onClick={() => scale(Math.min(1.6, zoom + 0.15))}
        >
          +
        </button>
      </div>
      <div role="status" className="text-xs text-ink-secondary">
        {state ||
          (nodes.size === 1
            ? "No linked documents returned."
            : "Select a document to open it. Hover or focus to highlight its links.")}
      </div>
      <div
        className="mt-3 rounded-xl border border-border overflow-auto max-h-[520px]"
        style={{
          backgroundImage: "radial-gradient(#8294ac40 1px,transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      >
        <div style={{ width: W * zoom, height: H * zoom, overflow: "hidden" }}>
          <div
            style={{
              position: "relative",
              transform: "scale(" + zoom + ")",
              transformOrigin: "top left",
              width: W,
              height: H,
            }}
          >
            <svg width={W} height={H} style={{ position: "absolute" }}>
              {[...edges].map(([k, [a, b]]) => {
                const p = coords.get(a),
                  q = coords.get(b);
                if (!p || !q) return null;
                const x = p[0] + 182,
                  y = p[1] + 44,
                  u = q[0],
                  v = q[1] + 44;
                const color =
                  highlight === a || highlight === b ? "#db931d" : "#6591cc";
                const path =
                  u - x > 65
                    ? "M" +
                      x +
                      " " +
                      y +
                      " h18 V" +
                      (p[1] + 99) +
                      " H" +
                      (u - 18) +
                      " V" +
                      v +
                      " H" +
                      u
                    : "M" +
                      x +
                      " " +
                      y +
                      " C" +
                      (x + 32) +
                      " " +
                      y +
                      " " +
                      (u - 32) +
                      " " +
                      v +
                      " " +
                      u +
                      " " +
                      v;
                return (
                  <g key={k}>
                    <path d={path} fill="none" stroke={color} strokeWidth={2} />
                    <path fill={color} d={"M" + u + " " + v + " l-8 -5 v10z"} />
                  </g>
                );
              })}
            </svg>
            {[...nodes].map(([k, n]) => {
              const [left, top] = coords.get(k)!;
              return (
                <Link
                  key={k}
                  to={n.isPortalDraft ? "/" + area + "/" + n.routeSegment + "?portalDraft=" + n.docEntry : "/" + area + "/" + k}
                  onMouseEnter={() => select(k)}
                  onMouseLeave={() => select("")}
                  onFocus={() => select(k)}
                  onBlur={() => select("")}
                  style={{ left, top, width: 182, height: 88 }}
                  className={
                    "absolute rounded-xl border-2 shadow-sm p-3 bg-surface hover:border-brand-500 " +
                    (k === id ? "border-amber-500" : "border-border")
                  }
                >
                  <div className="text-xs text-ink-secondary truncate">
                    {n.documentType}
                  </div>
                  <strong className="text-brand-600">#{n.docNum}</strong>
                  <div className="text-xs text-ink-secondary truncate">
                    {k === id
                      ? "Selected · " + (root.status ?? area)
                      : n.isPortalDraft
                        ? "Portal draft · not in SAP"
                        : "Open document ↗"}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
