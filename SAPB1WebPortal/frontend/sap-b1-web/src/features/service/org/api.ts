import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';

/* eslint-disable @typescript-eslint/no-explicit-any */
const unwrap = <T,>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);
const B = '/service/org';
export const orgError = (e: unknown) => (isAxiosError(e) ? (e.response?.data as any)?.message ?? (e.response?.status === 403 ? 'You do not have permission to do that.' : 'The request failed. Please try again.') : e instanceof Error ? e.message : 'The request failed.');

export type Company = { id: number; name: string; parentId: number | null };
export type Lookups = { companies: Company[]; categories: { id: number; name: string; builtin: boolean }[]; empTypes: string[]; roles: string[]; manage: boolean; me: number | null; scoped: boolean; relTypes: { key: string; from: string[]; to: string; label: string; needsProject: boolean }[] };
export type Dept = { id: number; code: string; name: string; parentId: number | null; parentName?: string; customerId: number | null; customerName?: string; headId: number | null; headName?: string; email?: string; phone?: string; location?: string; active: boolean; employees: number };
export type Emp = { id: number; empNo: string; name: string; photo?: string | null; customerId: number | null; customerName?: string; branchId: number | null; departmentId: number | null; departmentName?: string; designation?: string; managerId: number | null; managerName?: string; email?: string; altEmail?: string; mobile?: string; altMobile?: string; location?: string; type: string; joinDate?: string; active: boolean; portalUser?: string; remarks?: string; headOf: number; projects?: string };
export type Contact = { id: number; customerId: number | null; customerName?: string; categoryId: number; category: string; name: string; designation?: string; email?: string; phone?: string; remarks?: string; active: boolean; projects?: string };
export type Project = { id: number; code: string; name: string; customer?: string; location?: string; startDate?: string; endDate?: string; status: string; manager?: string; seniorPm?: string; pm?: string; team: number; contacts: number; contractors: number };
export type Member = { id: number; employeeId: number | null; contactId: number | null; name: string; role: string; parentId: number | null; startDate: string; endDate?: string; active: boolean; notes?: string; designation?: string; email?: string; phone?: string; photo?: string; kind: 'Employee' | 'Contact'; category?: string; projectCount: number };
export type ChartNode = { id: string; parentId: string | null; name: string; designation?: string; role?: string; department?: string; email?: string; phone?: string; photo?: string; type: string; kind: string; employeeId: number | null; contactId: number | null; projects: number; head: boolean; manager?: string };
export type Rel = { id: number; fromType: string; fromId: number; fromName: string; toType: string; toId: number; toName: string; relType: string; projectId?: number; startDate: string; endDate?: string; active: boolean; notes?: string; createdBy: string };

export const org = {
  lookups: () => unwrap<Lookups>(apiClient.get(`${B}/lookups`)),
  overview: () => unwrap<any>(apiClient.get(`${B}/overview`)),
  depts: (p: Record<string, unknown> = {}) => unwrap<Dept[]>(apiClient.get(`${B}/departments`, { params: p })),
  saveDept: (id: number | null, b: unknown) => unwrap<{ id: number }>(id ? apiClient.put(`${B}/departments/${id}`, b) : apiClient.post(`${B}/departments`, b)),
  delDept: (id: number) => unwrap<unknown>(apiClient.delete(`${B}/departments/${id}`)),
  emps: (p: Record<string, unknown> = {}) => unwrap<{ total: number; page: number; size: number; rows: Emp[] }>(apiClient.get(`${B}/employees`, { params: p })),
  emp: (id: number) => unwrap<any>(apiClient.get(`${B}/employees/${id}`)),
  saveEmp: (id: number | null, b: unknown) => unwrap<{ id: number }>(id ? apiClient.put(`${B}/employees/${id}`, b) : apiClient.post(`${B}/employees`, b)),
  delEmp: (id: number) => unwrap<unknown>(apiClient.delete(`${B}/employees/${id}`)),
  reassign: (id: number, managerId: number | null) => unwrap<unknown>(apiClient.post(`${B}/employees/${id}/manager`, { managerId })),
  contacts: (p: Record<string, unknown> = {}) => unwrap<Contact[]>(apiClient.get(`${B}/contacts`, { params: p })),
  saveContact: (id: number | null, b: unknown) => unwrap<{ id: number }>(id ? apiClient.put(`${B}/contacts/${id}`, b) : apiClient.post(`${B}/contacts`, b)),
  delContact: (id: number) => unwrap<unknown>(apiClient.delete(`${B}/contacts/${id}`)),
  addCategory: (name: string) => unwrap<{ id: number }>(apiClient.post(`${B}/contact-categories`, { name })),
  delCategory: (id: number) => unwrap<unknown>(apiClient.delete(`${B}/contact-categories/${id}`)),
  projects: (p: Record<string, unknown> = {}) => unwrap<Project[]>(apiClient.get(`${B}/projects`, { params: p })),
  project: (id: number, history = false) => unwrap<{ project: Project; team: Member[]; canManage: boolean }>(apiClient.get(`${B}/projects/${id}`, { params: { history } })),
  assign: (b: unknown) => unwrap<{ id: number }>(apiClient.post(`${B}/assignments`, b, { params: { p: (b as any).projectId } })),
  editAssign: (id: number, b: unknown) => unwrap<unknown>(apiClient.put(`${B}/assignments/${id}`, b)),
  endAssign: (id: number) => unwrap<unknown>(apiClient.delete(`${B}/assignments/${id}`)),
  rels: (p: Record<string, unknown> = {}) => unwrap<Rel[]>(apiClient.get(`${B}/relationships`, { params: p })),
  addRel: (b: unknown) => unwrap<unknown>(apiClient.post(`${B}/relationships`, b)),
  endRel: (id: number) => unwrap<unknown>(apiClient.post(`${B}/relationships/${id}/end`)),
  chart: (p: Record<string, unknown>) => unwrap<{ mode: string; nodes: ChartNode[] }>(apiClient.get(`${B}/chart`, { params: p })),
  search: (q: string) => unwrap<{ employees: any[]; contacts: any[]; projects: any[]; departments: any[] }>(apiClient.get(`${B}/search`, { params: { q } })),
  history: (p: Record<string, unknown> = {}) => unwrap<{ at: string; actor: string; entity: string; entityId: number; action: string; detail: string }[]>(apiClient.get(`${B}/history`, { params: p })),
  import: (kind: string, rows: Record<string, string>[], commit: boolean) => unwrap<{ committed: boolean; accepted: number; rejected: number; results: { row: number; ok: boolean; error?: string }[] }>(apiClient.post(`${B}/import/${kind}`, { rows, commit })),
};
