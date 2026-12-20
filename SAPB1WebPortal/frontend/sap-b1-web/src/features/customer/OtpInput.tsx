import { useEffect, useRef } from 'react';

type Props = { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; invalid?: boolean; autoFocus?: boolean };

/** Six single-digit boxes: types forward, Backspace goes back, arrows move, and a pasted code fills every box. The value is never logged or stored. */
export default function OtpInput({ value, onChange, onComplete, disabled, invalid, autoFocus }: Props) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = value.padEnd(6, ' ').split('').slice(0, 6);
  useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);

  function set(next: string, focusAt?: number) {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (focusAt != null) refs.current[Math.min(focusAt, 5)]?.focus();
    if (clean.length === 6) onComplete?.(clean);
  }
  function type(i: number, raw: string) {
    const d = raw.replace(/\D/g, '');
    if (!d) return;
    if (d.length > 1) { set(value.slice(0, i) + d, i + d.length); return; }   // some keyboards autofill the whole code into one box
    const chars = value.padEnd(i, ' ').split('');
    chars[i] = d;
    set(chars.join('').replace(/ /g, ''), i + 1);
  }
  function key(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (value[i]) set(value.slice(0, i) + value.slice(i + 1), i);
      else if (i > 0) set(value.slice(0, i - 1) + value.slice(i), i - 1);
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
  }
  function paste(e: React.ClipboardEvent) {
    const d = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!d) return;
    e.preventDefault();
    set(d, d.length);
  }
  return (
    <div className="cx-otp" data-invalid={invalid ? 'true' : undefined} role="group" aria-label="Six-digit code" onPaste={paste}>
      {digits.map((c, i) => (
        <input key={i} ref={el => { refs.current[i] = el; }} className="cx-otp-box" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`} disabled={disabled} value={c.trim()} data-filled={c.trim() ? 'true' : undefined}
          onChange={e => type(i, e.target.value)} onKeyDown={e => key(i, e)} onFocus={e => e.target.select()} />
      ))}
    </div>
  );
}
