import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { apiClient } from '../../api/client';

/** Shown on a Sales Invoice or an Incoming Payment that originated from a service call; renders nothing for every other document. */
export default function ServiceCallLink({ kind, docEntry }: { kind: 'invoice' | 'payment'; docEntry: number }) {
  const [call, setCall] = useState<{ id: number; number: string }>();
  useEffect(() => {
    let live = true;
    apiClient.get(`/service/billing/by-${kind}/${docEntry}`)
      .then(r => { if (live && r.data.data?.found) setCall({ id: r.data.data.id, number: r.data.data.number }); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [kind, docEntry]);
  if (!call) return null;
  return <Link className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline" to={`/service/calls?id=${call.id}`}><Wrench size={14} /> Service call {call.number}</Link>;
}
