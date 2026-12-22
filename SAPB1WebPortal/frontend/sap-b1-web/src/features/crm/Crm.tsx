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
const url = (k: string) => "/classic-crm/" + k;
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
      .get<Data>("/classic-crm", { signal: ctrl.signal })
      .then((r) => load(r.data))
      .catch((e) => {
        if (!ctrl.signal.aborted) err(failure(e));
      });
    return () => ctrl.abort();
  }, [version]);
  const reload = () => {
    load(undefined);
    err("");
    refresh((v) => v + 1);
  };
  const home = <Link to="/classic-crm">CRM dashboard</Link>;
  if (page && !Object.prototype.hasOwnProperty.call(names, page) && !Object.prototype.hasOwnProperty.call(reports, page))
    return <div className="crm">{home}</div>;
  if (!data)
    return (
      <div className="crm">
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
        columns: visible.map(label),
        lines: list.map((r) =>
          visible.map((k) =>
            ["value", "budget"].includes(k)
              ? fmt(Number(r.fields[k] || 0))
              : display(r, k)
          )
        ),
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
    <div className="crm">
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
              ? "CRM records only • Copy a customer from SAP using New Customer."
              : page === "crmSettings"
              ? "Currency changes display units only. Existing amounts are not converted."
              : isReport
              ? table.note
              : "Company workspace • CRM records only"}
          </p>
        </div>
        <div className="actions">
          <button onClick={reload}>
            <RefreshCw size={15} />
            Refresh
          </button>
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
                <Link to="/classic-crm/sales-analytics">Sales Analytics ↗</Link>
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
                <Link to="/classic-crm/opportunity">View opportunities →</Link>
              </div>
            )}
          </section>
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
          <section>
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
          <section>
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
                  {sorted.slice(offset, offset + 30).map(({ line, r }, i) => (
                    <tr key={i}>
                      {line.map((v, j) => (
                        <td key={j}>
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
                        <td>
                          <div className="actions">
                            {transfer[page] && create && (
                              <button onClick={() => edit(next(r, data))}>
                                {transfer[page][1]}
                              </button>
                            )}
                            {update && (
                              <button
                                onClick={() => edit({ kind: page, row: r })}
                              >
                                Edit
                              </button>
                            )}
                            {remove && (
                              <button
                                onClick={async () => {
                                  if (
                                    !confirm("Archive " + r.fields.name + "?")
                                  )
                                    return;
                                  try {
                                    await apiClient.delete("/classic-crm/" + r.id, {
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
                            )}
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
            {sorted.length > 30 && (
              <footer>
                <button disabled={!offset} onClick={() => move(offset - 30)}>
                  Previous
                </button>
                {offset + 1}–{Math.min(offset + 30, sorted.length)}
                <button
                  disabled={offset + 30 >= sorted.length}
                  onClick={() => move(offset + 30)}
                >
                  Next
                </button>
              </footer>
            )}
          </section>
        </>
      )}
      {draft && (
        <Editor
          draft={draft}
          data={data}
          close={() => edit(undefined)}
          readOnly={!!draft.row && !update}
          canLookup={can("Customers.View")}
          saved={(k) => {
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
