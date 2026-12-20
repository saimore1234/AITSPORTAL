import { request } from './client';
import type { Amc, Call, CallDetail, Company, Inbox, Inspection, Overview, Part, PartInput, PartsList, Resched, ServiceHome, SpareSearch, Technician, Ticket } from './types';

export const getCompanies = () => request<Company[]>('/auth/companies', { auth: false });
export const getHome = () => request<ServiceHome>('/service');
export const getCallDetail = (id: number) => request<CallDetail>(`/service/${id}`);
export const getOverview = () => request<Overview>('/service/overview');
export const getTickets = (queue: 'incoming' | 'unassigned' | 'all') => request<Ticket[]>(`/service/tickets?queue=${queue}`);
export const getTechnicians = () => request<Technician[]>('/service/technicians');
export const getAmc = () => request<Amc[]>('/service/amc');
export const amcAction = (id: number, action: string, version: number, note?: string) => request(`/service/amc/${id}/action`, { method: 'POST', body: { action, version, note: note ?? null } });
export const getResched = () => request<Resched[]>('/service/reschedule-requests');
export const decideResched = (id: number, action: 'Approve' | 'Decline', note: string) => request(`/service/reschedule-requests/${id}/decision`, { method: 'POST', body: { action, note } });
export const getInbox = () => request<Inbox>('/service/notifications');
export const markRead = (ids: number[]) => request('/service/notifications/read', { method: 'POST', body: { ids } });
export const getInspection = (id: number) => request<Inspection>(`/service/${id}/inspection`);
export const saveInspection = (id: number, b: unknown) => request(`/service/${id}/inspection`, { method: 'POST', body: b });
export const act = (id: number, b: { version: number; action: string; [k: string]: unknown }) => request(`/service/${id}/action`, { method: 'POST', body: b });
export const uploadAttachments = (b: { entityType: string; entityId: number; category: string; equipmentId?: number | null }, files: any[]) => {
  const f = new FormData();
  f.append('entityType', b.entityType); f.append('entityId', String(b.entityId)); f.append('category', b.category);
  if (b.equipmentId) f.append('equipmentId', String(b.equipmentId));
  files.forEach(x => f.append('files', x));
  return request('/service/attachments', { method: 'POST', form: f, timeoutMs: 120_000 });
};
export const searchSpares = (q: string) => request<SpareSearch>(`/service/spares?q=${encodeURIComponent(q)}`);
export const getParts = (id: number) => request<PartsList>(`/service/${id}/parts`);
export const addPart = (id: number, b: PartInput) => request<{ part: Part; duplicate: boolean }>(`/service/${id}/parts`, { method: 'POST', body: b });
export const partAction = (id: number, partId: number, what: 'issue' | 'return' | 'cancel', requestKey: string, quantity?: number) =>
  request<{ part: Part }>(`/service/${id}/parts/${partId}/${what}`, { method: 'POST', body: what === 'cancel' ? {} : { requestKey, quantity } });
export type { Call };
