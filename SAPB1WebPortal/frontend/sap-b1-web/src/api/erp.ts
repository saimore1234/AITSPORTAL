import { isAxiosError } from 'axios';
import { apiClient } from './client';

export type ModuleFlags = { module: string; read: boolean; create: boolean; update: boolean; submit: boolean };
export type SiteInfo = { configured: boolean; enabled: boolean; mode: string; origin?: string; externalCompany?: string; modules: ModuleFlags[] };
export type SyncInfo = { id: number; portalId?: string; portalKind?: string; erpDoctype?: string; erpName?: string; state: string; remoteStatus?: string; error?: string; lastSuccess?: string; retryCount?: number };
export type PushResult = { state: string; message: string; syncId?: number; erpName?: string; remoteStatus?: string; issues?: string[] };
export type MissingMaster = { doctype: 'Customer' | 'Supplier' | 'Item'; code: string; name?: string };
export type MetaField = { key: string; label: string; type: string; options: string; default: string; required: boolean; readOnly: boolean; hidden: boolean; dependsOn: string; custom: boolean; section: string; table: string };
export type Meta = { doctype: string; submittable: boolean; titleField: string; naming: string; namingSeries: string[]; markerField?: string; unsupported: string[]; fields: MetaField[] };
export type GNode = { id: string; type: string; number: string; date?: string; party?: string; amount?: number; currency?: string; status: string; outstanding?: number; erpName?: string; sync?: string; origin: string; route?: string; current: boolean };
export type Graph = { nodes: GNode[]; edges: { from: string; to: string }[]; notes: string[] };
export type Panel = {
  comments: { id: number; value: string; by: string; at: string }[]; assigned: { id: number; value: string; by: string; at: string }[];
  tags: { id: number; value: string }[]; shared: { id: number; value: string }[]; following: boolean; followId?: number; followers: number; me: string;
  files: { id: number; name: string; size: number; by: string; at: string }[];
};

// Preserve identifiers and document data while presenting connection messages in portal language.
export function portalMessage(value: string): string {
  return value.replace(/ERP\s?Next validation failed/gi, 'Validation failed')
    .replace(/ERP\s?Next could not be reached/gi, 'The connection could not be reached')
    .replace(/\bERP\s?Next\b/gi, 'AITS Portal');
}

 /** A short, human message from any failed API call (never a bare "status code 500"). */
export function erpError(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { message?: string; data?: { issues?: string[] } } | undefined;
    if (d?.message) return portalMessage(d.message);
    if (e.response?.status === 403) return 'You do not have permission to do this.';
    if (e.response?.status === 401) return 'Your session has ended. Sign in again.';
    if (e.response?.status === 404) return 'That record or action was not found.';
    if (!e.response) return 'The portal server could not be reached. Check your connection and retry.';
    return `The portal server could not complete this (HTTP ${e.response.status}). Retry, or contact your administrator if it continues.`;
  }
  if (e instanceof Error) return portalMessage(e.message);
  return 'Something went wrong. Please retry.';
}

const d = <T,>(p: Promise<{ data: { data: T } }>) => p.then((r) => {
  const data = r.data.data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const result = data as Record<string, unknown>;
    for (const key of ['message', 'error']) {
      if (typeof result[key] === 'string') result[key] = portalMessage(result[key] as string);
    }
    for (const key of ['issues', 'warnings']) {
      if (Array.isArray(result[key])) result[key] = (result[key] as unknown[]).map(v => typeof v === 'string' ? portalMessage(v) : v);
    }
  }
  return data;
});

export type RepCol = { field: string; label: string; type: string; options: string; width: number };
export type RepResult = { report: string; key: string; columns: RepCol[]; rows: Record<string, unknown>[]; truncated: boolean; summary?: { label: string; value: number | string; indicator?: string; datatype?: string }[]; chart?: unknown; filters: Record<string, unknown> };
export type TreeNode = { name: string; title: string; expandable: boolean; rootType?: string; accountType?: string; currency?: string };
export type BomNode = { parent: string; name: string; item: string; title: string; qty: string; uom: string; rate: string; amount: string; level: number; expandable: boolean };
export type Outstanding = { type: string; name: string; date: string; dueDate: string; total: number; outstanding: number; currency: string };
export const insights = {
  catalogue: () => d<{ key: string; module: string; label: string; group: string }[]>(apiClient.get('/erp/insights/reports')),
  report: (key: string, filters: Record<string, unknown>) => d<RepResult>(apiClient.post(`/erp/insights/reports/${key}`, { filters })),
  tree: (doctype: string, parent?: string) => d<{ nodes: TreeNode[] }>(apiClient.get(`/erp/insights/tree/${encodeURIComponent(doctype)}`, { params: { parent } })),
  bom: (name: string) => d<{ bom: string; nodes: BomNode[] }>(apiClient.get(`/erp/insights/bom/${encodeURIComponent(name)}`)),
  outstanding: (partyType: string, party: string, paymentType: string) => d<{ party: string; rows: Outstanding[] }>(apiClient.get('/erp/insights/outstanding', { params: { partyType, party, paymentType } })),
  dashboard: (module: string) => d<{ module: string; data: any; errors: string[] }>(apiClient.get(`/erp/insights/dashboard/${module}`)),
};

