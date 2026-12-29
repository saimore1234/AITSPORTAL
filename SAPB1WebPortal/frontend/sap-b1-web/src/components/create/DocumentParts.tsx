import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loader2, Plus } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

export function DocumentHeading({
  name,
  back,
  busy,
  disabled,
  children,
}: {
  name: string;
  back: string;
  busy: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const { user } = useAuth();
  return (
    <div className="doc-heading doc-fixed-actions">
      <div>
        <h1>
          New {name} <span className="doc-status">Not saved</span>
        </h1>
        <p className="text-sm text-ink-secondary">
          Portal draft ({user?.companyName || user?.company})
        </p>
      </div>
      <div className="doc-tools">
        {children}
        <Link className="doc-secondary" to={back}>
          Cancel
        </Link>
        <button
          type="submit"
          form="portal-doc"
          className="doc-primary"
          disabled={busy || disabled}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border p-4 space-y-3">
      <div>
        <h2 className="font-semibold text-ink-primary">{title}</h2>
        {hint && <p className="text-xs text-ink-tertiary">{hint}</p>}
      </div>
      {children}
    </section>
  );
}
export function ItemGrid({
  count,
  quantity,
  loading,
  add,
  hint,
  children,
}: {
  count: number;
  quantity: number | string;
  loading?: boolean;
  add?: () => void;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <Section title="Items" hint={hint}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-ink-secondary">
          {count} line{count === 1 ? "" : "s"} · total quantity {quantity}{" "}
          {loading && <Loader2 className="inline h-4 w-4 animate-spin" />}
        </span>
        {add && (
          <button type="button" onClick={add} className="doc-secondary">
            <Plus size={15} />
            Add line
          </button>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table
          aria-label="Document items"
          className="w-full text-sm doc-item-grid"
        >
          {children}
        </table>
      </div>
    </Section>
  );
}

export function DocumentTabs({details, contact, terms, more, connections, activities, notes}: {
  details: ReactNode
  contact?: ReactNode
  terms?: ReactNode
  more: ReactNode
  connections?: ReactNode
  activities?: ReactNode
  notes?: ReactNode
}) {
  const [active, select] = useState("Details")
  const panels = Object.entries({
    Details: details,
    "Address & Contact": contact,
    Terms: terms,
    "More Info": more,
    Activities: activities,
    Notes: notes,
    Connections: connections
  }).filter(([, content]) => content != null)
  return <div className="document-body">
    <div className="document-tabs" role="group" aria-label="Document sections">
      {panels.map(([name]) => <button key={name} type="button"
        aria-pressed={active === name} onClick={() => select(name)}>{name}</button>)}
    </div>
    {panels.map(([name, content]) => <div key={name} hidden={active !== name}
      onInvalidCapture={event => {
        if (active === name) return
        event.preventDefault()
        const field = event.target as HTMLElement
        select(name)
        requestAnimationFrame(() => field.focus())
      }}>{content}</div>)}
  </div>
}
