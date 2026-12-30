import {useCrmFields} from './CrmFields'
import {portalSection} from './crmFormLayout'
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

export type Draft = { kind: string; row?: Row; leadFor?: Row; seed?: Fields };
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
/** Which existing records a new record can be copied from (anything not listed copies from its own kind). */
const COPY_FROM: Record<string, string[]> = {
  opportunity: ["lead", "prospect", "opportunity"], lead: ["prospect", "lead"], prospect: ["lead", "prospect"],
  customer: ["lead", "prospect", "opportunity", "customer"], contract: ["customer", "contract"],
  appointment: ["opportunity", "lead", "appointment"], communication: ["lead", "opportunity", "communication"],
};
const NO_COPY = ["closeDate", "response", "followUp", "date", "start", "end", "startTime", "endTime", "lastContact"];

export default function Editor({
  draft,
  data,
  close,
  saved,
  readOnly,
  canLookup, practice, createMenu,
}: {
  draft: Draft;
  data: Data;
  close: () => void;
  saved: (kind: string, id?:number) => void;
  readOnly: boolean;
  createMenu?:React.ReactNode; canLookup: boolean; practice?:(values:Fields)=>void;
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
  const [copyOpen, showCopy] = useState(false), [copied, setCopied] = useState("");
  const [leadTab, setLeadTab] = useState("Details");
  const sources = (COPY_FROM[kind] ?? (settings || !form.states ? [] : [kind])).filter((k) => data.forms[k]);
  const sourceRows = data.rows.filter((r) => sources.includes(r.kind) && r.id !== row?.id);
  function copyFrom(id: string) {
    const src = data.rows.find((r) => String(r.id) === id);
    if (!src) return;
    const keys = form.fields.split(" ").map((f) => f.replace("!", ""));
    const out: Fields = { ...(form.states ? { status: form.states.split("|")[0] } : {}) };
    for (const k of keys) if (src.fields[k] && !NO_COPY.includes(k)) out[k] = src.fields[k];
    out.name = src.kind === kind ? (src.fields.name || "") + " (copy)" : src.fields.name || "";
    if (keys.includes(src.kind)) out[src.kind] = String(src.id);
    if (src.kind === "lead" || src.kind === "prospect") { if (!out.organization && src.fields.organization && keys.includes("organization")) out.organization = src.fields.organization; }
    set({ ...values, ...out });
    setCopied(names[src.kind] + " #" + src.id + " · " + (src.fields.name || ""));
    showCopy(false);
  }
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
  const bridge=useCrmFields(kind,row,values,data,change,!!practice,busy||readOnly)
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || readOnly || bridge.loading) return;
    const leadIssues=bridge.unifiedIssues();
    if(leadIssues.length){setLeadTab("Details");err(leadIssues.join(" "));return}
    if (bridge.send && !window.confirm('Save in the portal and send this CRM document to '+bridge.destination+'?'))return;
    if (
      values.response &&
      Date.parse(values.response) + 60000 <
        Date.parse(row?.createdAt || new Date().toISOString())
    )
      return err("First response must be after creation.");
    setBusy(true);
    err("");
    try {
      const body = { kind, revision: row?.revision || 0, fields: bridge.fields, destination:bridge.destination, remotePayload:bridge.payload };
      if(practice){practice(values);saved(kind);return}
      const result=row?await apiClient.put('/crm/'+row.id,body):await apiClient.post('/crm',body)
      if(result.data.sync)bridge.notify(result.data.sync)
      await bridge.upload(result.data.id)
      saved(kind,row?undefined:result.data.id)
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
      onChange: (e: { target: { value: string } }) => bridge.changePortal(k, e.target.value),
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
                      {r.fields.name} {k==="stage" && r.fields.probability ? "· "+r.fields.probability+"%" : ""} · #{r.id}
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
            autoComplete="off"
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
      className={["lead", "opportunity", "customer", "contract", "appointment", "newsletter", "communication"].includes(kind) ? "crm-form-editor" + (kind === "lead" ? " crm-lead-editor" : "") : undefined}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label={names[kind]}
    >
      <form onSubmit={submit} autoComplete="off">
        <header>
          <h2>
            {practice?"Practice · ":""}{readOnly ? "View" : row ? "Edit" : "New"} {names[kind]}
          </h2>
          <div className="doc-tools">
          {!readOnly && !row && sources.length>0 && <button type="button" className="doc-secondary" aria-expanded={copyOpen} onClick={()=>showCopy(!copyOpen)}>Copy From ▾</button>}
          {!row && !readOnly && <button type="button" className="doc-secondary" disabled title="Save this record first, then use Copy To to create the next document from it">Copy To ▾</button>}
          {!busy && (!row || values===row.fields) && createMenu}
          {!readOnly&&<button type="submit" className="doc-primary" disabled={busy||bridge.loading}>{busy?"Saving…":bridge.loading?"Loading…":bridge.send?"Save & sync":"Save"}</button>}
          <button className="doc-secondary"
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X size={16} />
          </button></div>
        </header>
        {copied && <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800" data-testid="copy-banner">Copied from {copied}. Review the fields before saving.</p>}
        {copyOpen && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3"><strong>Copy From</strong>
          <select aria-label="Copy from record" className="max-w-md" defaultValue="" onChange={(ev)=>ev.target.value&&copyFrom(ev.target.value)}><option value="">Select {sources.map(k=>names[k]).join(" / ")}</option>{sourceRows.map(r=><option key={r.id} value={r.id}>{names[r.kind]} #{r.id} · {r.fields.name}</option>)}</select>
          <small>Fills this form from the record you pick; dates and status start fresh.</small></div>}
        {kind==="opportunity" && !bridge.unifiedReady && <div className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap justify-between gap-3"><strong>Closing probability · {values.probability||0}%</strong>
          <span>Weighted value · {((Number(values.value)||0)*(Number(values.probability)||0)/100).toLocaleString("en-IN",{maximumFractionDigits:2})}</span></div>
          <progress aria-label="Closing probability" className="w-full accent-blue-600" value={Number(values.probability)||0} max={100}/>
          <div className="flex flex-wrap gap-2">{data.rows.filter(s=>s.kind==="stage").map(s=><button key={s.id} type="button" disabled={readOnly||busy} aria-pressed={values.stage===String(s.id)} className={values.stage===String(s.id)?"btn-primary":"btn-secondary"} onClick={()=>change("stage",String(s.id))}>{s.fields.name} · {s.fields.probability||0}%</button>)}</div>
        </div>}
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
                      await apiClient.get("/crm/customers", {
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
        {draft.leadFor && <p>After saving this lead, review and save the link on opportunity #{draft.leadFor.id}.</p>}
        {row && !practice && !bridge.unifiedReady && ["opportunity","customer"].includes(kind) && <details open className="rounded-xl border border-border p-3">
          <summary>Relationship map · {names[kind]} #{row.id}</summary>
          <div className="mt-2 flex flex-wrap gap-2">
          {data.rows.filter(r=>["lead","opportunity","customer","contract","appointment","communication"].includes(r.kind)&&r.id!==row.id&&(values[r.kind]===String(r.id)||r.fields[kind]===String(row.id))).map(r=><a key={r.id} target="_blank" rel="noreferrer" className="btn-secondary" href={"/crm/"+r.kind+"?record="+r.id}>{values[r.kind]===String(r.id)?"← ":"→ "}{names[r.kind]} #{r.id} · {r.fields.name}</a>)}
          </div>
        </details>}
        <div className="crm-compose">
        {!practice&&bridge.aside}
        <div className="crm-body" style={practice?{gridColumn:'1/-1'}:undefined}>{bridge.tabs}
        {bridge.unifiedReady ? <>
          <div className="crm-switch" role="tablist" aria-label="Document sections">
            {["Details","Activities","Notes","Connections"].map(t=><button key={t} type="button" role="tab" aria-selected={leadTab===t} aria-pressed={leadTab===t} onClick={()=>setLeadTab(t)}>{t}</button>)}
          </div>
          <div hidden={leadTab!=="Details"} onInvalidCapture={()=>setLeadTab("Details")}>
            {bridge.unifiedFields}
            {bridge.trackingKeys.length>0&&<div className="crm-lead-fields">
              {[...new Set(bridge.trackingKeys.map(portalSection))].map(section=><details key={section} open className="crm-lead-portal">
                <summary>{section} · Portal</summary>
                <fieldset disabled={busy||readOnly}>{bridge.trackingKeys.filter(k=>portalSection(k)===section).map(k=>field(k==='name'?'name!':k))}</fieldset>
              </details>)}
            </div>}
          </div>
          <div hidden={leadTab!=="Activities"}>
            <p>Related portal activities</p>
            {row && data.rows.some(r=>["appointment","communication"].includes(r.kind)&&r.fields[kind]===String(row.id))
              ? data.rows.filter(r=>["appointment","communication"].includes(r.kind)&&r.fields[kind]===String(row.id)).map(r=><p key={r.id}><a href={"/crm/"+r.kind+"?record="+r.id} target="_blank" rel="noreferrer">{names[r.kind]} · {r.fields.name}</a></p>)
              : <p>No linked activities.</p>}
          </div>
          <div hidden={leadTab!=="Notes"}><fieldset disabled={busy||readOnly}>{field("notes")}</fieldset></div>
          <div hidden={leadTab!=="Connections"}>
            {row && data.rows.some(r=>r.id!==row.id&&(r.fields[kind]===String(row.id)||values[r.kind]===String(r.id)))
              ? data.rows.filter(r=>r.id!==row.id&&(r.fields[kind]===String(row.id)||values[r.kind]===String(r.id))).map(r=><p key={r.id}><a href={"/crm/"+r.kind+"?record="+r.id} target="_blank" rel="noreferrer">{names[r.kind]||r.kind} · {r.fields.name}</a></p>)
              : <p>No linked portal records.</p>}
          </div>
        </> : <><div hidden={bridge.page!=='Portal'} onInvalidCapture={()=>bridge.tab('Portal')}>
        {["lead", "opportunity", "customer", "contract", "appointment", "newsletter", "communication"].includes(kind) ? (() => {
          const keys = (!settings ? ["name!"] : []).concat(form.states ? ["status!"] : [], form.fields.split(" "), ["notes"]);
          return <div className="crm-lead-fields">{[...new Set(keys.map(portalSection))].map(section =>
            <details key={section} open className="crm-lead-portal"><summary>{section} · Portal</summary>
              <fieldset disabled={busy || readOnly}>{keys.filter(k => portalSection(k) === section).map(field)}</fieldset>
            </details>
          )}</div>;
        })() : <fieldset disabled={busy || readOnly}>
          {(!settings ? ["name!"] : []).concat(form.states ? ["status!"] : [], form.fields.split(" "), ["notes"]).map(field)}
        </fieldset>}</div>{bridge.panel}</>}</div></div>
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

        </footer>
      </form>
    </dialog>
  );
}
