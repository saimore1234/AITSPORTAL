import { useEffect, useRef, useState, type FormEvent } from "react";
import { X, Search } from "lucide-react";
import { apiClient } from "../../api/client";
import {
  day,
  label,
  names,
  target,
  type Data,
  type Fields,
  type Row,
} from "./catalog";

export type Draft = { kind: string; row?: Row; seed?: Fields };
const options: Record<string, string[]> = {
  currency: ["INR", "USD", "EUR", "GBP", "AED"],
  direction: ["Incoming", "Outgoing"],
  channel: ["Phone", "Email", "Meeting", "SMS", "WhatsApp", "Other"],
  frequency: ["Once", "Weekly", "Monthly", "Quarterly", "Yearly"],
};
const inputType = (k: string) =>
  ["value", "budget", "probability", "inactiveDays"].includes(k)
    ? "number"
    : ["start", "end", "date", "followUp", "lastContact", "closeDate"].includes(
        k
      )
    ? "date"
    : ["startTime", "endTime", "response"].includes(k)
    ? "datetime-local"
    : k === "phone"
    ? "tel"
    : k === "email"
    ? "email"
    : "text";
export const failure = (e: any) =>
  typeof e.response?.data === "string"
    ? e.response.data
    : e.response?.data?.message || e.message || "Unable to save changes.";
export default function Editor({
  draft,
  data,
  close,
  saved,
  readOnly,
  canLookup,
}: {
  draft: Draft;
  data: Data;
  close: () => void;
  saved: (kind: string) => void;
  readOnly: boolean;
  canLookup: boolean;
}) {
  const { kind, row, seed } = draft,
    form = data.forms[kind],
    settings = kind.endsWith("Settings");
  const config = data.rows.find((r) => r.kind === "crmSettings")?.fields;
  const sms = data.rows.find((r) => r.kind === "smsSettings")?.fields;
  const [values, set] = useState<Fields>(
    () =>
      row?.fields || {
        ...(settings ? { name: names[kind] } : {}),
        ...(kind === "crmSettings"
          ? { inactiveDays: "90", currency: "INR" }
          : {}),
        ...(form.states ? { status: form.states.split("|")[0] } : {}),
        ...(form.fields.split(" ").includes("owner") && config?.defaultOwner
          ? { owner: config.defaultOwner }
          : {}),
        ...(kind === "sms" && sms?.prefix ? { phone: sms.prefix } : {}),
        ...seed,
      }
  );
  const [error, err] = useState(""),
    [busy, setBusy] = useState(false);
  const [query, search] = useState(""),
    [matches, results] = useState<{ code: string; name: string }[]>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const change = (k: string, v: string) => {
    const next = { ...values, [k]: v },
      linked = data.rows.find((r) => String(r.id) === v);
    if (k === "stage" && linked?.fields.probability)
      next.probability = linked.fields.probability;
    if (
      (k === "customer" || k === "sms") &&
      kind.startsWith("sms") &&
      linked?.fields.phone
    )
      next.phone = linked.fields.phone;
    set(next);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || readOnly) return;
    if (
      values.response &&
      Date.parse(values.response) + 60000 <
        Date.parse(row?.createdAt || new Date().toISOString())
    )
      return err("First response must be after creation.");
    setBusy(true);
    err("");
    try {
      const body = { kind, revision: row?.revision || 0, fields: values };
      if (row) await apiClient.put("/classic-crm/" + row.id, body);
      else await apiClient.post("/classic-crm", body);
      saved(kind);
    } catch (e) {
      err(failure(e));
      setBusy(false);
    }
  }
  function field(raw: string) {
    const k = raw.replace("!", ""),
      required = raw.endsWith("!"),
      type = inputType(k);
    const props = {
      value: values[k] || "",
      required,
      onChange: (e: { target: { value: string } }) => change(k, e.target.value),
    };
    const list = k === "status" ? form.states.split("|") : options[k];
    const long = [
      "body",
      "address",
      "terms",
      "members",
      "notes",
      "outcome",
      "description",
    ].includes(k);
    return (
      <label key={k} className={long || k === "name" ? "wide" : ""}>
        {k === "name"
          ? (
              {
                lead: "Lead name",
                opportunity: "Opportunity title",
                communication: "Subject",
                appointment: "Subject",
                newsletter: "Subject",
                sms: "Message title",
                smsLog: "Log title",
              } as Fields
            )[kind] || names[kind] + " name"
          : label(k)}
        {required ? " *" : ""}
        {list || names[target(k)] ? (
          <select {...props}>
            <option value="">Select…</option>
            {list
              ? list.map((v) => <option key={v}>{v}</option>)
              : data.rows
                  .filter((r) => r.kind === target(k))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fields.name} · #{r.id}
                    </option>
                  ))}
          </select>
        ) : long ? (
          <textarea
            {...props}
            rows={k === "body" ? 5 : 3}
            maxLength={8000}
            placeholder={k === "members" ? "One email per line" : undefined}
          />
        ) : (
          <input
            {...props}
            type={type}
            maxLength={k === "name" ? 180 : 250}
            min={type === "number" ? (k === "inactiveDays" ? 1 : 0) : undefined}
            max={
              k === "probability"
                ? 100
                : k === "inactiveDays"
                ? 36500
                : undefined
            }
            step={
              type === "number" && k !== "inactiveDays" ? "0.01" : undefined
            }
          />
        )}
      </label>
    );
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label={names[kind]}
    >
      <form onSubmit={submit}>
        <header>
          <h2>
            {readOnly ? "View" : row ? "Edit" : "New"} {names[kind]}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X size={16} />
          </button>
        </header>
        {kind === "customer" && canLookup && !row && (
          <div className="lookup">
            <input
              placeholder="SAP customer name or code"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  err("");
                  results(
                    (
                      await apiClient.get("/classic-crm/customers", {
                        params: { search: query },
                      })
                    ).data
                  );
                } catch (e) {
                  err(failure(e));
                }
              }}
            >
              <Search size={14} />
              Search SAP
            </button>
            {matches && (
              <select
                aria-label="SAP matches"
                value=""
                onChange={(e) => {
                  const item = matches.find((m) => m.code === e.target.value);
                  if (item) set({ ...values, ...item });
                }}
              >
                <option value="">
                  {matches.length
                    ? "Choose customer to copy"
                    : "No matching customers"}
                </option>
                {matches.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.code} · {m.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {kind === "sms" && (
          <p>
            Sender: {sms?.sender || "Not configured"} ·{" "}
            {sms?.provider || "Manual delivery"}
          </p>
        )}
        <fieldset disabled={busy || readOnly}>
          {(!settings ? ["name!"] : [])
            .concat(form.states ? ["status!"] : [], form.fields.split(" "), [
              "notes",
            ])
            .map(field)}
        </fieldset>
        {row && (
          <small>
            #{row.id} · Last updated by {row.modifiedBy} on{" "}
            {new Date(row.modifiedAt).toLocaleString()}
          </small>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            {readOnly ? "Close" : "Cancel"}
          </button>
          {!readOnly && (
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
