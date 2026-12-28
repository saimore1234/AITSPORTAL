import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { getSupplierByCode } from '../api/suppliers';
import type { SupplierDetail } from '../types';
import { ErrorState } from '../components/StateViews';
import { DetailSkeleton } from '../components/ui/Skeleton';
import StatusBadge from '../components/StatusBadge';
import Avatar from '../components/ui/Avatar';
import PartyErpCard from '../features/erpdoc/PartyErpCard';
import PartnerTabs from '../components/partners/PartnerTabs';

export default function SupplierDetailPage() {
  const { cardCode = '' } = useParams();
  const [supplier, setSupplier] = useState<SupplierDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    setError(null);
    getSupplierByCode(cardCode)
      .then(setSupplier)
      .catch((err) => setError(err?.response?.data?.message || err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [cardCode]);

  if (loading) return <DetailSkeleton />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!supplier) return null;

  return (
    <div className="space-y-6 max-w-4xl">
      <Link to="/suppliers" className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink-primary">
        <ArrowLeft className="h-4 w-4" />
        Back to Suppliers
      </Link>

      <div className="card">
        <div className="flex items-start gap-4">
          <Avatar name={supplier.cardName || supplier.cardCode} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold text-ink-primary truncate">{supplier.cardName || supplier.cardCode}</h1>
              <StatusBadge active={supplier.active} />
            </div>
            <p className="text-ink-tertiary text-sm mt-0.5">{supplier.cardCode}</p>
          </div>
        </div>
      </div>

      <PartyErpCard doctype="Supplier" code={supplier.cardCode} name={supplier.cardName || ''} />

      <div className="card">
        <PartnerTabs kind="supplier" p={supplier} />
      </div>
    </div>
  );
}

