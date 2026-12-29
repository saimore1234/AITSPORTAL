import { DocMenu } from "./DocMenu";
import { documentsCopyableFrom } from "../../api/sapCreate";
import { useAuth } from "../../context/AuthContext";
import { useState, useEffect } from "react";
import { apiClient } from "../../api/client";
import { findDocType } from "../../api/sapCreate";
import { Link, useLocation } from "react-router-dom";
export async function saveDraft(
  area: string,
  kind: string,
  document: unknown,
  requestKey: string
) {
  return (
    await apiClient.post("/portal-documents/" + area, {
      kind,
      document,
      requestKey,
    })
  ).data;
}
type Draft = { id: number; kind: string; payload: string; createdAt: string };
export function PortalDrafts() {
  const { can } = useAuth();
  const { pathname, search } = useLocation();
  const [, area, kind] = pathname.split("/");
  const targets = can(area === "sales" ? "Sales.Create" : "Purchase.Create")
    ? documentsCopyableFrom(area, kind)
    : [];
  const id = Number(new URLSearchParams(search).get("portalDraft"));
  const [rows, set] = useState<Draft[]>([]);
  const [open, toggle] = useState(!!id);
  const [msg, info] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    info("Loading…");
    apiClient
      .get<Draft[]>("/portal-documents/" + area)
      .then((r) => {
        if (live) {
          set(r.data.filter((d) => d.kind === kind));
          info("");
        }
      })
      .catch(() => {
        if (live) info("Could not load portal drafts.");
      });
    return () => {
      live = false;
    };
  }, [area, kind, open]);
  if (
    !/^\/(sales|purchase)\/[a-z-]+$/.test(pathname) ||
    (!findDocType(area, kind) && kind !== "requests")
  )
    return null;
  return (
    <section className="card mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => toggle(!open)}
        >
          {open ? "Hide" : "View"} my portal drafts
        </button>
        {id > 0 && <strong>Portal draft #{id}</strong>}
      </div>
      {open && (
        <div className="mt-3 space-y-2">
          {msg ||
            (!rows.length
              ? "No matching drafts among your latest 100 documents."
              : "")}
          {rows.map((r) => {
            const d = JSON.parse(r.payload);
            return (
              <details
                key={r.id}
                open={r.id === id}
                className="rounded-lg p-3 border border-border"
              >
                <summary>
                  #{r.id} · {d.cardName || d.cardCode || d.requester} ·{" "}
                  {r.createdAt.slice(0, 10)}
                </summary>
                <div className="doc-heading my-2">
                  <span className="doc-status">Draft</span>
                  <Link className="btn-secondary" to={"/"+area+"/draft/"+r.id}>Open document &amp; AITS Portal sync</Link>
                  {targets.length > 0 && (
                    <DocMenu>
                      {targets.map((t) => (
                        <Link
                          key={t.kind}
                          to={
                            "/" +
                            area +
                            "/" +
                            t.kind +
                            "/new?portalFrom=" +
                            r.id
                          }
                        >
                          {t.label}
                        </Link>
                      ))}
                    </DocMenu>
                  )}
                </div>
                {d.portalSourceId && (
                  <Link
                    className="text-brand-600"
                    to={
                      "/" +
                      area +
                      "/" +
                      d.portalSourceKind +
                      "?portalDraft=" +
                      d.portalSourceId
                    }
                  >
                    Source draft #{d.portalSourceId}
                  </Link>
                )}
                <p className="my-2">{d.remarks}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Qty</th>
                        <th>Rate</th>
                        <th>Warehouse</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.lines.map(
                        (
                          l: {
                            itemCode: string;
                            quantity: number;
                            unitPrice?: number;
                            warehouseCode?: string;
                          },
                          i: number
                        ) => (
                          <tr key={i}>
                            <td>{l.itemCode}</td>
                            <td>{l.quantity}</td>
                            <td>{l.unitPrice ?? "—"}</td>
                            <td>{l.warehouseCode}</td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
                {d.crmOpportunityId && (
                  <Link
                    className="text-brand-600"
                    to={"/crm/opportunity?record=" + d.crmOpportunityId}
                  >
                    Source opportunity
                  </Link>
                )}
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