export const erp = {
  site: () => d<SiteInfo>(apiClient.get('/erp/site')),
  meta: (doctype: string, refresh = false) => d<Meta>(apiClient.get(`/erp/meta/${encodeURIComponent(doctype)}`, { params: { refresh } })),
  list: (doctype: string, body: { columns?: string[]; filters?: string[][]; search?: string; since?: string; orderBy?: string; start: number; size: number }) =>
    d<{ rows: { fields: Record<string, string>; portal?: { s: string; k: string; i: string } }[]; more: boolean; start: number }>(apiClient.post(`/erp/docs/${encodeURIComponent(doctype)}/list`, body)),
  doc: (doctype: string, name: string) => d<{ doctype: string; doc: Record<string, unknown>; sync?: SyncInfo }>(apiClient.get(`/erp/docs/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`)),
  connections: (doctype: string, name: string) => d<{ connections: { doctype: string; count: number; module?: string }[]; creates: { target: string; label: string; allowed: boolean }[]; sync?: SyncInfo }>(apiClient.get(`/erp/connections/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`)),
  erpGraph: (doctype: string, name: string) => d<Graph>(apiClient.get(`/erp/graph/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`)),
  localGraph: (kind: string, portalId: string) => d<Graph>(apiClient.get(`/erp/graph-local/${encodeURIComponent(kind)}/${encodeURIComponent(portalId)}`)),
  planRequirements: (name: string) => d<Record<string, unknown>[]>(apiClient.get('/erp/manufacturing/plan-requirements', { params: { name } })),
  jobCardAction: (name: string, action: string, quantity?: number, employees?: string[]) =>
    d<{ status: string }>(apiClient.post('/erp/manufacturing/job-card-action', { name, action, quantity, employees })),
  manufacturingPreview: (source: string, name: string, action: string, quantity?: number) =>
    d<{ doctype: string; source: string; fields: Record<string, unknown> }>(apiClient.post('/erp/manufacturing/preview', { source, name, action, quantity })),
  createFrom: (source: string, name: string, target: string) => d<{ doctype: string; label: string; source: string; fields: Record<string, unknown>; note: string }>(apiClient.post('/erp/create-from', { source, name, target })),
  saveLocal: (kind: string, portalId: string, doctype: string, fields: unknown, revision: number) => d<PushResult>(apiClient.post('/erp/local', { kind, portalId, doctype, fields, revision })),
  getLocal: (kind: string, portalId: string) => d<{ id: number; doctype: string; state: string; erpName?: string; fields?: Record<string, unknown> }>(apiClient.get(`/erp/local/${encodeURIComponent(kind)}/${encodeURIComponent(portalId)}`)),
  cancel: (doctype: string, name: string) => d<{name: string; status: string}>(apiClient.post('/erp/document-cancel', {doctype, name})),
  adopt: (doctype: string, name: string) => d<PushResult>(apiClient.post('/erp/adopt', { doctype, name })),
  push: (kind: string, portalId: string, doctype: string, fields: unknown, revision: number, submit = false, expectedName?: string) => d<PushResult>(apiClient.post('/erp/sync', { kind, portalId, doctype, fields, revision, submit, expectedName })),
  localDrafts: (doctype: string, start = 0, size = 25) => d<{ rows: { id: number; portalKind: string; portalId: string; erpName?: string; state: string; updated: string; error?: string }[]; more: boolean }>(apiClient.get(`/erp/sync/by-doctype/${encodeURIComponent(doctype)}`, { params: { start, size } })),
  history: (id: number) => d<{ at: string; action: string; outcome: string; detail?: string; actedBy: string }[]>(apiClient.get(`/erp/sync/${id}/history`)),
  retry: (id: number, submit = false) => d<PushResult>(apiClient.post(`/erp/sync/${id}/retry`, null, { params: { submit } })),
  reconcile: (id: number) => d<PushResult>(apiClient.post(`/erp/sync/${id}/reconcile`)),
  resolve: (id: number, keep: 'portal' | 'remote') => d<PushResult>(apiClient.post(`/erp/sync/${id}/resolve`, { keep })),
  sendParty: (doctype: 'Customer' | 'Supplier', code: string, name: string, group?: string, territory?: string) => d<PushResult>(apiClient.post(`/erp/party/${doctype}/${encodeURIComponent(code)}/send`, null, { params: { name, group: group || undefined, territory: territory || undefined } })),
  // portal drafts (SAP-shaped) shown in the shared layout
  draft: (id: number) => d<{ id: number; area: string; kind: string; revision: number; label: string; doctype?: string; payload: DraftPayload; sync?: SyncInfo; editable: boolean }>(apiClient.get(`/erp/drafts/${id}`)),
  updateDraft: (id: number, document: DraftPayload) => d<{ id: number; revision: number }>(apiClient.put(`/erp/drafts/${id}`, { document })),
  preview: (id: number) => d<{ doctype: string; module: string; fields: Record<string, unknown>; issues: string[]; warnings: string[]; partyName?: string; source?: string; missingMasters: MissingMaster[] }>(apiClient.get(`/erp/drafts/${id}/preview`)),
  masterForm: (m: MissingMaster) => d<{ doctype: string; fields: Record<string, unknown> }>(apiClient.get(`/erp/masters/${m.doctype}/${encodeURIComponent(m.code)}/form`)),
  saveMasterForm: (m: MissingMaster, fields: Record<string, unknown>) => d<PushResult>(apiClient.post(`/erp/masters/${m.doctype}/${encodeURIComponent(m.code)}/form`, { fields })),
  send: (id: number, submit = false) => d<PushResult>(apiClient.post(`/erp/drafts/${id}/send`, null, { params: { submit } })),
  draftGraph: (id: number) => d<Graph>(apiClient.get(`/erp/drafts/${id}/graph`)),
  // side panel
  panel: (key: string) => d<Panel>(apiClient.get('/docpanel', { params: { key } })),
  addNote: (key: string, type: string, value: string) => d<{ id?: number; duplicate?: boolean }>(apiClient.post('/docpanel/note', { key, type, value })),
  removeNote: (key: string, id: number) => d<unknown>(apiClient.delete(`/docpanel/note/${id}`, { params: { key } })),
  users: (key: string, q: string) => d<{ username: string; displayName: string }[]>(apiClient.get('/docpanel/users', { params: { key, q } })),
  upload: (key: string, file: File) => { const f = new FormData(); f.append('key', key); f.append('file', file); return d<{ id: number }>(apiClient.post('/docpanel/file', f, { headers: { 'Content-Type': 'multipart/form-data' } })); },
  removeFile: (key: string, id: number) => d<unknown>(apiClient.delete(`/docpanel/file/${id}`, { params: { key } })),
  fileUrl: (key: string, id: number) => `${apiClient.defaults.baseURL ?? ''}/docpanel/file/${id}?key=${encodeURIComponent(key)}`,
  downloadFile: async (key: string, id: number, name: string) => {
    const r = await apiClient.get(`/docpanel/file/${id}`, { params: { key }, responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  },
};

export type DraftLine = { itemCode: string; quantity: number; unitPrice?: number; discountPercent?: number; warehouseCode?: string; taxCode?: string; shipDate?: string; baseKind?: string; baseEntry?: number; baseLine?: number };
export type DraftPayload = {
  cardCode?: string; cardName?: string; docDate?: string; dueDate?: string; taxDate?: string; partnerReference?: string; remarks?: string; docCurrency?: string; project?: string;
  discountPercent?: number; freightAmount?: number; salesPersonCode?: number; portalSourceId?: number; portalSourceKind?: string; lines: DraftLine[]; [k: string]: unknown;
};

export const canDo = (site: SiteInfo | undefined, module: string, action: 'read' | 'create' | 'update' | 'submit') => {
  if (!site || !site.enabled) return false;
  const f = site.modules.find((m) => m.module === module);
  if (!f) return false;
  if (site.mode === 'ReadOnly') return action === 'read' && f.read;
  if (site.mode !== 'ReadWrite') return false;
  return f[action];
};
