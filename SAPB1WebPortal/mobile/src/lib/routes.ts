import type { Session } from '../auth/AuthProvider';
/** The first screen of each kind of signed-in person. */
export const homeFor = (s: Session) => (s.kind === 'customer' ? '/(customer)' : '/(staff)');
