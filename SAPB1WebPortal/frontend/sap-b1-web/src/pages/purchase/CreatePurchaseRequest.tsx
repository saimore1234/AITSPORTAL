import {
  DocumentTabs, DocumentHeading,
  ItemGrid,
  Section,
} from "../../components/create/DocumentParts";
import { Field } from "../../components/create/formKit";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  AlertCircle,
  Trash2,
  Search,
  CheckCircle2,
  PartyPopper,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { saveDraft } from "../../components/create/PortalDrafts";
import { newIdempotencyKey } from "../../api/sapCreate";
import { getWarehouses } from "../../api/warehouses";
import ItemPicker from "../../components/purchase/ItemPicker";
import Modal from "../../components/ui/Modal";
import type {
  CreatePurchaseRequestLine,
  CreatePurchaseRequestResult,
  ItemListItem,
  Warehouse,
} from "../../types";

interface LineRow {
  id: number;
  itemCode: string;
  itemName: string;
  quantity: string;
  warehouseCode: string;
  capitalOrRevenue: "Revenue" | "Capital";
  requiredDate: string;
  remarks: string;
}

let nextLineId = 1;

function emptyLine(): LineRow {
  return {
    id: nextLineId++,
    itemCode: "",
    itemName: "",
    quantity: "",
    warehouseCode: "",
    capitalOrRevenue: "Revenue",
    requiredDate: "",
    remarks: "",
  };
}

