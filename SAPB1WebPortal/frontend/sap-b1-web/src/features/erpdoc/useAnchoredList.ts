import { useLayoutEffect, useState, type RefObject } from 'react';

/** Position a list against its field, using the same viewport rules for every picker. */
export function useAnchoredList(anchor: RefObject<HTMLElement | null>, popup: RefObject<HTMLElement | null>, open: boolean) {
  const [style, setStyle] = useState({left: 8, top: 8, width: 240, maxHeight: 240, visibility: 'hidden' as 'hidden' | 'visible'});
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const field = anchor.current, menu = popup.current;
      if (!field || !menu) return;
      const r = field.getBoundingClientRect();
      const dialog = field.closest('dialog');
      const bounds = dialog?.getBoundingClientRect();
      const topLimit = Math.max(8, bounds ? bounds.top + 8 : 8);
      const bottomLimit = Math.min(window.innerHeight - 8, bounds ? bounds.bottom - 8 : window.innerHeight - 8);
      const width = Math.min(r.width, Math.max(1, window.innerWidth - 16));
      const below = Math.max(0, bottomLimit - r.bottom - 4);
      const above = Math.max(0, r.top - topLimit - 4);
      const needed = Math.min(240, Math.max(38, menu.scrollHeight + 2));
      const flip = below < needed && above > below;
      const maxHeight = Math.max(1, Math.min(240, flip ? above : below));
      const height = Math.min(needed, maxHeight);
      const next = {left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        top: flip ? Math.max(8, r.top - height - 4) : r.bottom + 4,
        width, maxHeight, visibility: (r.bottom <= topLimit || r.top >= bottomLimit ? 'hidden' : 'visible') as 'hidden' | 'visible'};
      setStyle(old => Object.keys(next).every(k => old[k as keyof typeof old] === next[k as keyof typeof next]) ? old : next);
    }
    place();
    const observer = new ResizeObserver(place);
    if (popup.current) observer.observe(popup.current);
    if (anchor.current) observer.observe(anchor.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [anchor, popup, open]);
  return style;
}
