'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { AgentEntry } from '@/lib/types';
import ScoreBadge from './ScoreBadge';

function truncateAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function toIsoTimestamp(value?: string | number | Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

function formatScoreTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${date.toISOString().slice(11, 19)} UTC`;
}

const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

interface Props {
  agent: AgentEntry;
  rank?: number;
  scoreUpdatedAt?: string | number | Date;
  onRefresh?: () => void | Promise<unknown>;
  isRefreshing?: boolean;
}

export default function AgentCard({
  agent,
  rank,
  scoreUpdatedAt,
  onRefresh,
  isRefreshing = false,
}: Props) {
  const totalPayments = Number(agent.total_payments);
  const successRate =
    totalPayments > 0
      ? Math.round((Number(agent.successful_payments) / totalPayments) * 100)
      : null;

  const [lastConfirmedScore, setLastConfirmedScore] = useState<number | null>(
    Number.isFinite(agent.score) ? agent.score : null
  );
  const [confirmedAt, setConfirmedAt] = useState<string>(() =>
    toIsoTimestamp(scoreUpdatedAt)
  );
  const [localRefreshing, setLocalRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const snapshotRef = useRef(
    `${agent.score}:${agent.total_payments}:${agent.successful_payments}:${agent.last_active}`
  );

  useEffect(() => {
    if (Number.isFinite(agent.score)) {
      setLastConfirmedScore(agent.score);
    }
  }, [agent.score]);

  useEffect(() => {
    if (scoreUpdatedAt !== undefined) {
      setConfirmedAt(toIsoTimestamp(scoreUpdatedAt));
    }
  }, [scoreUpdatedAt]);

  useEffect(() => {
    const nextSnapshot = `${agent.score}:${agent.total_payments}:${agent.successful_payments}:${agent.last_active}`;
    if (nextSnapshot !== snapshotRef.current) {
      snapshotRef.current = nextSnapshot;
      if (scoreUpdatedAt === undefined) {
        setConfirmedAt(new Date().toISOString());
      }
      setRefreshError(null);
    }
  }, [
    agent.score,
    agent.total_payments,
    agent.successful_payments,
    agent.last_active,
    scoreUpdatedAt,
  ]);

  const busy = isRefreshing || localRefreshing;

  async function handleRefresh() {
    if (busy) return;
    setRefreshError(null);
    setLocalRefreshing(true);
    try {
      if (onRefresh) {
        await onRefresh();
      }
      if (scoreUpdatedAt === undefined) {
        setConfirmedAt(new Date().toISOString());
      }
    } catch (err) {
      setRefreshError(
        err instanceof Error ? err.message : 'Unable to refresh score'
      );
    } finally {
      setLocalRefreshing(false);
    }
  }

  return (
    <div className={`card min-w-0 p-4 sm:p-6 flex flex-col gap-4 fade-in ${agent.flagged ? 'border-error/40' : ''}`}>
      
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          {rank !== undefined && <p className="text-xs text-secondary">Rank #{rank}</p>}
          <Link
            href={`/agents/${agent.address}`}
            className="font-semibold text-base leading-snug hover:text-accent transition-colors [overflow-wrap:anywhere] block"
          >
            {agent.name}
          </Link>
          <a
            href={`${EXPLORER_URL}/account/${agent.address}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mono text-xs text-secondary hover:text-primary transition-colors [overflow-wrap:anywhere]"
          >
            {rank === undefined ? truncateAddr(agent.address) : agent.address}
          </a>
        </div>
        <div className="min-w-0 max-w-full">
          <ScoreBadge score={lastConfirmedScore ?? agent.score} />
        </div>
      </div>

      
      <p className="text-sm text-secondary leading-relaxed line-clamp-2 [overflow-wrap:anywhere]">
        {agent.description}
      </p>

      
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
        <Stat label="Payments" value={totalPayments.toLocaleString()} />
        <Stat
          label="Success rate"
          value={successRate !== null ? `${successRate}%` : '—'}
          highlight={successRate !== null && successRate >= 90}
        />
        <Stat
          label="Status"
          value={agent.flagged ? 'Flagged' : agent.active ? 'Active' : 'Inactive'}
          error={agent.flagged || !agent.active}
        />
      </div>

      
      <div
        data-testid="score-freshness"
        className="border-t border-border pt-3 flex flex-wrap items-center justify-between gap-2 min-w-0"
      >
        <div className="min-w-0 flex-1 flex flex-col gap-0.5 text-xs text-secondary [overflow-wrap:anywhere]">
          <span>
            Last confirmed score:{' '}
            <span className="mono font-medium text-primary">
              {lastConfirmedScore !== null ? lastConfirmedScore : '—'}
            </span>
          </span>
          <span>
            Score updated{' '}
            <time dateTime={confirmedAt} className="mono text-primary">
              {formatScoreTimestamp(confirmedAt)}
            </time>
          </span>
          {refreshError && (
            <span role="alert" className="text-error [overflow-wrap:anywhere]">
              {refreshError}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={busy}
          aria-busy={busy}
          className="min-h-[44px] max-w-full px-3 py-2 text-xs font-medium rounded-lg border border-border bg-background hover:bg-border/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-normal text-left sm:text-center [overflow-wrap:anywhere]"
        >
          {busy ? 'Refreshing score…' : 'Refresh score'}
        </button>
      </div>

      
      <div className="border-t border-border pt-3 mt-1 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <span className="text-xs text-secondary [overflow-wrap:anywhere]">
          Ledger #{Number(agent.registered_at).toLocaleString()}
        </span>
        <Link
          href={`/agents/${agent.address}`}
          className="text-xs text-accent hover:underline font-medium min-h-[44px] inline-flex items-center [overflow-wrap:anywhere]"
        >
          View profile →
        </Link>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  highlight,
  error,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  error?: boolean;
}) {
  return (
    <div className="bg-background rounded-lg px-3 py-2 border border-border text-center [overflow-wrap:anywhere]">
      <div
        className={`mono text-sm font-semibold ${
          error ? 'text-error' : highlight ? 'text-success' : 'text-primary'
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-secondary mt-0.5">{label}</div>
    </div>
  );
}
