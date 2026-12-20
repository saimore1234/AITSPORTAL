export type Company = { code: string; name: string };
export type StaffLogin = { token: string; username: string; company: string; companyName: string; role: string; expiresAtUtc: string; mustChangePassword: boolean };

export type Equip = { id: number; code: string; siteCode: string; item: string; serial: string; status: string; warrantyEnd: string | null; amcEnd: string | null; photo: number | null };
export type TicketRow = { id: number; number: string; state: string; priority: string; category: string; description: string; technician: string | null; siteCode: string; kind: string; rating: number | null; visitDate: string; confirmedAt?: string | null; requestedDate?: string | null };
export type Contract = { id: number; amcNumber: string; contractType: string; status: string; startDate: string; endDate: string; frequency: string; siteCode: string; equipmentCount: number };
export type Upcoming = { id: number; number: string; state: string; visitDate: string; siteCode: string; confirmedAt?: string | null; requestedDate?: string | null };
export type Attention = { kind: 'confirm' | 'code' | 'rate' | 'renew'; id: number; label: string; date: string | null };
export type Health = { openCalls: number; overdueVisits: number; closed90: number; lastServiceAt: string | null; nextVisit: string | null; avgRating: number | null; uncovered: number };
export type Me = { customer: string; sites: { code: string; site: string; city: string | null }[]; equipment: Equip[]; tickets: TicketRow[]; contracts: Contract[]; upcoming: Upcoming[]; attention: Attention[]; health: Health };

export type Step = { key: string; label: string; at: string | null; status: 'done' | 'current' | 'pending' | 'skipped' };
export type TicketDetail = {
  id: number; number: string; kind: string; state: string; priority: string | null; category: string | null; description: string | null; site: string; siteCode: string; visitDate: string;
  confirmedAt: string | null; requestedDate: string | null; rating: number | null; version: number; technician: { name: string; phone: string | null } | null;
  equipment: { id: number; code: string | null; item: string; serial: string; outcome: string }[]; timeline: Step[]; next: string; serverTime: string;
};
export type Work = { parts?: FittedPart[]; photos: { id: number; category: string; equipmentId: number | null }[]; work: { assetId: number; item: string; serial: string; result: string | null; observed: string | null; workPerformed: string | null; recordedAt: string | null }[] };

export type InboxItem = { id: number; visitId: number; number: string; at: string; isRead: boolean; event: string; title: string; customer: string | null };
export type Inbox = { items: InboxItem[]; unread: number };

// ---- staff
export type Call = { id: number; number: string; customer: string; code: string; site: string; visitDate: string; state: string; kind: string; reason: string | null; technician: string | null; version: number;
  checkIn: string | null; checkOut: string | null; closedAt: string | null; techResponse: string | null; travelStatus: string | null; customerConfirmedAt: string | null };
export type ServiceHome = { calls: Call[]; create: boolean; assign: boolean; edit: boolean; masters: boolean; me: string; demo?: boolean };
export type CallDetail = { lines: { id: number; serial: string; item: string; model: string; address: string; outcome: string; notes: string | null }[]; history: { eventName: string; actor: string; recorded: string }[]; messages: { eventName: string; channel: string; status: string; createdAt: string }[] };
export type Ticket = { id: number; kind: string; number: string; customer: string; site: string; visitDate: string; state: string; priority: string; category: string | null; description: string | null; region: string | null;
  technician: string | null; equipment: string | null; slaDueAt?: string | null; slaBreached?: number; rejectedBy?: string | null; rejectReason?: string | null };
export type Technician = { username: string; displayName: string; mobile: string; available: boolean; openCalls: number; maxVisitsPerDay: number };
export type Overview = {
  activeContracts: number; expiringContracts: number; pendingApprovals: number; upcomingVisits: number; overdueVisits: number; openTickets: number; unassignedTickets: number; inProgress: number;
  awaitingOtp: number; rescheduleRequests?: number; slaBreached?: number; closed: number; satisfaction: { responses: number; average: number | null };
  escalations?: { number: string; region: string | null; priority: string; hoursOver: number; escalateTo: string | null }[];
};
export type Resched = { id: number; visitId: number; number: string; customer: string; site: string; currentDate: string; requestedDate: string; reason: string };
export type Amc = { id: number; amcNumber: string; customer: string; site: string; contractType: string; status: string; startDate: string; endDate: string; frequency: string; total: number; daysLeft: number; version: number; equipmentCount: number };
export type InspectionLine = { assetId: number; equipmentCode: string | null; item: string; serial: string; template: string | null; observed: string | null; rootCause: string | null; workPerformed: string | null;
  checklist: string | null; result: string | null; version: number | null; beforePhotos: number; afterPhotos: number };
export type Inspection = { number: string; state: string; canEdit: boolean; lines: InspectionLine[] };

// ---- spare parts: Portal and SAP items side by side; the source is always shown
export type SpareRow = { source: 'Portal' | 'SAP'; itemId: number | null; sapItemCode: string | null; itemCode: string; description: string; uom: string | null; warehouse: string; stock: number; price: number | null };
export type SpareSearch = { items: SpareRow[]; sapAvailable: boolean; sapMessage: string | null };
export type Part = { id: number; assetId: number; serial: string | null; source: 'Portal' | 'SAP'; itemCode: string; description: string; warehouse: string | null; quantity: number; issuedQty: number; returnedQty: number; netQty: number;
  oldSerial: string | null; newSerial: string | null; reason: string; coverage: string; coverageNote: string | null; chargeable: boolean; unitPrice: number | null; state: string; stockEffect: string };
export type PartsList = { number: string; state: string; canEdit: boolean; parts: Part[] };
export type PartInput = { source: 'Portal' | 'SAP'; itemId: number | null; sapItemCode: string | null; warehouse: string | null; quantity: number; assetId: number; oldSerial: string | null; newSerial: string | null; reason: string; requestKey: string; issue: boolean };
export type FittedPart = { id: number; visitId: number; number: string; visitDate: string; serial: string; equipment: string | null; itemCode: string; description: string; quantity: number; oldSerial: string | null; newSerial: string | null; reason: string; coverage: string; coverageNote: string | null; chargeable: boolean; amount: number | null };
