'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { AgentEntry } from '@/lib/types';
import ScoreBadge from './ScoreBadge';

function truncateAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

interface Props {
  agent: AgentEntry;
  rank?: number;
  /** Confirmed score event time in Unix seconds, when supplied by the source. */
  scoreTimestamp?: number;
}

export default function AgentCard({ agent: incoming, rank, scoreTimestamp }: Props) {
  // A lower score can be legitimate. Order snapshots by freshness, never by score.
  const [confirmed, setConfirmed] = useState({ agent: incoming, scoreTimestamp });
  const previous = confirmed.agent;
  const older = incoming.address === previous.address && (
    Number(incoming.last_active) < Number(previous.last_active) ||
    (confirmed.scoreTimestamp !== undefined && scoreTimestamp !== undefined &&
      scoreTimestamp < confirmed.scoreTimestamp)
  );
  if (!older && (incoming !== previous || scoreTimestamp !== confirmed.scoreTimestamp)) {
    setConfirmed({ agent: incoming, scoreTimestamp });
  }
  const agent = older ? previous : incoming;
  const timestamp = older ? confirmed.scoreTimestamp : scoreTimestamp;
  const totalPayments = Number(agent.total_payments);
  const successRate =
    totalPayments > 0
      ? Math.round((Number(agent.successful_payments) / totalPayments) * 100)
      : null;

  return (
    <div className={`card min-w-0 p-4 sm:p-6 flex flex-col gap-4 fade-in ${agent.flagged ? 'border-error/40' : ''}`}>
      
      <div className="flex flex-wrap items-start justify-between gap-2">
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
        <div>
          <ScoreBadge score={agent.score} />
          {timestamp !== undefined && Number.isFinite(new Date(timestamp * 1000).getTime()) && (
            <time className="block text-xs text-secondary" dateTime={new Date(timestamp * 1000).toISOString()}>
              Score as of {new Date(timestamp * 1000).toISOString()}
            </time>
          )}
        </div>
      </div>

      
      <p className="text-sm text-secondary leading-relaxed line-clamp-2">
        {agent.description}
      </p>

      
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

      
      <div className="border-t border-border pt-3 mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-secondary">Ledger #{Number(agent.registered_at).toLocaleString()}</span>
        <Link
          href={`/agents/${agent.address}`}
          className="text-xs text-accent hover:underline font-medium"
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
