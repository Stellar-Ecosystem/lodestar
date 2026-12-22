'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { ServiceEntry } from '@/lib/types';
import { fetchServiceById } from '@/lib/contract';
import ServiceCard from '@/components/ServiceCard';

export default function ServiceDetailPage() {
  const { id } = useParams<{ id: string }>();

  const [service, setService] = useState<ServiceEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadInFlight = useRef(false);
  const latestLoad = useRef(0);

  const load = useCallback(async (isCancelled: () => boolean = () => false) => {
    if (!id || loadInFlight.current) return;
    loadInFlight.current = true;
    const loadId = ++latestLoad.current;
    const isCurrent = () => loadId === latestLoad.current && !isCancelled();

    const numericId = Number(id);
    if (!Number.isFinite(numericId)) {
      setError('Invalid service id');
      setLoading(false);
      loadInFlight.current = false;
      return;
    }

    setLoading(true);
    setError(null);
    setService(null);

    try {
      const data = await fetchServiceById(numericId);
      if (isCurrent()) setService(data);
    } catch (err) {
      if (isCurrent()) {
        setError(err instanceof Error ? err.message : 'Failed to load service');
      }
    } finally {
      if (loadId === latestLoad.current) loadInFlight.current = false;
      if (isCurrent()) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    // A new detail URL must never keep showing the previous service while
    // its registry record loads, and a late response for the old ID must
    // not overwrite the new one.
    loadInFlight.current = false;
    latestLoad.current += 1;
    load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12">
        <div className="card p-8 h-64 animate-pulse bg-border/40 mb-6" />
      </div>
    );
  }

  if (error || !service) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center">
        <p className="text-error text-sm mb-4">{error ?? 'Service not found'}</p>
        <div className="flex justify-center gap-3 flex-wrap">
          <Link href="/registry" className="btn-secondary px-5 py-2.5 text-sm">
            Back to registry
          </Link>
          <button
            onClick={() => load()}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-12">
      <Link
        href="/registry"
        className="text-sm text-secondary hover:text-primary transition-colors mb-8 inline-block"
      >
        ← All services
      </Link>

      <ServiceCard service={service} />

      <p className="text-xs text-secondary mt-4" data-testid="service-provenance">
        On-chain service ID #{service.id} · Fields shown from the registry
        record fetched for this detail page.
      </p>
    </div>
  );
}

