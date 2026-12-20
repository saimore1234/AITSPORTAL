export type Tone = 'ok' | 'busy' | 'wait' | 'bad' | 'neutral' | 'gold';
/** Customer-facing wording for the server's ticket states. */
export const customerState = (s: string) => ({ Planned: 'Scheduled', Assigned: 'Technician assigned', 'In progress': 'Work in progress', 'Work completed': 'Work completed', 'Awaiting OTP': 'Awaiting your confirmation', Closed: 'Closed' } as Record<string, string>)[s] ?? s;
export const stateTone = (s: string): Tone => s === 'Closed' ? 'ok' : s === 'In progress' ? 'busy' : s === 'Awaiting OTP' || s === 'Work completed' ? 'gold' : s === 'Assigned' ? 'busy' : 'neutral';
export const priorityTone = (p: string): Tone => p === 'Critical' ? 'bad' : p === 'High' ? 'wait' : 'neutral';
export const CATEGORIES = ['No power / not starting', 'Leakage', 'Noise / vibration', 'Poor performance', 'Error code / alarm', 'Breakdown', 'Other'];
export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
export const isActive = (s: string) => s !== 'Closed';
