'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import type { ServiceEntry } from '@/lib/types';
import { fetchServiceById } from '@/lib/contract';
import ServiceCard from '@/components/ServiceCard';

function getRegistryReturnHref(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/registry';
  }
  try {
    const target = new URL(value, 'https://lodestar.invalid');
    if (target.origin !== 'https://lodestar.invalid' || target.pathname !== '/registry') {
      return '/registry';
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/registry';
  }
}

export default function ServiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const returnHref = getRegistryReturnHref(searchParams.get('returnTo'));
  const [service, setService] = useState<ServiceEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    const numericId = Number(id);
    setLoading(true);
    setError(null);
    setService(null);

    if (!/^\d+$/.test(id) || !Number.isSafeInteger(numericId) || numericId < 1) {
      setError('Invalid service id');
      setLoading(false);
      return;
    }

    try {
      const data = await fetchServiceById(numericId);
      if (loadId === latestLoad.current) setService(data);
    } catch (err) {
      if (loadId === latestLoad.current) {
        setError(err instanceof Error ? err.message : 'Failed to load service');
      }
    } finally {
      if (loadId === latestLoad.current) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    return () => { latestLoad.current += 1; };
  }, [load]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12" aria-live="polite">
        <div className="card p-8 h-64 animate-pulse bg-border/40 mb-6" />
        <p className="sr-only">Loading service details…</p>
      </div>
    );
  }

  if (error || !service) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center">
        <p className="text-error text-sm mb-4" role="alert">{error ?? 'Service not found'}</p>
        <div className="flex justify-center gap-3 flex-wrap">
          <Link href={returnHref} className="btn-secondary px-5 py-2.5 text-sm">Back to registry</Link>
          <button onClick={() => void load()} className="btn-primary px-5 py-2.5 text-sm" type="button">
            Retry service details
          </button>
        </div>
        <p className="text-xs text-secondary mt-4">
          Retrying reloads registry metadata only. It will not submit a payment.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-12">
      <Link href={returnHref} className="text-sm text-secondary hover:text-primary transition-colors mb-8 inline-block">
        ← All services
      </Link>
      <ServiceCard service={service} />
      <p className="text-xs text-secondary mt-4" data-testid="service-provenance">
        On-chain service ID #{service.id} · Fields shown from the registry record fetched for this detail page.
      </p>
    </div>
  );
}
