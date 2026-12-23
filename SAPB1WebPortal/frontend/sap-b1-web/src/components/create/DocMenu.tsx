import {
  useRef,
  useState,
  useId,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import "./document-controls.css";

export function DocMenu({
  children,
  more = false,
  label = "Create",
}: {
  children: ReactNode;
  more?: boolean;
  label?: string;
}) {
  const [open, set] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const el = panel.current,
      anchor = trigger.current;
    if (!open || !el || !anchor) return;
    function place() {
      const a = anchor!.getBoundingClientRect(),
        w = el!.offsetWidth,
        h = el!.offsetHeight;
      el!.style.left =
        Math.max(8, Math.min(a.right - w, innerWidth - w - 8)) + "px";
      el!.style.top =
        Math.max(
          8,
          Math.min(
            innerHeight - h - 8,
            a.bottom + h + 12 <= innerHeight ? a.bottom + 5 : a.top - h - 5
          )
        ) + "px";
    }
    function outside(e: Event) {
      if (
        !anchor!.contains(e.target as Node) &&
        !el!.contains(e.target as Node)
      )
        set(false);
    }
    place();
    el.querySelector<HTMLElement>("button,a")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={more ? "doc-secondary" : "doc-primary"}
        aria-label={more ? "More actions" : label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => set(!open)}
      >
        {more ? (
          <MoreHorizontal size={17} />
        ) : (
          <>
            {label}
            <ChevronDown size={14} />
          </>
        )}
      </button>
      {open &&
        createPortal(
          <div
            className="doc-popup"
            id={id}
            ref={panel}
            onClick={(e) => {
              e.stopPropagation();
              set(false);
            }}
            onKeyDown={(e) => {
              const items = Array.from(
                panel.current!.querySelectorAll<HTMLElement>("a,button")
              );
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                set(false);
                trigger.current?.focus();
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                items[
                  (items.indexOf(document.activeElement as HTMLElement) +
                    (e.key === "ArrowDown" ? 1 : -1) +
                    items.length) %
                    items.length
                ]?.focus();
              }
            }}
          >
            {children}
          </div>,
          trigger.current?.closest("dialog") ?? document.body
        )}
    </>
  );
}
