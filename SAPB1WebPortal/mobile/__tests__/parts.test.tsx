import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PartsCard, coverLabel, newKey } from '../src/components/Parts';
import * as staff from '../src/api/staff';

jest.mock('../src/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), warning: jest.fn(), failure: jest.fn() }));
jest.mock('../src/config', () => ({ API_URL: 'https://api.example.test/api', DEFAULT_COMPANY: '', EAS_PROJECT_ID: '', apiIsSecure: () => true }));
jest.mock('../src/api/staff');

const base = { assetId: 1, serial: 'A-1', warehouse: 'SVC', returnedQty: 0, oldSerial: null, newSerial: null, reason: 'Worn out', coverageNote: null, unitPrice: null };
const parts = [
  { ...base, id: 1, source: 'Portal', itemCode: 'GK-1', description: 'Gasket Kit', quantity: 2, issuedQty: 0, netQty: 0, coverage: 'Chargeable', chargeable: true, state: 'Recorded', stockEffect: 'Portal stock' },
  { ...base, id: 2, source: 'SAP', itemCode: 'SAP-BELT', description: 'Belt', warehouse: 'W1', quantity: 1, issuedQty: 1, netQty: 1, coverage: 'AMC', chargeable: false, state: 'Issued', stockEffect: 'Usage record only (SAP is not changed)' },
];
const wrap = (ui: React.ReactElement) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

describe('PartsCard', () => {
  beforeEach(() => {
    (staff.getParts as jest.Mock).mockResolvedValue({ number: 'T-1', state: 'In progress', canEdit: true, parts });
    (staff.searchSpares as jest.Mock).mockResolvedValue({ items: [], sapAvailable: true, sapMessage: null });
  });
  it('shows the source of each part, the coverage the server decided, and that SAP is never changed', async () => {
    await render(wrap(<PartsCard id={5} canEdit machines={[{ id: 1, label: 'Chiller · A-1' }]} />));
    await waitFor(() => expect(screen.getByText('Gasket Kit')).toBeTruthy());
    expect(screen.getByText('Portal')).toBeTruthy();
    expect(screen.getByText('SAP')).toBeTruthy();
    expect(screen.getByText('Chargeable')).toBeTruthy();
    expect(screen.getByText('Covered · AMC')).toBeTruthy();
    expect(screen.getByText('Usage record only (SAP is not changed)')).toBeTruthy();
    expect(screen.getAllByText('Issue')).toHaveLength(1);          // only the portal part can be issued from stock
  });
  it('issues a portal part once per tap with a fresh request key', async () => {
    (staff.partAction as jest.Mock).mockResolvedValue({ part: parts[0] });
    await render(wrap(<PartsCard id={5} canEdit machines={[{ id: 1, label: 'Chiller · A-1' }]} />));
    await waitFor(() => expect(screen.getByText('Issue')).toBeTruthy());
    await fireEvent.press(screen.getByText('Issue'));
    await waitFor(() => expect(staff.partAction).toHaveBeenCalledTimes(1));
    expect((staff.partAction as jest.Mock).mock.calls[0].slice(0, 3)).toEqual([5, 1, 'issue']);
    expect((staff.partAction as jest.Mock).mock.calls[0][3]).toMatch(/^[A-Za-z0-9]{8,40}$/);
  });
  it('hides every action when the visit is not editable', async () => {
    await render(wrap(<PartsCard id={5} canEdit={false} machines={[]} />));
    await waitFor(() => expect(screen.getByText('Gasket Kit')).toBeTruthy());
    expect(screen.queryByText('Issue')).toBeNull();
    expect(screen.queryByText('Add spare part')).toBeNull();
  });
});

describe('helpers', () => {
  it('request keys are unique and accepted by the server rule (8-40 safe characters)', () => {
    const a = newKey(), b = newKey();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9]{8,40}$/);
  });
  it('labels coverage', () => {
    expect(coverLabel({ chargeable: true, coverage: 'Chargeable' })).toBe('Chargeable');
    expect(coverLabel({ chargeable: false, coverage: 'Warranty' })).toBe('Covered · Warranty');
  });
});
