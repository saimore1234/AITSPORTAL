import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const ease = [0.22, 1, 0.36, 1] as const;
export function PageMotion({ children, id }: { children: ReactNode; id: string }) {
  const reduced = useReducedMotion();
  return <motion.div key={id} className="cx-page-motion" initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .38, ease }}>{children}</motion.div>;
}
export function Counter({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (reduced) { setShown(value); return; }
    let frame = 0; const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 650);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return <span aria-label={String(value)} aria-hidden="true">{shown}</span>;
}
export function CustomerIntro() {
  return <div className="cx-intro" aria-hidden="true"><div className="cx-intro-ring" /><img src="/aits-logo.jpeg" alt="" /><b>AITS Service</b></div>;
}
export function Skeleton() {
  return <div className="cx-skeleton" role="status" aria-label="Loading your service workspace"><div /><div /><div /><span className="sr-only">Loading your service workspace</span></div>;
}
export function shouldIntroduce() {
  try {
    if (sessionStorage.getItem('cx_intro_seen') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return true;
  } catch { return false; }
}
