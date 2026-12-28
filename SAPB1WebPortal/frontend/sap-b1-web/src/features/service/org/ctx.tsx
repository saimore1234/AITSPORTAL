import { createContext, useContext } from 'react';
import type { Lookups } from './api';
export type Ctx = { lk: Lookups; openEmployee: (id: number) => void; editEmployee: (id: number | null) => void; changed: number; bump: () => void; goProject: (id: number) => void };
export const OrgCtx = createContext<Ctx>(null as unknown as Ctx);
export const useOrg = () => useContext(OrgCtx);
