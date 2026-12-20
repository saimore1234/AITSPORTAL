import { ApiError, authHeaders, errorText, request, setCredentials, shouldRetry } from '../src/api/client';
import { onSessionExpired } from '../src/lib/events';

jest.mock('../src/config', () => ({ API_URL: 'https://api.example.test/api', DEFAULT_COMPANY: '', EAS_PROJECT_ID: '', apiIsSecure: () => true }));
const reply = (status: number, body: unknown) => jest.fn().mockResolvedValue({ ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });

afterEach(() => { setCredentials(null); jest.restoreAllMocks(); });

describe('api client', () => {
  it('unwraps the data envelope', async () => {
    (global as any).fetch = reply(200, { success: true, data: { a: 1 } });
    await expect(request('/x')).resolves.toEqual({ a: 1 });
  });
  it('sends the staff token as a Bearer header and the customer session in its own header', () => {
    expect(authHeaders({ kind: 'staff', token: 'T' })).toEqual({ Authorization: 'Bearer T' });
    expect(authHeaders({ kind: 'customer', token: 'C' })).toEqual({ 'X-Customer-Session': 'C' });
    expect(authHeaders(null)).toEqual({});
  });
  it('shows the server message on a failure', async () => {
    (global as any).fetch = reply(400, { success: false, message: 'Weekly off day' });
    await expect(request('/x')).rejects.toMatchObject({ status: 400, message: 'Weekly off day' });
  });
  it('turns a 401 with a session into a sign-out event, but not for a failed login', async () => {
    const seen = jest.fn(); const off = onSessionExpired(seen);
    (global as any).fetch = reply(401, { message: 'Bad password' });
    await expect(request('/auth/login', { auth: false })).rejects.toBeInstanceOf(ApiError);
    expect(seen).not.toHaveBeenCalled();
    setCredentials({ kind: 'staff', token: 'T' });
    (global as any).fetch = reply(401, undefined);
    await expect(request('/service')).rejects.toMatchObject({ status: 401 });
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });
  it('reports an unreachable server as a network error without leaking details', async () => {
    (global as any).fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed to 10.0.0.5'));
    const e = await request('/x').catch(x => x);
    expect(e.network).toBe(true); expect(errorText(e)).toBe('Cannot reach the server. Check your connection.'); expect(e.message).not.toContain('10.0.0.5');
  });
  it('retries only reads that failed by network or server error, never a 4xx', () => {
    expect(shouldRetry(0, new ApiError(0, 'x', true))).toBe(true);
    expect(shouldRetry(0, new ApiError(500, 'x'))).toBe(true);
    expect(shouldRetry(0, new ApiError(400, 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(401, 'x'))).toBe(false);
    expect(shouldRetry(2, new ApiError(500, 'x'))).toBe(false);
  });
});
