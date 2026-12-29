import type { Data, Fields } from './catalog';

type Field = { key: string; type: string; section: string };
const names: Record<string, string[]> = {
  lead: ['first_name'], contact: ['first_name'], customer: ['customer_name'],
  opportunity: ['title', 'opportunity_name'], prospect: ['company_name'],
  campaign: ['campaign_name'], group: ['customer_group_name'], territory: ['territory_name'],
  stage: ['stage_name'], source: ['source_name'], owner: ['sales_person_name'],
  newsletter: ['subject'], emailGroup: ['title'], appointment: ['customer_name'],
  contract: ['title'], schedule: ['title'], visit: ['title'], warranty: ['subject']
};
const candidates: Record<string, string[]> = {
  organization: ['company_name'], email: ['email_id', 'email'],
  phone: ['mobile_no', 'phone'], territory: ['territory'], source: ['source'],
  campaign: ['campaign_name', 'campaign'], group: ['customer_group'], stage: ['sales_stage'],
  probability: ['probability'], closeDate: ['expected_closing'], start: ['start_date'],
  end: ['end_date'], terms: ['contract_terms'], designation: ['designation']
};
const references = new Set(['territory', 'source', 'campaign', 'group', 'stage']);

/** Bind only fields with an explicit meaning on both forms. Portal relationships remain portal IDs. */
export function bindings(kind: string, fields: Field[], data: Data): Record<string, string> {
  const available = new Set(fields.filter(f => !['Table', 'Table MultiSelect'].includes(f.type)).map(f => f.key));
  const keys = new Set(['name', ...data.forms[kind].fields.split(' ').map(k => k.replace(/!$/, ''))]);
  const result: Record<string, string> = {};
  const choices: Record<string, string[]> = { name: names[kind] || [] };
  for (const key of keys) {
    if (key === 'value' && kind === 'opportunity') choices[key] = ['opportunity_amount'];
    else if (key !== 'name' && candidates[key]) choices[key] = candidates[key];
  }
  for (const [portalKey, options] of Object.entries(choices)) {
    if (!keys.has(portalKey)) continue;
    const match = options.find(k => available.has(k) && !Object.values(result).includes(k));
    if (match) result[portalKey] = match;
  }
  return result;
}

export function portalValue(key: string, values: Fields, data: Data): string {
  if (!references.has(key)) return values[key] || '';
  const row = data.rows.find(r => r.kind === key && String(r.id) === values[key]);
  return row?.erpName || row?.fields.name || '';
}

export function portalReference(key: string, value: string, data: Data): string {
  if (!references.has(key)) return value;
  const row = data.rows.find(r => r.kind === key && (r.erpName === value || r.fields.name === value));
  return row ? String(row.id) : '';
}

export function sectionFor(f: Field, kind: string): string {
  if (['naming_series','opportunity_from','party_name','opportunity_type','opportunity_owner','title','opportunity_name'].includes(f.key))
    return 'Opportunity details';
  if (['expected_closing','transaction_date','custom_actual_date','actual_closing','probability'].includes(f.key))
    return 'Schedule and probability';
  if (['currency','conversion_rate','opportunity_amount','base_opportunity_amount'].includes(f.key))
    return 'Opportunity value';
  if (['contact_person','contact_email','contact_mobile','whatsapp'].includes(f.key)) return 'Primary contact';
  if (['custom_remarks','remarks','notes','description'].includes(f.key)) return 'Remarks';
  if (['salutation','first_name','middle_name','last_name','lead_name','lead_owner','job_title','gender','status','lead_type','source','request_type'].includes(f.key))
    return kind === 'lead' ? 'Lead details' : 'Details';
  if (['email_id','mobile_no','phone','phone_ext','whatsapp_no','website','customer_primary_contact'].includes(f.key)) return 'Contact information';
  if (['company_name','territory','industry','market_segment','company_size','annual_revenue','campaign','campaign_name'].includes(f.key)) return 'Organization';
  if (/address|contact|billing|shipping/i.test(f.section)) return f.section;
  if (/account|currency|tax|finance/i.test(f.section)) return f.section;
  return f.section === 'Details' ? 'Additional details' : f.section;
}

export function portalSection(key: string): string {
  const k = key.replace(/!$/, '');
  if (['name','status','stage','probability','value','closeDate','designation'].includes(k)) return 'Details';
  if (['email','phone','address'].includes(k)) return 'Contact information';
  if (['organization','territory','source','campaign','group','customer','lead','prospect'].includes(k)) return 'Organization and links';
  if (['start','end','date','followUp','startTime','endTime','lastContact','response'].includes(k)) return 'Dates';
  return 'Additional details';
}
