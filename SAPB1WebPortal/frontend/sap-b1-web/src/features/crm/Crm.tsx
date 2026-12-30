import PortalSourceList from '../../components/create/PortalSourceList';
import {DocMenu} from '../../components/create/DocMenu';
import {shareFile} from '../../native/files';
import { useState, useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  RefreshCw,
  Plus,
  Download,
  UsersRound,
  BriefcaseBusiness,
  ContactRound,
  CalendarDays,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import {
  names,
  reports,
  groups,
  day,
  title,
  label,
  target,
  type Row,
  type Data,
  type Fields,
} from "./catalog";
import { buckets, report, total, type Table } from "./reports";
import Editor, { failure, type Draft } from "./Editor";
import DashboardCharts from "./DashboardCharts";
import "./crm.css";

async function csv(name: string, t: Table) {
  const lines = [t.columns, ...t.lines]
    .map((row) =>
      row
        .map((value) => {
          let s = String(value ?? "");
          if (/^\s*[=+@-]/.test(s)) s = "'" + s;
          return '"' + s.replace(/"/g, '""') + '"';
        })
        .join(",")
    )
    .join("\r\n");
  const blob = new Blob(["\ufeff", lines], { type: "text/csv;charset=utf-8" });
  if(await shareFile(name+".csv",blob))return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    blob
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const url = (k: string) => "/crm/" + k;
const CRM_PAGE_SIZE = 10;
const styledLists = new Set(["lead", "opportunity", "customer", "contract", "appointment", "newsletter", "communication"]);
const transfer: Record<string, [string, string]> = {
  lead: ["opportunity", "Create opportunity"],
  prospect: ["opportunity", "Create opportunity"],
  opportunity: ["customer", "Create customer"],
  customer: ["contract", "New contract"],
  schedule: ["visit", "Record visit"],
  sms: ["smsLog", "Log delivery"],
};
function next(r: Row, data: Data): Draft {
  const kind = transfer[r.kind][0],
    seed: Fields = { [r.kind]: String(r.id), name: r.fields.name };
  for (const field of data.forms[kind].fields.split(" ")) {
    const k = field.replace("!", "");
    if (r.fields[k] && !["date", "start", "end"].includes(k))
      seed[k] = r.fields[k];
  }
  if (kind === "customer") {
    const parent = data.rows.find(
      (p) => p.id === Number(r.fields.lead || r.fields.prospect)
    );
    if (parent)
      Object.assign(seed, {
        name: parent.fields.organization || parent.fields.name,
        email: parent.fields.email || "",
        phone: parent.fields.phone || "",
      });
  }
  return { kind, seed };
}
/** yyyy-mm-dd hh:mm in local time: sorts correctly as text and is read by the shared table enhancer to show "5 min ago". */
const stamp = (iso: string) => {
  const d = new Date(iso), p = (n: number) => String(n).padStart(2, "0");
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function Crm() {
  const { user } = useAuth(),
    { page = "" } = useParams();
  return <Workspace key={user?.company + "-" + page} page={page} />;
}
function Workspace({ page }: { page: string }) {
  const { can } = useAuth(),
    navigate = useNavigate();
  const [data, load] = useState<Data>(),
    [error, err] = useState(""),
    [version, refresh] = useState(0),
    [draft, edit] = useState<Draft>();
  const [query, search] = useState(""),
    [state, filter] = useState(""),
    [dimension, group] = useState("stage"),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [owner, assign] = useState("");
  const [offset, move] = useState(0),
    [sort, order] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    apiClient
      .get<Data>("/crm", { signal: ctrl.signal })
      .then((r) => load(r.data))
      .catch((e) => {
        if (!ctrl.signal.aborted) err(failure(e));
      });
    return () => ctrl.abort();
  }, [version]);
  const [testing,test]=useState(false)
  const record=new URLSearchParams(window.location.search).get("record")
  useEffect(()=>{
    if(!record)return
    const row=data?.rows.find(r=>r.kind===page&&String(r.id)===record)
    if(row){edit({kind:page,row});window.history.replaceState(window.history.state,"",window.location.pathname)}
  },[page,record,data])
  const reload = () => {
    load(undefined);
    err("");
    refresh((v) => v + 1);
  };
  const home = <Link to="/crm">CRM dashboard</Link>;
  if (page && !Object.prototype.hasOwnProperty.call(names, page) && !Object.prototype.hasOwnProperty.call(reports, page))
    return <div className={styledLists.has(page) ? "crm crm-record-list" : "crm"}>{home}</div>;
  if (!data)
    return (
      <div className={styledLists.has(page) ? "crm crm-record-list" : "crm"}>
        <section>
          {error || "Loading CRM…"}{" "}
          {error && <button onClick={reload}>Retry</button>}
        </section>
      </div>
    );
  const { rows, forms } = data,
    form = forms[page],
    isReport = !!reports[page];
  const create = can("CRM.Create"),
    update = can("CRM.Edit"),
    remove = can("CRM.Delete");
  const fmt = (n: number) =>
    n.toLocaleString("en-IN", {
      style: "currency",
      currency:
        rows.find((r) => r.kind === "crmSettings")?.fields.currency || "INR",
      maximumFractionDigits: 2,
    });
  const index = new Map(rows.map((r) => [String(r.id), r.fields.name]));
  const display = (r: Row, k: string) =>
    names[target(k)] ? index.get(r.fields[k]) || "" : r.fields[k] || "";
  const records = rows.filter((r) => r.kind === page);
  const singleton = page.endsWith("Settings") && records[0];
  const selected = rows.filter((r) => {
    const when =
      page === "daily-follow-up"
        ? (
            r.fields.followUp ||
            r.fields.startTime ||
            r.fields.date ||
            ""
          ).slice(0, 10)
        : day(new Date(r.createdAt));
    return (
      (!from || when >= from) &&
      (!to || when <= to) &&
      (!owner || r.fields.owner === owner) &&
      (!state || r.fields.status === state)
    );
  });
  const contains = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const list = selected.filter(
    (r) =>
      r.kind === page &&
      contains(
        [r.id, ...Object.keys(r.fields).map((k) => display(r, k))].join(" ")
      )
  );
  const keys = form
    ? [
        "name",
        ...(form.states ? ["status"] : []),
        ...form.fields.replace(/!/g, "").split(" "),
      ]
    : [];
  const visible = keys.slice(0, 6);
  const table: Table = isReport
    ? report(page, selected, rows, dimension, fmt)
    : {
        note: "",
        columns: [...visible.map(label), ...(form ? ["Created"] : [])],
        lines: list.map((r) => [
          ...visible.map((k) =>
            ["value", "budget"].includes(k)
              ? fmt(Number(r.fields[k] || 0))
              : display(r, k)
          ),
          ...(form ? [stamp(r.createdAt)] : []),
        ]),
      };
  const sorted = table.lines
    .map((line, i) => ({ line, r: list[i] }))
    .filter((x) => !isReport || contains(x.line.join(" ")));
  if (sort)
    sorted.sort((a, b) => {
      const col = Math.abs(sort) - 1;
      return (
        Math.sign(sort) *
        String(a.line[col] ?? "").localeCompare(
          String(b.line[col] ?? ""),
          undefined,
          { numeric: true }
        )
      );
    });
  const won = selected.filter(
    (r) => r.kind === "opportunity" && r.fields.status === "Won"
  );
  const territories = buckets(won, (r) => display(r, "territory"))
    .map(([k, g]) => ({ k, value: total(g) }))
    .sort((a, b) => b.value - a.value);
  const count = (k: string, s?: string) =>
    rows.filter((r) => r.kind === k && (!s || r.fields.status === s)).length;
  const stats = [
    {
      k: "lead",
      text: "Open leads",
      value: count("lead", "Open"),
      Icon: UsersRound,
    },
    {
      k: "opportunity",
      text: "Active opportunities",
      value:
        count("opportunity") -
        count("opportunity", "Won") -
        count("opportunity", "Lost"),
      Icon: BriefcaseBusiness,
    },
    {
      k: "customer",
      text: "CRM customers",
      value: count("customer"),
      Icon: ContactRound,
    },
    {
      k: "daily-follow-up",
      text: "Due today",
      value: report("daily-follow-up", rows, rows, "", fmt).lines.filter(
        (l) => l[0] === day()
      ).length,
      Icon: CalendarDays,
    },
  ];
  const dates = (
    <>
      <label>
        {page === "daily-follow-up" ? "Due from" : "Created from"}
        <input
          type="date"
          value={from}
          max={to}
          onChange={(e) => start(e.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={to}
          min={from}
          onChange={(e) => end(e.target.value)}
        />
      </label>
    </>
  );
  function createMenu(r:Row){
    if(!data)return null
    const snapshot=data,quote=r.kind==="opportunity" && can("Sales.Create") && can("CRM.View")
    const lead=r.kind==="opportunity"&&!r.fields.lead&&create
    const target=transfer[r.kind]
    if(!quote&&!lead&&!(create&&target))return null
    return <DocMenu label="Copy To">
      {quote&&<Link to={"/sales/quotations/new?crmOpp="+r.id}>Sales Quotation</Link>}
      {lead&&<button type="button" onClick={()=>edit({kind:"lead",leadFor:update?r:undefined,seed:{name:r.fields.name,owner:r.fields.owner||""}})}>Lead</button>}
      {target&&create&&<button type="button" onClick={()=>edit(next(r,snapshot))}>{names[target[0]]||target[1]}</button>}
    </DocMenu>
  }
  const sourceType: Record<string,string> = {lead:'Lead', opportunity:'Opportunity', prospect:'Prospect', campaign:'Campaign'};
  const sourceDoc = sourceType[page];
  const frame = (content: React.ReactNode) => sourceDoc && !isReport ?
    <PortalSourceList doctype={sourceDoc} module="CRM" search={query}
      portalRows={sorted.slice(offset,offset+CRM_PAGE_SIZE).map(({r})=>({key:String(r.id),number:r.fields.name || '#'+r.id,
        name:r.fields.name, date:r.createdAt, status:r.fields.status, erpName:r.erpName,
        onOpen:()=>edit({kind:page,row:r})}))}
      portalPage={(styledLists.has(page) || sorted.length>CRM_PAGE_SIZE) && <div className="crm-pagination crm-page-controls"><button className="btn-secondary" disabled={!offset} onClick={()=>move(Math.max(0,offset-CRM_PAGE_SIZE))}>Previous portal page</button><button className="btn-secondary" disabled={offset+CRM_PAGE_SIZE>=sorted.length} onClick={()=>move(offset+CRM_PAGE_SIZE)}>Next portal page</button></div>}>
      {content}
    </PortalSourceList> : content;
  const action = page || "lead";
  const manual = [
    "sms",
    "smsLog",
    "emailCampaign",
    "newsletter",
    "smsSettings",
    "emailGroup",
    "communication",
  ].includes(page);
  return (
    <div className={styledLists.has(page) ? "crm crm-record-list" : "crm"}>
      <header className="hero">
        <div>
          <small>
            {page ? (
              <>
                {home} /{" "}
                {isReport
                  ? "Reports"
                  : Object.keys(groups).find((k) => groups[k].includes(page))}
              </>
            ) : (
              "CUSTOMER RELATIONSHIP MANAGEMENT"
            )}
          </small>
          <h1>{page ? title(page) : "CRM Dashboard"}</h1>
          <p>
            {manual
              ? "Manual delivery • Save drafts and log results here. No messages are sent."
              : page === "customer"
              ? "Copy from SAP or create a customer manually."
              : page === "crmSettings"
              ? "Currency changes display units only. Existing amounts are not converted."
              : isReport
              ? table.note
              : "Company workspace • Review AITS Portal delivery in each record"}
          </p>
        </div>
        <div className="actions">
          <button onClick={reload}>
            <RefreshCw size={15} />
            Refresh
          </button>
          {page==="opportunity" && import.meta.env.DEV && <button onClick={()=>test(true)}>Test data</button>}
          {!isReport && !singleton && create && (
            <button className="primary" onClick={() => edit({ kind: action })}>
              <Plus size={16} />
              New {names[action]}
            </button>
          )}
          {page && can("CRM.Export") && (
            <button
              disabled={!sorted.length}
              onClick={() =>
                csv(page, { ...table, lines: sorted.map((x) => x.line) })
              }
            >
              <Download size={15} />
              CSV
            </button>
          )}
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {!page ? (
        <>
          <div className="stats">
            {stats.map(({ k, text, value, Icon }) => (
              <Link key={k} to={url(k)}>
                <Icon size={20} />
                <div>
                  <small>{text}</small>
                  <strong>{value}</strong>
                </div>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
          <section>
            <header>
              <div>
                <h2>Territory Wise Sales</h2>
                <small>Won opportunity value · {fmt(total(won))}</small>
              </div>
              <div className="actions">
                {dates}
                <Link to="/crm/sales-analytics">Sales Analytics ↗</Link>
              </div>
            </header>
            {territories.length ? (
              <div className="bars">
                {territories.map((t) => (
                  <div key={t.k}>
                    <span>{t.k}</span>
                    <div>
                      <i
                        style={{
                          width:
                            (100 * t.value) /
                              Math.max(1, territories[0].value) +
                            "%",
                        }}
                      />
                    </div>
                    <b>{fmt(t.value)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">
                No won opportunities for this period.{" "}
                <Link to="/crm/opportunity">View opportunities →</Link>
              </div>
            )}
          </section>
          <DashboardCharts selected={selected} display={display} fmt={fmt} />
          <h2>Reports &amp; Masters</h2>
          <div className="directory">
            {Object.entries(groups).map(([g, links]) => (
              <section key={g}>
                <h3>{g}</h3>
                {links.map((k) => (
                  <Link key={k} to={url(k)}>
                    {title(k)}
                    <ArrowUpRight size={14} />
                  </Link>
                ))}
              </section>
            ))}
          </div>
        </>
      ) : (
        <>
          <section className="crm-list-filters">
            <div className="actions" onChange={() => move(0)}>
              <label>
                Search
                <input
                  type="search"
                  placeholder="Search records…"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {dates}
              {form?.states && (
                <label>
                  Status
                  <select
                    value={state}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {form.states.split("|").map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
              {(isReport || keys.includes("owner")) && (
                <label>
                  Sales person
                  <select
                    value={owner}
                    onChange={(e) => assign(e.target.value)}
                  >
                    <option value="">All sales people</option>
                    {rows
                      .filter((r) => r.kind === "owner")
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fields.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {page === "custom-sales-funnel" && (
                <label>
                  Group by
                  <select
                    value={dimension}
                    onChange={(e) => group(e.target.value)}
                  >
                    {["stage", "owner", "territory", "campaign"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                onClick={() => {
                  search("");
                  filter("");
                  start("");
                  end("");
                  assign("");
                  move(0);
                  order(0);
                }}
              >
                Clear
              </button>
            </div>
          </section>
          {frame(<section className="crm-list-results">
            <header>
              <h2>
                {title(page)} · {sorted.length}
              </h2>
              {isReport && <small>Based on saved CRM data</small>}
            </header>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {table.columns.map((h, i) => (
                      <th key={i}>
                        <button
                          onClick={() => order(sort === i + 1 ? -sort : i + 1)}
                        >
                          {h}{" "}
                          {Math.abs(sort) === i + 1
                            ? sort > 0
                              ? "↑"
                              : "↓"
                            : ""}
                        </button>
                      </th>
                    ))}
                    {!isReport && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {sorted.slice(offset, offset + CRM_PAGE_SIZE).map(({ line, r }, i) => (
                    <tr key={i}>
                      {line.map((v, j) => (
                        <td key={j} data-label={table.columns[j]}>
                          {!isReport && j === 0 ? (
                            <button
                              className="link"
                              onClick={() => edit({ kind: page, row: r })}
                            >
                              {v}
                            </button>
                          ) : v || v === 0 ? (
                            v
                          ) : (
                            "—"
                          )}
                        </td>
                      ))}
                      {!isReport && (
                        <td data-label="Actions" className="act">
                          <div className="actions doc-row">
                            {createMenu(r)}
                            {(update||remove)&&<DocMenu more>
                            {update && (
                              <button
                                onClick={() => edit({ kind: page, row: r })}
                              >
                                Edit
                              </button>
                            )}
                            {remove && (
                              <button className="doc-danger" onClick={async () => {
                                  if (
                                    !confirm("Archive " + r.fields.name + "?")
                                  )
                                    return;
                                  try {
                                    await apiClient.delete("/crm/" + r.id, {
                                      params: { revision: r.revision },
                                    });
                                    move(0);
                                    reload();
                                  } catch (e) {
                                    err(failure(e));
                                  }
                                }}
                              >
                                Archive
                              </button>
                            )}</DocMenu>}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!sorted.length && (
              <div className="empty">
                No matching records.{" "}
                {isReport
                  ? "Check your filters or add CRM records."
                  : !records.length && create
                  ? "Use New " + names[page] + " to get started."
                  : ""}
              </div>
            )}
            {(styledLists.has(page) || sorted.length > CRM_PAGE_SIZE) && (
              <footer className="crm-pagination" aria-label="Record pagination">
                <span className="crm-page-range">{sorted.length ? offset + 1 : 0} to {Math.min(offset + CRM_PAGE_SIZE, sorted.length)} of {sorted.length} records</span>
                <div className="crm-page-controls">
                  <button aria-label="Previous page" disabled={!offset} onClick={() => move(Math.max(0, offset - CRM_PAGE_SIZE))}><ChevronLeft size={16} /> Previous</button>
                  <span className="crm-page-number">Page {Math.floor(offset / CRM_PAGE_SIZE) + 1} of {Math.max(1, Math.ceil(sorted.length / CRM_PAGE_SIZE))}</span>
                  <button aria-label="Next page" disabled={offset + CRM_PAGE_SIZE >= sorted.length} onClick={() => move(offset + CRM_PAGE_SIZE)}>Next <ChevronRight size={16} /></button>
                </div>
              </footer>
            )}
          </section>)}
        </>
      )}
      {testing && <Practice forms={data.forms} close={()=>test(false)}/>}
      {draft && (
        <Editor key={draft.kind+':'+(draft.row?.id??'new')} createMenu={draft.row ? createMenu(draft.row) : null}
          draft={draft}
          data={data}
          close={() => edit(undefined)}
          readOnly={!!draft.row && !update}
          canLookup={can("Customers.View")}
          saved={(k,id) => {
            if(draft.leadFor && id){
              const source=draft.leadFor
              edit(undefined)
              apiClient.get<Data>("/crm").then(({data:fresh})=>{
                load(fresh)
                const current=fresh.rows.find(r=>r.kind==="opportunity"&&r.id===source.id)
                if(current&&!current.fields.lead)edit({kind:"opportunity",row:{...current,fields:{...current.fields,lead:String(id)}}})
                else err("Lead saved. The original opportunity changed. Check its links.")
              }).catch(()=>err("Lead saved. Refresh and link it on the opportunity."))
              return
            }
            edit(undefined);
            if (k !== page) navigate(url(k));
            else {
              move(0);
              search("");
              filter("");
              assign("");
              start("");
              end("");
              reload();
            }
          }}
        />
      )}
    </div>
  );
}

function Practice({forms,close}:{forms:Data['forms'],close:()=>void}){
 const [rows,change]=useState<Row[]>(()=>{
  const now=new Date().toISOString()
  const row=(id:number,kind:string,fields:Fields):Row=>({id,kind,fields,createdAt:now,modifiedAt:now,modifiedBy:'Training',revision:1})
  return [
   ...['Enquiry','Qualified','Proposal','Negotiation','Won','Lost'].map((name,i)=>row(i+1,'stage',{name,probability:String([10,30,60,85,100,0][i])})),
   row(7,'lead',{name:'TEST · Sunrise Works',status:'Qualified',value:'150000'}),
   row(8,'opportunity',{name:'TEST · Filtration upgrade',lead:'7',value:'150000',stage:'3',probability:'60',status:'Proposal'}),
   row(9,'lead',{name:'TEST · Highfield',status:'Open',value:'90000'})
  ]
 })
 const [draft,edit]=useState<Draft>()
 const data={forms,rows}
 if(draft)return <Editor draft={draft} data={data} close={()=>edit(undefined)} saved={()=>edit(undefined)} readOnly={false} canLookup={false} practice={fields=>{
   const row=draft.row
   if(row)change(rows.map(r=>r.id===row.id?{...r,fields}:r))
   else{const now=new Date().toISOString();change([...rows,{id:rows.length+1,kind:draft.kind,fields,createdAt:now,modifiedAt:now,modifiedBy:'Training',revision:1}])}
 }}/>
 return <dialog ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={close} aria-label="CRM test data"><div className="p-6 space-y-4">
 <button className="btn-secondary float-right" onClick={close}>Close</button><h2>CRM test data</h2>
 <p>Practice only. Closing this panel clears your changes.</p>
 {rows.filter(r=>r.kind!=='stage').map(r=><div key={r.id} className="rounded-xl border border-border p-4">
 <strong>{r.fields.name}</strong><p>{names[r.kind]} · {r.fields.status} · ₹{Number(r.fields.value||0).toLocaleString('en-IN')}</p>
 {r.kind==='lead'?<button className="btn-secondary" onClick={()=>edit(next(r,data))}>Create opportunity</button>:<button className="btn-secondary" onClick={()=>edit({kind:r.kind,row:r})}>Edit stages · {r.fields.probability||0}%</button>}
 </div>)}</div></dialog>
}
