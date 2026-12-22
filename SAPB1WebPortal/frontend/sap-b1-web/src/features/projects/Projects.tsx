import {shareFile} from '../../native/files';
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  RefreshCw,
  Plus,
  Download,
  FolderKanban,
  ListChecks,
  Clock3,
  ReceiptText,
  ChevronRight,
} from "lucide-react";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import {
  names,
  reports,
  projectSections,
  url,
  label,
  summary,
  money,
  done,
  overdue,
  today,
  type Row,
  type Data,
  type Table,
} from "./catalog";
import Editor, { failure, type Draft } from "./Editor";
import "../crm/crm.css";
import "./projects.css";

async function download(name: string, t: Table) {
  const csv = [t.columns, ...t.lines]
    .map((line) =>
      line
        .map((v) => {
          let s = String(v ?? "");
          if (/^\s*[=+@-]/.test(s)) s = "'" + s;
          return '"' + s.replace(/"/g, '""') + '"';
        })
        .join(",")
    )
    .join("\r\n");
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  if(await shareFile(name+".csv",blob))return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    blob
  );
  link.download = name + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function Dashboard({ rows, user }: { rows: Row[]; user: string }) {
  const [filter, select] = useState("");
  const open = rows.filter(
    (r) => r.kind === "project" && r.fields.status === "Open"
  );
  const tasks = rows.filter((r) => r.kind === "task");
  const stats = [
    {
      key: "task",
      title: "Task",
      count:
        tasks.filter(
          (r) =>
            r.fields.assignee?.toLowerCase() === user.toLowerCase() &&
            !done(r) &&
            r.fields.status !== "Cancelled"
        ).length + " assigned to me",
      Icon: ListChecks,
    },
    {
      key: "project",
      title: "Project",
      count: open.length + " open",
      Icon: FolderKanban,
    },
    {
      key: "time",
      title: "Timesheet",
      count: rows.filter((r) => r.kind === "time").length + " entries",
      Icon: Clock3,
    },
    {
      key: "billingSummary",
      title: "Project Billing Summary",
      count: "View report",
      Icon: ReceiptText,
    },
  ];
  return (
    <>
      <section>
        <header>
          <h2>Open Projects</h2>
          <select
            aria-label="Filter open projects"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All open projects</option>
            {open.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fields.name}
              </option>
            ))}
          </select>
        </header>
        <div className="project-chart">
          {open
            .filter((p) => !filter || filter === String(p.id))
            .map((p) => {
              const group = tasks.filter(
                (t) =>
                  t.fields.project === String(p.id) &&
                  t.fields.status !== "Cancelled"
              );
              const values = [
                group.filter((t) => overdue(t)).length,
                group.filter(done).length,
                group.length,
              ];
              return (
                <div key={p.id}>
                  <Link to={url("task") + "?project=" + p.id}>
                    {p.fields.name}
                  </Link>
                  <div>
                    {values.map((v, i) => (
                      <div
                        key={i}
                        aria-label={
                          ["Overdue", "Completed", "Total tasks"][i] + " " + v
                        }
                      >
                        <i
                          style={{
                            width: (90 * v) / Math.max(1, group.length) + "%",
                          }}
                        />
                        {v}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
        </div>
        {!open.length && (
          <div className="empty">
            No open projects. <Link to={url("project")}>View projects →</Link>
          </div>
        )}
        <div className="project-key">
          <span>Overdue</span>
          <span>Completed</span>
          <span>Total Tasks</span>
        </div>
      </section>
      <h2>Your Shortcuts</h2>
      <div className="stats">
        {stats.map(({ key, title, count, Icon }) => (
          <Link key={key} to={url(key)}>
            <Icon size={20} />
            <div>
              <b>{title}</b>
              <br />
              <small>{count}</small>
            </div>
            <ChevronRight size={16} />
          </Link>
        ))}
      </div>
      <div className="actions">
        <Link to={url("")}>Dashboard</Link>
        <Link to={url("learn")}>Learn Project Management ↗</Link>
      </div>
      <h2>Reports &amp; Masters</h2>
      <div className="directory">
        {projectSections
          .filter((g) => g.title !== "Help")
          .map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              {g.links.map((l) => (
                <Link key={l.to} to={l.to}>
                  {l.label}
                  <ArrowUpRight size={14} />
                </Link>
              ))}
            </section>
          ))}
      </div>
    </>
  );
}
function Guide() {
  return (
    <section className="project-guide">
      <h2>Learn Project Management</h2>
      <p>
        1. Choose your currency and defaults in{" "}
        <Link to={url("settings")}>Projects Settings</Link>. Changing currency
        relabels amounts without converting them.
      </p>
      <p>
        2. Add a <Link to={url("type")}>Project Type</Link> and an optional{" "}
        <Link to={url("template")}>Project Template</Link>. Enter one task per
        line. Create a <Link to={url("project")}>Project</Link> to copy the
        tasks and set their dates.
      </p>
      <p>
        3. Assign each <Link to={url("task")}>Task</Link> using the portal
        username. Set the completion date when finished. Record progress in{" "}
        <Link to={url("update")}>Project Update</Link>.
      </p>
      <p>
        4. Create an <Link to={url("activity")}>Activity Type</Link> and hourly{" "}
        <Link to={url("rate")}>Activity Cost</Link>. Log hours on a{" "}
        <Link to={url("time")}>Timesheet</Link>. Submitted and billed entries
        appear in reports. Billed is a manual status and creates no invoice.
      </p>
      <p>
        5. Record issues and returns in{" "}
        <Link to={url("stock")}>Stock Movement</Link>. Review net usage by
        warehouse and item in{" "}
        <Link to={url("inventory")}>Project wise Stock Tracking</Link>.
      </p>
    </section>
  );
}
const columns: Record<string, string[]> = {
  project: ["status", "customer", "manager", "start", "due", "budget"],
  task: ["project", "status", "assignee", "priority", "due"],
  time: ["project", "task", "date", "employee", "hours", "status"],
  update: ["project", "date", "author", "progress"],
  stock: ["project", "date", "item", "warehouse", "status", "quantity"],
};
export default function Projects() {
  const { user } = useAuth(),
    { page = "" } = useParams();
  return (
    <Workspace
      key={user?.company + "-" + page}
      page={page}
      user={user?.username || ""}
    />
  );
}
function Workspace({ page, user }: { page: string; user: string }) {
  const { can } = useAuth(),
    navigate = useNavigate();
  const [data, load] = useState<Data>(),
    [error, err] = useState(""),
    [version, refresh] = useState(0),
    [draft, edit] = useState<Draft>();
  const [query, search] = useState(""),
    [status, filter] = useState(""),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [project, choose] = useState(
      () => new URLSearchParams(window.location.search).get("project") || ""
    );
  const [offset, move] = useState(0),
    [sort, order] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    apiClient
      .get<Data>("/classic-projects", { signal: ctrl.signal })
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
  const reset = () => {
    move(0);
    order(0);
    search("");
    filter("");
    start("");
    end("");
    choose("");
  };
  const home = <Link to="/classic-projects">Project Dashboard</Link>;
  if (
    page &&
    page !== "learn" &&
    ![...Object.keys(names), ...Object.keys(reports)].includes(page)
  )
    return home;
  if (!data)
    return (
      <div className="crm">
        <section>
          {error || "Loading projects…"}{" "}
          {error && <button onClick={reload}>Retry</button>}
        </section>
      </div>
    );
  const { rows, forms } = data,
    form = forms[page],
    isReport = !!reports[page],
    settings = rows.find((r) => r.kind === "settings");
  const create = can("Project.Create"),
    update = can("Project.Edit"),
    remove = can("Project.Delete");
  const format = (n: number) => money(n, settings?.fields.currency || "INR");
  const index = new Map(rows.map((r) => [String(r.id), r.fields.name]));
  const lookup = (id: string) => index.get(id) || "";
  const display = (r: Row, k: string) =>
    names[k]
      ? lookup(r.fields[k])
      : ["billing", "cost", "budget"].includes(k) && r.fields[k]
      ? format(+r.fields[k])
      : r.fields[k] || "";
  const hasProject = isReport || form?.fields.includes("project!");
  const dateKey =
    page === "task" || page === "delayed" || page === "project"
      ? "due"
      : isReport || form?.fields.includes("date!")
      ? "date"
      : "";
  const selected = rows.filter((r) => {
    const d = r.fields[dateKey];
    return (
      (!from || d >= from) &&
      (!to || d <= to) &&
      (!hasProject || !project || r.fields.project === project) &&
      (!status || r.fields.status === status)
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
    ? ["name", ...(columns[page] || form.fields.replace(/!/g, "").split(" "))]
    : [];
  const table: Table = isReport
    ? summary(page, selected, lookup, format)
    : {
        note: "",
        columns: keys.map(label),
        lines: list.map((r) => keys.map((k) => display(r, k))),
      };
  const sorted = table.lines
    .map((line, i) => ({ line, r: list[i] }))
    .filter((x) => !isReport || contains(x.line.join(" ")));
  if (sort)
    sorted.sort((a, b) => {
      const col = Math.abs(sort) - 1;
      return (
        Math.sign(sort) *
        String(a.line[col]).localeCompare(String(b.line[col]), undefined, {
          numeric: true,
        })
      );
    });
  const action = page || "project";
  const newEntry = (kind: string, r?: Row) => {
    if (!r)
      return edit({
        kind,
        seed: hasProject && project ? { project } : undefined,
      });
    if (r.kind === "template")
      return edit({ kind: "project", seed: { template: String(r.id) } });
    if (r.kind === "task")
      return edit({
        kind: "time",
        seed: {
          task: String(r.id),
          project: r.fields.project,
          name: r.fields.name,
        },
      });
    edit({
      kind,
      seed: {
        project: String(r.id),
        ...(kind === "task"
          ? { start: r.fields.start, due: r.fields.due }
          : {}),
      },
    });
  };
  return (
    <div className="crm projects">
      <header className="hero">
        <div>
          <small>{page ? home : "PROJECT MANAGEMENT"}</small>
          <h1>{page ? label(page) : "Project Dashboard"}</h1>
          <p>
            {table.note ||
              (page === "stock"
                ? "Record project usage here. SAP inventory is unchanged."
                : page === "settings"
                ? "Currency changes display units only. Existing values are not converted."
                : "Projects, tasks and time tracking • Portal records")}
          </p>
        </div>
        <div className="actions">
          <button onClick={reload}>
            <RefreshCw size={15} />
            Refresh
          </button>
          {(!page || form) && !(page === "settings" && settings) && create && (
            <button className="primary" onClick={() => newEntry(action)}>
              <Plus size={16} />
              New {names[action]}
            </button>
          )}
          {(form || isReport) && can("Project.Export") && (
            <button
              disabled={!sorted.length}
              onClick={() =>
                download(page, { ...table, lines: sorted.map((x) => x.line) })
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
        <Dashboard rows={rows} user={user} />
      ) : page === "learn" ? (
        <Guide />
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
              {hasProject && (
                <label>
                  Project
                  <select
                    value={project}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">All projects</option>
                    {rows
                      .filter((r) => r.kind === "project")
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fields.name} · #{r.id}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {dateKey && (
                <>
                  <label>
                    {dateKey === "due" ? "Due from" : "From"}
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
              )}
              {form?.states && (
                <label>
                  Status
                  <select
                    value={status}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {form.states.split("|").map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
              <button onClick={reset}>Clear</button>
            </div>
          </section>
          <section>
            <header>
              <h2>
                {label(page)} · {sorted.length}
              </h2>
              {page === "inventory" && (
                <Link to={url("stock")}>Stock Movement ↗</Link>
              )}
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
                    {form && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {sorted.slice(offset, offset + 30).map(({ line, r }, i) => (
                    <tr key={i}>
                      {line.map((v, j) => (
                        <td key={j}>
                          {form && j === 0 ? (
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
                      {form && (
                        <td>
                          <div className="actions">
                            {create &&
                              (page === "project"
                                ? ["task", "update", "time"]
                                : page === "task"
                                ? ["time"]
                                : page === "template"
                                ? ["project"]
                                : []
                              ).map((k) => (
                                <button key={k} onClick={() => newEntry(k, r)}>
                                  + {names[k]}
                                </button>
                              ))}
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
                                    await apiClient.delete(
                                      "/classic-projects/" + r.id,
                                      { params: { revision: r.revision } }
                                    );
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
                <Link to={url("learn")}>Learn Project Management →</Link>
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
          username={user}
          close={() => edit(undefined)}
          readOnly={!!draft.row && !update}
          saved={(k) => {
            edit(undefined);
            if (k !== page) navigate(url(k));
            else {
              reset();
              reload();
            }
          }}
        />
      )}
    </div>
  );
}
