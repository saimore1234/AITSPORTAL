import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { apiClient } from "../../api/client";
import {
  label,
  names,
  today,
  type Data,
  type Fields,
  type Row,
} from "./catalog";
export type Draft = { kind: string; row?: Row; seed?: Fields };
const options: Record<string, string[]> = {
  priority: ["Low", "Medium", "High", "Urgent"],
  currency: ["INR", "USD", "EUR", "GBP", "AED"],
  billable: ["Yes", "No"],
};
export const failure = (e: unknown) => {
  const x = e as { response?: { data?: unknown }; message?: string };
  return typeof x.response?.data === "string"
    ? x.response.data
    : x.message || "Unable to complete this action.";
};
export default function Editor({
  data,
  draft,
  username,
  close,
  saved,
  readOnly,
}: {
  data: Data;
  draft: Draft;
  username: string;
  close: () => void;
  saved: (k: string) => void;
  readOnly: boolean;
}) {
  const { row, kind, seed } = draft,
    form = data.forms[kind],
    settings = data.rows.find((r) => r.kind === "settings")?.fields;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const defaults: Record<string, Fields> = {
    settings: {
      name: "Projects Settings",
      currency: "INR",
      priority: "Medium",
      billable: "Yes",
    },
    project: { manager: settings?.manager || username, start: today() },
    task: { priority: settings?.priority || "Medium" },
    update: { date: today(), author: username },
    time: {
      date: today(),
      employee: username,
      billable: settings?.billable || "Yes",
    },
    stock: { date: today() },
  };
  const [f, set] = useState<Fields>(
    () =>
      row?.fields || {
        ...defaults[kind],
        ...(form.states ? { status: form.states.split("|")[0] } : {}),
        ...seed,
      }
  );
  const [error, err] = useState(""),
    [busy, wait] = useState(false);
  function change(k: string, v: string) {
    const next = { ...f, [k]: v };
    if (k === "project" && kind === "time") next.task = "";
    if (k === "status" && kind === "task")
      next.completed = v === "Completed" ? today() : "";
    if (k === "rate") {
      const rate = data.rows.find((r) => String(r.id) === v)?.fields;
      next.cost = rate?.cost || "";
      next.billing = rate?.billing || "";
      if (rate?.employee) next.employee = rate.employee;
    }
    set(next);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || readOnly) return;
    wait(true);
    err("");
    try {
      const body = { kind, fields: f, revision: row?.revision || 0 };
      if (row) await apiClient.put("/classic-projects/" + row.id, body);
      else await apiClient.post("/classic-projects", body);
      saved(kind);
    } catch (e) {
      err(failure(e));
      wait(false);
    }
  }
  function field(raw: string) {
    const k = raw.replace("!", "");
    if (k === "completed" && f.status !== "Completed") return null;
    const required = raw.endsWith("!") || k === "completed";
    const type = [
      "hours",
      "price",
      "budget",
      "quantity",
      "progress",
      "billing",
      "cost",
    ].includes(k)
      ? "number"
      : ["start", "due", "completed", "date"].includes(k)
      ? "date"
      : "text";
    const props = {
      required,
      value: f[k] || "",
      onChange: (e: { target: { value: string } }) => change(k, e.target.value),
    };
    const list = k === "status" ? form.states.split("|") : options[k];
    const long = ["details", "description", "notes", "tasks"].includes(k);
    const choices = names[k]
      ? data.rows.filter(
          (r) =>
            r.kind === k && (k !== "task" || r.fields.project === f.project)
        )
      : [];
    return (
      <label key={k} className={long || k === "name" ? "wide" : ""}>
        {k === "name" ? names[kind] + " title" : label(k)}
        {required ? " *" : ""}
        {list || names[k] ? (
          <select {...props} disabled={k === "template" && !!row}>
            <option value="">Select…</option>
            {list
              ? list.map((v) => <option key={v}>{v}</option>)
              : choices.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fields.name} · #{r.id}
                  </option>
                ))}
          </select>
        ) : long ? (
          <textarea {...props} rows={k === "tasks" ? 6 : 3} maxLength={8000} />
        ) : (
          <input
            {...props}
            type={type}
            maxLength={k === "name" ? 180 : 250}
            step={type === "number" ? "0.01" : undefined}
            min={
              type === "number"
                ? ["hours", "quantity"].includes(k)
                  ? 0.01
                  : 0
                : undefined
            }
            max={k === "progress" ? 100 : k === "hours" ? 24 : undefined}
          />
        )}
        {names[k] && !choices.length && (
          <small>
            {k === "task" && !f.project
              ? "Select a project first."
              : "No " + label(k) + " entries yet."}
          </small>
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
      aria-label={label(kind)}
    >
      <form onSubmit={submit}>
        <header>
          <h2>
            {readOnly ? "View" : row ? "Edit" : "New"} {label(kind)}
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
        {kind === "project" && !row && (
          <small>
            A template creates tasks using this project’s start and due dates.
          </small>
        )}
        {kind === "time" && (
          <small>
            Activity Cost fills the hourly rates. Save as Submitted to include
            the hours in reports.
          </small>
        )}
        <fieldset disabled={busy || readOnly}>
          {[
            ...(kind === "settings" ? [] : ["name!"]),
            ...(form.states ? ["status!"] : []),
            ...form.fields.split(" "),
            "notes",
          ].map(field)}
        </fieldset>
        {row && (
          <small>
            #{row.id} · Updated by {row.modifiedBy} on{" "}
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
