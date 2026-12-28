export const names: Record<string, string> = {
  lead: "Lead",
  opportunity: "Opportunity",
  customer: "Customer",
  contract: "Contract",
  appointment: "Appointment",
  newsletter: "Newsletter",
  communication: "Communication",
  territory: "Territory",
  group: "Customer Group",
  contact: "Contact",
  prospect: "Prospect",
  owner: "Sales Person",
  stage: "Sales Stage",
  source: "Lead Source",
  campaign: "Campaign",
  emailCampaign: "Email Campaign",
  sms: "SMS Center",
  smsLog: "SMS Log",
  emailGroup: "Email Group",
  crmSettings: "CRM Settings",
  smsSettings: "SMS Settings",
  schedule: "Maintenance Schedule",
  visit: "Maintenance Visit",
  warranty: "Warranty Claim",
};
export const reports: Record<string, string> = {
  "lead-details": "Lead Details",
  "sales-pipeline-analytics": "Sales Pipeline Analytics",
  "opportunity-summary-by-sales-stage": "Opportunity Summary by Sales Stage",
  "sales-funnel": "Sales Funnel",
  "prospects-engaged-but-not-converted": "Prospects Engaged But Not Converted",
  "first-response-time-for-opportunity": "First Response Time for Opportunity",
  "inactive-customers": "Inactive Customers",
  "campaign-efficiency": "Campaign Efficiency",
  "lead-owner-efficiency": "Lead Owner Efficiency",
  "crm-report": "CRM Report",
  "opportunity-owner-efficiency": "Opportunity Owner Efficiency",
  "daily-follow-up": "Daily Follow Up",
  "opportunity-region-offer-report": "Opportunity Region Offer Report",
  "yearly-summary-report": "Yearly Summary Report",
  "days-analysis-report": "Days Analysis Report",
  "live-offer-data-report": "Live Offer Data Report",
  "custom-sales-funnel": "Custom Sales Funnel",
  "report-lead-details": "Report - Lead Details",
  "sales-analytics": "Sales Analytics",
};
export const groups: Record<string, string[]> = {
  "Sales Pipeline": [
    "lead",
    "opportunity",
    "customer",
    "contract",
    "appointment",
    "newsletter",
    "communication",
  ],
  Masters: [
    "territory",
    "group",
    "contact",
    "prospect",
    "owner",
    "stage",
    "source",
  ],
  Reports: Object.keys(reports).slice(0, 17),
  Campaign: ["campaign", "emailCampaign", "sms", "smsLog", "emailGroup"],
  Settings: ["crmSettings", "smsSettings"],
  Maintenance: ["schedule", "visit", "warranty"],
  "Custom Reports": ["report-lead-details"],
};
export const title = (k: string) => names[k] || reports[k] || "Dashboard";
export const crmSections = Object.entries({
  Overview: ["sales-analytics"],
  ...groups,
}).map(([section, keys]) => ({
  title: section,
  links: keys.map((k) => ({ label: title(k), to: "/crm/" + k })),
}));
export type Fields = Record<string, string>;
export type Row = {
  id: number;
  kind: string;
  fields: Fields;
  createdAt: string;
  modifiedAt: string;
  erpName?: string;
  modifiedBy: string;
  revision: number;
};
export type Data = {
  rows: Row[];
  forms: Record<string, { states: string; fields: string }>;
};
export const day = (d = new Date()) =>
  new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const target = (key: string) => (key === "defaultOwner" ? "owner" : key);
export const labels: Fields = {
  owner: "Sales Person",
  group: "Customer Group",
  date: "Date",
  code: "SAP customer code",
  startTime: "Starts",
  endTime: "Ends",
  response: "First response",
  value: "Amount",
  probability: "Probability (%)",
  inactiveDays: "Inactive after (days)",
  body: "Message",
  members: "Email addresses",
  serial: "Serial number",
  reference: "Provider reference",
  prefix: "Country prefix",
  sender: "Sender ID",
  closeDate: "Closing date",
  lastContact: "Last contact",
};
export const label = (key: string) =>
  labels[key] ||
  names[key] ||
  key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
