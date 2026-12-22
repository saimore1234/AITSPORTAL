export const names: Record<string, string> = {
  project: "Project",
  task: "Task",
  template: "Project Template",
  type: "Project Type",
  update: "Project Update",
  time: "Timesheet",
  activity: "Activity Type",
  rate: "Activity Cost",
  stock: "Stock Movement",
  settings: "Projects Settings",
};
export const reports: Record<string, string> = {
  daily: "Daily Timesheet Summary",
  inventory: "Project wise Stock Tracking",
  billingSummary: "Project Billing Summary",
  delayed: "Delayed Tasks Summary",
};
export const labels: Record<string, string> = {
  ...names,
  ...reports,
  learn: "Learn Project Management",
  start: "Start date",
  due: "Due date",
  completed: "Completed on",
  assignee: "Assigned to",
  tasks: "Task names (one per line)",
  progress: "Progress (%)",
  cost: "Cost / hour",
  billing: "Billing / hour",
  price: "Unit cost",
  billable: "Billable",
  item: "Item code",
  unit: "Unit of measure",
  reference: "Document reference",
  priority: "Priority",
  type: "Project Type",
  date: "Date",
  manager: "Project manager",
};
export const label = (key: string) =>
  labels[key] || key.charAt(0).toUpperCase() + key.slice(1);
export const url = (key: string) => "/classic-projects" + (key ? "/" + key : "");
export const projectSections = Object.entries({
  Projects: ["project", "task", "template", "type", "update"],
  "Time Tracking": ["time", "activity", "rate"],
  Reports: Object.keys(reports),
  Inventory: ["stock"],
  Settings: ["settings"],
  Help: ["learn"],
}).map(([title, keys]) => ({
  title,
  links: keys.map((key) => ({ label: label(key), to: url(key) })),
}));
export type Fields = Record<string, string>;
export type Row = {
  id: number;
  kind: string;
  fields: Fields;
  revision: number;
  modifiedAt: string;
  modifiedBy: string;
};
export type Data = {
  rows: Row[];
  forms: Record<string, { states: string; fields: string }>;
};
export const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
export const done = (r: Row) => r.fields.status === "Completed";
export const overdue = (r: Row, date = today()) =>
  !done(r) && r.fields.status !== "Cancelled" && r.fields.due < date;
export const money = (n: number, currency: string) =>
  n.toLocaleString("en-IN", { style: "currency", currency });
export const sum = (list: Row[], fn: (f: Fields) => number) =>
  list.reduce((v, r) => v + fn(r.fields), 0);
export const hours = (list: Row[]) =>
  Number(sum(list, (f) => +f.hours).toFixed(2));
export const amount = (f: Fields) =>
  f.billable === "Yes" ? Math.round(+f.hours * +f.billing * 100) / 100 : 0;
export const cost = (f: Fields) => Math.round(+f.hours * +f.cost * 100) / 100;
export function grouped(rows: Row[], key: (r: Row) => string) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const k = key(row);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return Array.from(groups.values());
}
export type Table = {
  columns: string[];
  lines: (string | number)[][];
  note: string;
};
export function summary(
  page: string,
  rows: Row[],
  lookup: (id: string) => string,
  format: (v: number) => string,
  date = today()
): Table {
  const time = rows.filter(
    (r) => r.kind === "time" && r.fields.status !== "Draft"
  );
  const table = (note: string, cols: string, lines: Table["lines"]) => ({
    note,
    columns: cols.split("|"),
    lines,
  });
  if (page === "daily")
    return table(
      "Submitted and billed hours by work date, employee and project.",
      "Date|Employee|Project|Entries|Hours|Billable hours|Cost|Billable amount",
      grouped(time, (r) =>
        JSON.stringify([r.fields.date, r.fields.employee, r.fields.project])
      ).map((g) => {
        const f = g[0].fields;
        return [
          f.date,
          f.employee,
          lookup(f.project),
          g.length,
          hours(g),
          hours(g.filter((r) => r.fields.billable === "Yes")),
          format(sum(g, cost)),
          format(sum(g, amount)),
        ];
      })
    );
  if (page === "billingSummary")
    return table(
      "Submitted and billed time only. Unbilled is the billable amount still awaiting invoicing.",
      "Project|Hours|Cost|Billable|Billed|Unbilled|Margin",
      grouped(time, (r) => r.fields.project).map((g) => {
        const c = sum(g, cost),
          a = sum(g, amount),
          b = sum(
            g.filter((r) => r.fields.status === "Billed"),
            amount
          );
        return [
          lookup(g[0].fields.project),
          hours(g),
          format(c),
          format(a),
          format(b),
          format(a - b),
          format(a - c),
        ];
      })
    );
  if (page === "inventory")
    return table(
      "Portal stock entries only. Net usage equals issues less returns.",
      "Project|Warehouse|Item|Unit|Issued|Returned|Net usage|Net cost",
      grouped(
        rows.filter((r) => r.kind === "stock"),
        (r) =>
          JSON.stringify([
            r.fields.project,
            r.fields.warehouse,
            r.fields.item,
            r.fields.unit,
          ])
      ).map((g) => {
        const f = g[0].fields,
          qty = (s: string) =>
            sum(
              g.filter((r) => r.fields.status === s),
              (x) => +x.quantity
            );
        return [
          lookup(f.project),
          f.warehouse,
          f.item,
          f.unit,
          +qty("Issue").toFixed(2),
          +qty("Return").toFixed(2),
          +(qty("Issue") - qty("Return")).toFixed(2),
          format(
            sum(
              g,
              (x) => +x.price * +x.quantity * (x.status === "Issue" ? 1 : -1)
            )
          ),
        ];
      })
    );
  return table(
    "Overdue open tasks and tasks completed after their due date.",
    "Project|Task|Assigned to|Due date|Completed|Status|Days late",
    rows
      .filter(
        (r) =>
          r.kind === "task" &&
          (overdue(r, date) || (done(r) && r.fields.completed > r.fields.due))
      )
      .map((r) => {
        const f = r.fields;
        return [
          lookup(f.project),
          f.name,
          f.assignee || "Unassigned",
          f.due,
          f.completed || "—",
          f.status,
          (Date.parse(f.completed || date) - Date.parse(f.due)) / 86400000,
        ];
      })
  );
}
