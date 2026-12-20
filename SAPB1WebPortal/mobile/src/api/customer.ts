import { request } from './client';
import type { Inbox, Me, TicketDetail, Work } from './types';

export const requestCode = (company: string, mobile: string) => request<{ sent: boolean }>('/customer-portal/otp/request', { method: 'POST', auth: false, body: { company, mobile } });
export const verifyCode = (company: string, mobile: string, code: string) => request<{ token: string }>('/customer-portal/otp/verify', { method: 'POST', auth: false, body: { company, mobile, code } });
export const getMe = () => request<Me>('/customer-portal/me');
export const getTicket = (id: number) => request<TicketDetail>(`/customer-portal/tickets/${id}`);
export const getWork = (id: number) => request<Work>(`/customer-portal/tickets/${id}/work`);
export const getInbox = () => request<Inbox>('/customer-portal/notifications');
export const markRead = (ids: number[]) => request('/customer-portal/notifications/read', { method: 'POST', body: { ids } });
export const confirmVisit = (id: number) => request(`/customer-portal/tickets/${id}/confirm`, { method: 'POST', body: {} });
export const askAnotherDate = (id: number, date: string, reason: string) => request(`/customer-portal/tickets/${id}/reschedule`, { method: 'POST', body: { date, reason } });
export const rate = (id: number, rating: number, comment?: string) => request(`/customer-portal/tickets/${id}/feedback`, { method: 'POST', body: { rating, comment: comment || null } });
export const createTicket = (b: { siteCode: string; equipmentIds: number[]; category: string; priority: string; description: string; preferredDate: string | null; contactPhone?: string | null }) =>
  request<{ id: number; number: string }>('/customer-portal/tickets', { method: 'POST', body: { customerId: 0, subcategory: null, contactName: null, contactPhone: null, ...b } });
export const uploadPhotos = (id: number, files: any[]) => {
  const f = new FormData(); files.forEach(x => f.append('files', x)); return request(`/customer-portal/tickets/${id}/photos`, { method: 'POST', form: f, timeoutMs: 120_000 });
};

export const getReplacements = () => request<import('./types').FittedPart[]>('/customer-portal/replacements');