export default function CreatePurchaseRequest() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [requestKey, rekey] = useState(newIdempotencyKey);
  const [requester, setRequester] = useState(user?.username || "");
  const [requiredDate, setRequiredDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<LineRow[]>([emptyLine()]);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehousesError, setWarehousesError] = useState<string | null>(null);

  const [itemPickerLineId, setItemPickerLineId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreatePurchaseRequestResult | null>(
    null
  );

  const [retry, reload] = useState(0);
  useEffect(() => {
    let live = true;
    setWarehousesError(null);
    getWarehouses()
      .then((list) => {
        if (live) setWarehouses(list);
      })
      .catch(() => {
        if (live)
          setWarehousesError(
            "Could not load warehouses. Your entries are retained."
          );
      });
    return () => {
      live = false;
    };
  }, [retry]);

  function updateLine(id: number, patch: Partial<LineRow>) {
    setLines((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function addLine() {
    setLines((rows) => [...rows, emptyLine()]);
  }

  function removeLine(id: number) {
    setLines((rows) => rows.filter((r) => r.id !== id));
  }

  function handleItemSelect(lineId: number, item: ItemListItem) {
    updateLine(lineId, { itemCode: item.itemCode, itemName: item.itemName });
  }

  function validate(): string | null {
    if (!requiredDate) return "Required Date is required.";
    if (lines.length === 0) return "At least one line is required.";

    const seen = new Set<string>();
    for (const line of lines) {
      if (!line.itemCode)
        return "Every line needs an item — use the search button to pick one.";
      const qty = Number(line.quantity);
      if (!line.quantity || Number.isNaN(qty) || qty <= 0)
        return `Quantity for '${line.itemCode}' must be greater than zero.`;
      if (!line.warehouseCode)
        return `Warehouse is required for item '${line.itemCode}'.`;

      const key = `${line.itemCode.toUpperCase()}::${line.warehouseCode.toUpperCase()}`;
      if (seen.has(key))
        return `Duplicate line: item '${line.itemCode}' in warehouse '${line.warehouseCode}' appears more than once.`;
      seen.add(key);
    }
    return null;
  }

  function resetForm() {
    rekey(newIdempotencyKey());
    setRequester(user?.username || "");
    setRequiredDate("");
    setRemarks("");
    setLines([emptyLine()]);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return; // duplicate-submission guard

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const payloadLines: CreatePurchaseRequestLine[] = lines.map((l) => ({
        itemCode: l.itemCode,
        quantity: Number(l.quantity),
        warehouseCode: l.warehouseCode,
        requiredDate: l.requiredDate || undefined,
        remarks: l.remarks || undefined,
        capitalOrRevenue: l.capitalOrRevenue,
      }));

      const created = await saveDraft(
        "purchase",
        "requests",
        {
          requester: requester || undefined,
          requiredDate,
          remarks: remarks || undefined,
          lines: payloadLines,
        },
        requestKey
      );

      setResult(created);
      toast.show({
        variant: "success",
        title: "Purchase Request created",
        description: `Portal draft #${created.docNum}`,
      });
    } catch (err: any) {
      const message =
        err?.response?.data?.message ||
        err.message ||
        "Failed to create the purchase request.";
      setError(message);
      toast.show({
        variant: "error",
        title: "Purchase Request not created",
        description: message,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="doc-page space-y-3 w-full min-w-0">
      <Link
        to="/purchase/requests"
        className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Purchase Requests
      </Link>

      <div className="card">
        <DocumentHeading
          name="Purchase Request"
          back="/purchase/requests"
          busy={submitting}
        />
        <form
          id="portal-doc"
          onSubmit={handleSubmit}
          className="space-y-5 mt-5"
        >
          {error && (
            <div className="flex items-start gap-2 bg-danger-bg text-danger text-sm rounded-lg px-3.5 py-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              {error}
            </div>
          )}
          {warehousesError && (
            <div className="flex items-start gap-2 bg-danger-bg text-danger text-sm rounded-lg px-3.5 py-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              {warehousesError}
              <button
                type="button"
                className="doc-secondary"
                onClick={() => reload((n) => n + 1)}
              >
                Retry
              </button>
            </div>
          )}

          <DocumentTabs details={<>
<Section title="Document details"><div className="grid">
<Field label="Requester">
                  <input
                    aria-label="Requester"
                    className="input-field"
                    value={requester}
                    onChange={(e) => setRequester(e.target.value)}
                  />
                </Field>
<Field label="Required date" required>
                  <input
                    aria-label="Required date"
                    required
                    className="input-field"
                    type="date"
                    value={requiredDate}
                    onChange={(e) => setRequiredDate(e.target.value)}
                  />
                </Field>
</div></Section>
<ItemGrid
            count={lines.length}
            quantity={Number(
              lines
                .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)
                .toFixed(6)
            )}
            add={addLine}
          >
            <thead className="bg-surface-tertiary text-ink-secondary text-left">
              <tr>
                {[
                  "#",
                  "Item *",
                  "Qty *",
                  "Warehouse *",
                  "Required by",
                  "Type *",
                  "Line remarks",
                  "",
                ].map((t) => (
                  <th className="p-2" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const change = (patch: Partial<LineRow>) =>
                  updateLine(l.id, patch);
                return (
                  <tr
                    key={l.id}
                    data-testid="doc-line"
                    className="border-t border-border align-top"
                  >
                    <td className="p-2 text-ink-tertiary">{i + 1}</td>
                    <td className="p-2 min-w-[14rem]">
                      <button
                        type="button"
                        className="input-field flex items-center justify-between text-left gap-2"
                        aria-label={"Choose item line " + (i + 1)}
                        onClick={() => setItemPickerLineId(l.id)}
                      >
                        <span className="truncate">
                          {l.itemCode || "Search item…"}
                        </span>
                        <Search size={16} />
                      </button>
                      {l.itemName && <small>{l.itemName}</small>}
                    </td>
                    <td className="p-2 w-24">
                      <input
                        className="input-field"
                        aria-label={"Quantity line " + (i + 1)}
                        value={l.quantity}
                        inputMode="decimal"
                        onChange={(e) => change({ quantity: e.target.value })}
                      />
                    </td>
                    <td className="p-2">
                      <select
                        className="input-field"
                        aria-label={"Warehouse line " + (i + 1)}
                        value={l.warehouseCode}
                        onChange={(e) =>
                          change({ warehouseCode: e.target.value })
                        }
                      >
                        <option value="">Select…</option>
                        {warehouses.map((w) => (
                          <option key={w.warehouseCode} value={w.warehouseCode}>
                            {w.warehouseCode} — {w.warehouseName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        className="input-field"
                        aria-label={"Required by line " + (i + 1)}
                        type="date"
                        value={l.requiredDate}
                        onChange={(e) =>
                          change({ requiredDate: e.target.value })
                        }
                      />
                    </td>
                    <td className="p-2">
                      <select
                        className="input-field"
                        aria-label={"Type line " + (i + 1)}
                        value={l.capitalOrRevenue}
                        onChange={(e) =>
                          change({
                            capitalOrRevenue: e.target
                              .value as LineRow["capitalOrRevenue"],
                          })
                        }
                      >
                        <option>Revenue</option>
                        <option>Capital</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        className="input-field"
                        placeholder="Optional"
                        aria-label={"Remarks line " + (i + 1)}
                        value={l.remarks}
                        onChange={(e) => change({ remarks: e.target.value })}
                      />
                    </td>
                    <td className="p-2">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label={"Remove line " + (i + 1)}
                          onClick={() => removeLine(l.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ItemGrid></>} more={
          <Section title="Remarks">
            <textarea
              className="input-field min-h-[7rem]"
              aria-label="Remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Notes for this request"
            />
          </Section>} />
        </form>
      </div>

      <ItemPicker
        open={itemPickerLineId !== null}
        onClose={() => setItemPickerLineId(null)}
        onSelect={(item) => {
          if (itemPickerLineId !== null)
            handleItemSelect(itemPickerLineId, item);
        }}
      />

      <Modal
        open={result !== null}
        onClose={() => {}}
        variant="sheet"
        labelledBy="pr-success-label"
      >
        {result && (
          <div className="p-6 text-center">
            <div className="h-14 w-14 rounded-full bg-success-bg text-success flex items-center justify-center mx-auto mb-4">
              <PartyPopper className="h-6 w-6" />
            </div>
            <h2
              id="pr-success-label"
              className="text-lg font-semibold text-ink-primary mb-1"
            >
              Purchase Request Created
            </h2>
            <p className="text-ink-secondary text-sm mb-5">
              Saved in the portal.
            </p>

            <div className="rounded-xl border border-border divide-y divide-border text-sm text-left mb-6">
              <Row label="Purchase Request #" value={`#${result.docNum}`} />
              <Row label="Portal draft ID" value={String(result.docEntry)} />
              <Row label="Company" value={result.company} />
              <Row
                label="Status"
                value={
                  <span className="inline-flex items-center gap-1 text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {result.status}
                  </span>
                }
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                className="btn-secondary flex-1"
                onClick={() => {
                  const entry = result.docEntry;
                  setResult(null);
                  navigate(`/purchase/requests?portalDraft=${entry}`);
                }}
              >
                View Purchase Request
              </button>
              <button
                className="btn-primary flex-1"
                onClick={() => {
                  setResult(null);
                  resetForm();
                }}
              >
                Create Another
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5">
      <span className="text-ink-tertiary">{label}</span>
      <span className="font-medium text-ink-primary">{value}</span>
    </div>
  );
}
