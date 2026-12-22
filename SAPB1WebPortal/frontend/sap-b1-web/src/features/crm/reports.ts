import { day, names, type Row } from "./catalog";

export type Table = {
  columns: string[];
  lines: (string | number)[][];
  note: string;
};
export const days = (when: string) =>
  Math.floor((Date.parse(day()) - Date.parse(when.slice(0, 10))) / 86400000);
export const total = (rs: Row[]) =>
  rs.reduce((v, r) => v + Number(r.fields.value || 0), 0);
export function buckets(rs: Row[], key: (r: Row) => string) {
  const map = new Map<string, Row[]>();
  for (const r of rs) {
    const k = key(r) || "Unassigned";
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return Array.from(map);
}
export function report(
  key: string,
  rows: Row[],
  all: Row[],
  dimension: string,
  fmt: (n: number) => string
): Table {
  const index = new Map(all.map((r) => [String(r.id), r]));
  const ref = (id: string) => index.get(id)?.fields.name || "Unassigned";
  const of = (k: string) => rows.filter((r) => r.kind === k);
  const leads = of("lead"),
    opps = of("opportunity"),
    won = opps.filter((r) => r.fields.status === "Won");
  const open = opps.filter((r) => !["Won", "Lost"].includes(r.fields.status));
  const related = (lead: Row) =>
    all.filter(
      (o) => o.kind === "opportunity" && o.fields.lead === String(lead.id)
    );
  const table = (note: string, cols: string, lines: Table["lines"]) => ({
    note,
    columns: cols.split("|"),
    lines,
  });
  const by = (rs: Row[], field: string) =>
    buckets(rs, (r) =>
      field === "year"
        ? r.createdAt.slice(0, 4)
        : field === "status"
        ? r.fields.status
        : ref(r.fields[field])
    );
  const rate = (n: number, d: number) =>
    d ? ((100 * n) / d).toFixed(1) + "%" : "—";
  const weighted = (rs: Row[]) =>
    fmt(
      rs.reduce(
        (sum, r) =>
          sum +
          (Number(r.fields.value || 0) *
            Number(
              r.fields.probability ||
                index.get(r.fields.stage)?.fields.probability ||
                0
            )) /
            100,
        0
      )
    );
  const owner = (r: Row) => ref(r.fields.owner);
  const summary = (field: string, label: string, rs = opps) =>
    table(
      "Weighted value uses the opportunity probability or its stage default.",
      label + "|Offers|Open|Total value|Weighted open|Won|Won value|Win rate",
      by(rs, field).map(([k, g]) => {
        const wins = g.filter((x) => won.includes(x)),
          active = g.filter((x) => open.includes(x));
        return [
          k,
          g.length,
          active.length,
          fmt(total(g)),
          weighted(active),
          wins.length,
          fmt(total(wins)),
          rate(wins.length, g.length),
        ];
      })
    );
  switch (key) {
    case "lead-details":
      return table(
        "Lead register with current assignments and follow-up dates.",
        "Lead|Organization|Status|Sales person|Source|Territory|Amount|Follow up",
        leads.map((r) => [
          r.fields.name,
          r.fields.organization,
          r.fields.status,
          owner(r),
          ref(r.fields.source),
          ref(r.fields.territory),
          fmt(total([r])),
          r.fields.followUp,
        ])
      );
    case "report-lead-details":
      return table(
        "Contact details and offers linked to each lead.",
        "Lead|Email|Phone|Campaign|Offers|Won value|Notes",
        leads.map((r) => [
          r.fields.name,
          r.fields.email,
          r.fields.phone,
          ref(r.fields.campaign),
          related(r).length,
          fmt(total(related(r).filter((x) => x.fields.status === "Won"))),
          r.fields.notes,
        ])
      );
    case "sales-pipeline-analytics":
      return summary("status", "Status");
    case "opportunity-summary-by-sales-stage":
      return summary("stage", "Stage");
    case "opportunity-region-offer-report":
      return summary("territory", "Territory");
    case "opportunity-owner-efficiency":
      return summary("owner", "Sales person");
    case "yearly-summary-report":
      return summary("year", "Created year");
    case "sales-analytics":
      return summary("territory", "Territory", won);
    case "custom-sales-funnel":
      return summary(
        dimension,
        dimension === "owner" ? "Sales person" : names[dimension]
      );
    case "sales-funnel": {
      const converted = leads.filter((l) => related(l).length);
      const winners = converted.filter((l) =>
        related(l).some((r) => r.fields.status === "Won")
      );
      return table(
        "Each lead is counted once per milestone, based on linked opportunities.",
        "Milestone|Leads|Share of leads",
        [
          ["All leads", leads.length, rate(leads.length, leads.length)],
          [
            "Reached opportunity",
            converted.length,
            rate(converted.length, leads.length),
          ],
          ["Won", winners.length, rate(winners.length, leads.length)],
        ]
      );
    }
    case "prospects-engaged-but-not-converted":
      return table(
        "Engaged prospects without a won opportunity.",
        "Prospect|Organization|Sales person|Phone|Follow up",
        of("prospect")
          .filter(
            (p) =>
              p.fields.status === "Engaged" &&
              !all.some(
                (o) =>
                  o.kind === "opportunity" &&
                  o.fields.prospect === String(p.id) &&
                  o.fields.status === "Won"
              )
          )
          .map((r) => [
            r.fields.name,
            r.fields.organization,
            owner(r),
            r.fields.phone,
            r.fields.followUp,
          ])
      );
    case "first-response-time-for-opportunity":
      return table(
        "Elapsed hours from creation to the recorded first response.",
        "Opportunity|Sales person|Created|First response|Hours",
        opps.map((r) => [
          r.fields.name,
          owner(r),
          new Date(r.createdAt).toLocaleString(),
          r.fields.response || "Pending",
          r.fields.response
            ? (
                (Date.parse(r.fields.response) - Date.parse(r.createdAt)) /
                3600000
              ).toFixed(1)
            : "—",
        ])
      );
    case "inactive-customers": {
      const limit = Number(
        all.find((r) => r.kind === "crmSettings")?.fields.inactiveDays || 90
      );
      return table(
        "Marked inactive or no recorded contact in " + limit + " days.",
        "Customer|Sales person|Last contact or creation|Days",
        of("customer").flatMap((r) => {
          const last = [
            r.fields.lastContact || day(new Date(r.createdAt)),
            ...all
              .filter(
                (c) =>
                  c.kind === "communication" &&
                  c.fields.customer === String(r.id) &&
                  c.fields.status === "Logged"
              )
              .map((c) => c.fields.date),
          ]
            .sort()
            .pop()!;
          return r.fields.status === "Inactive" || days(last) >= limit
            ? [[r.fields.name, owner(r), last, days(last)]]
            : [];
        })
      );
    }
    case "campaign-efficiency":
      return table(
        "Return compares won value to the campaign budget.",
        "Campaign|Budget|Leads|Offers|Wins|Won value|Return",
        of("campaign").map((r) => {
          const match = (x: Row) => x.fields.campaign === String(r.id),
            v = total(won.filter(match)),
            b = Number(r.fields.budget || 0);
          return [
            r.fields.name,
            fmt(b),
            leads.filter(match).length,
            opps.filter(match).length,
            won.filter(match).length,
            fmt(v),
            rate(v - b, b),
          ];
        })
      );
    case "lead-owner-efficiency":
      return table(
        "Conversion means the lead has a linked opportunity.",
        "Sales person|Leads|Qualified|Converted|Conversion",
        by(leads, "owner").map(([k, g]) => {
          const c = g.filter((l) => related(l).length).length;
          return [
            k,
            g.length,
            g.filter((l) => l.fields.status === "Qualified").length,
            c,
            rate(c, g.length),
          ];
        })
      );
    case "daily-follow-up":
      return table(
        "Pending follow-ups, appointments and maintenance dates, earliest first.",
        "Due|Type|Name|Sales person|Status|Timing",
        rows
          .flatMap((r) => {
            const due =
              r.fields.followUp ||
              r.fields.startTime?.slice(0, 10) ||
              (["visit", "schedule"].includes(r.kind) ? r.fields.date : "");
            return due &&
              ![
                "Lost",
                "Won",
                "Cancelled",
                "Completed",
                "Converted",
                "Resolved",
              ].includes(r.fields.status)
              ? [
                  [
                    due,
                    names[r.kind],
                    r.fields.name,
                    owner(r),
                    r.fields.status,
                    due < day()
                      ? "Overdue"
                      : due === day()
                      ? "Today"
                      : "Upcoming",
                  ],
                ]
              : [];
          })
          .sort((a, b) => a[0].localeCompare(b[0]))
      );
    case "days-analysis-report":
      return table(
        "Age of open opportunities in calendar days.",
        "Opportunity|Sales person|Days open|Closing date|Days overdue",
        open.map((r) => [
          r.fields.name,
          owner(r),
          days(day(new Date(r.createdAt))),
          r.fields.closeDate,
          r.fields.closeDate ? Math.max(0, days(r.fields.closeDate)) : "—",
        ])
      );
    case "live-offer-data-report":
      return table(
        "All open offers at the last refresh.",
        "Opportunity|Stage|Status|Sales person|Amount|Weighted|Closing date",
        open.map((r) => [
          r.fields.name,
          ref(r.fields.stage),
          r.fields.status,
          owner(r),
          fmt(total([r])),
          weighted([r]),
          r.fields.closeDate,
        ])
      );
    default:
      return table(
        "CRM activity by record type and status.",
        "Type|Status|Records|Latest change",
        buckets(
          rows.filter((r) => r.fields.status),
          (r) => r.kind
        ).flatMap(([k, g]) =>
          by(g, "status").map(([s, a]) => [
            names[k],
            s,
            a.length,
            a
              .map((r) => r.modifiedAt)
              .sort()
              .pop()!
              .slice(0, 10),
          ])
        )
      );
  }
}
