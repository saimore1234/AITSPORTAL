type Handler = () => void;
const handlers = new Set<Handler>();
/** Fired when the server says the session is no longer valid (401). The auth provider listens and signs out. */
export const onSessionExpired = (h: Handler) => { handlers.add(h); return () => { handlers.delete(h); }; };
export const emitSessionExpired = () => handlers.forEach(h => h());
