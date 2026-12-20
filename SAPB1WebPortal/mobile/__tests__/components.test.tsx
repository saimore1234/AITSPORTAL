import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { OtpBoxes } from '../src/components/Otp';
import { Timeline } from '../src/components/Timeline';
import { Button } from '../src/components/ui';
import type { Step } from '../src/api/types';

jest.mock('../src/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), warning: jest.fn(), failure: jest.fn() }));
jest.mock('../src/config', () => ({ API_URL: 'https://api.example.test/api', DEFAULT_COMPANY: '', EAS_PROJECT_ID: '', apiIsSecure: () => true }));

const steps: Step[] = [
  { key: 'raised', label: 'Request received', at: '2026-05-01T08:00:00', status: 'done' },
  { key: 'assigned', label: 'Technician assigned', at: null, status: 'skipped' },
  { key: 'onsite', label: 'Technician on site', at: null, status: 'current' },
  { key: 'closed', label: 'Closed', at: null, status: 'pending' },
];

describe('Timeline', () => {
  it('describes each step by what was really recorded', async () => {
    await render(<Timeline steps={steps} />);
    expect(screen.getByLabelText(/Request received, completed, /)).toBeTruthy();
    expect(screen.getByLabelText('Technician assigned, not recorded')).toBeTruthy();   // a skipped step has no time and is not "completed"
    expect(screen.getByLabelText('Technician on site, in progress')).toBeTruthy();
    expect(screen.getByLabelText('Closed, pending')).toBeTruthy();
  });
});

describe('OtpBoxes', () => {
  function Harness({ done }: { done: (v: string) => void }) { const [v, set] = useState(''); return <OtpBoxes value={v} onChange={set} onComplete={done} autoFocus={false} />; }
  it('keeps digits only and reports completion once six are typed', async () => {
    const done = jest.fn();
    await render(<Harness done={done} />);
    const input = screen.getByLabelText('Six digit verification code');
    await fireEvent.changeText(input, '12a34');
    expect(done).not.toHaveBeenCalled();
    await fireEvent.changeText(input, '123456');
    expect(done).toHaveBeenCalledWith('123456');
  });
});

describe('Button', () => {
  it('does nothing while disabled and says why', async () => {
    const press = jest.fn();
    await render(<Button title="Check out" onPress={press} disabled why="Every machine needs photos." />);
    await fireEvent.press(screen.getByLabelText('Check out'));
    expect(press).not.toHaveBeenCalled();
    expect(screen.getByText('Every machine needs photos.')).toBeTruthy();
  });
  it('does not fire while loading (no double submit)', async () => {
    const press = jest.fn();
    await render(<Button title="Send" onPress={press} loading />);
    await fireEvent.press(screen.getByLabelText('Send'));
    expect(press).not.toHaveBeenCalled();
  });
});
