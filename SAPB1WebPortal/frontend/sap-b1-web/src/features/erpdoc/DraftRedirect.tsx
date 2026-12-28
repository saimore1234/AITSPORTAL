import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { erp, erpError } from '../../api/erp';
import { Alert, Skeleton } from './ui';

/** Old/shared /erp/draft/:id links land in the draft's own module (Sales or Purchasing) so the right menu stays active. */
export default function DraftRedirect() {
  const { id = '' } = useParams();
  const [area, setArea] = useState<string>(); const [err, setErr] = useState('');
  useEffect(() => { erp.draft(Number(id)).then((d) => setArea(d.area)).catch((e) => setErr(erpError(e))); }, [id]);
  if (err) return <div className="ed-page"><Alert>{err}</Alert></div>;
  return area ? <Navigate to={`/${area}/draft/${id}`} replace /> : <div className="ed-page"><Skeleton rows={4} /></div>;
}
