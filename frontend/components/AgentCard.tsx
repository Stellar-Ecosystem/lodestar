'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { AgentEntry } from '@/lib/types';
import ScoreBadge from './ScoreBadge';

function truncateAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

export interface AgentScoreRecovery {
  /** Last score read failed. The card keeps showing the last confirmed score. */
  error?: string | null;
  /** The latest score request returned a stale value. */
  isStale?: boolean;
  /** Wall-clock timestamp (ISO-8601, epoch ms/s, or Date) for the last confirmed score. */
  confirmedAt?: string | number | Date | null;
  /**
   * Safe retry path. This callback must only re-read the score.
   * It must never submit or repeat a payment.
   */
  onRetryScore?: () => void | Promise<void>;
  /** True while the caller already has a score read in flight. */
  retrying?: boolean;
  /** Marker or timestamp updated when a payment settles while this card stays mounted. */
  paymentCompletedAt?: string | number | Date | null;
}

interface Props {
  agent: AgentEntry;
  rank?: number;
  scoreRecovery?: AgentScoreRecovery;
}

interface ConfirmedScore {
  address: string;
  score: number;
  ledger: number | null;
  timestampMs: number | null;
  isoTimestamp: string | null;
  displayTime: string;
}

function parseTimestamp(value?: string | number | Date | null): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const ms = value >= 1_000_000_000 && value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseLedger(value?: string | number | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.trunc(parsed);
}

function formatDisplayTime(date: Date | null, ledger: number | null): string {
  if (date) {
    const iso = date.toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
  }
  if (ledger !== null) {
    return `ledger #${ledger.toLocaleString('en-US')}`;
  }
  return 'unconfirmed';
}

function normalizeMarker(value?: string | number | Date | null): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return String(value);
}

function createConfirmedScore(agent: AgentEntry, recovery?: AgentScoreRecovery): ConfirmedScore {
  const safeScore = Number.isFinite(agent.score) ? agent.score : 0;
  const ledger = parseLedger(agent.last_active) ?? parseLedger(agent.registered_at);
  const date = parseTimestamp(recovery?.confirmedAt);
  return {
    address: agent.address,
    score: safeScore,
    ledger,
    timestampMs: date ? date.getTime() : null,
    isoTimestamp: date ? date.toISOString() : null,
    displayTime: formatDisplayTime(date, ledger),
  };
}

export default function AgentCard({ agent, rank, scoreRecovery }: Props) {
  const totalPayments = Number(agent.total_payments);
  const safeTotalPayments = Number.isFinite(totalPayments) ? totalPayments : 0;
  const successfulPaymentsRaw = Number(agent.successful_payments);
  const successfulPayments = Number.isFinite(successfulPaymentsRaw) ? successfulPaymentsRaw : 0;
  const successRate =
    safeTotalPayments > 0
      ? Math.round((successfulPayments / safeTotalPayments) * 100)
      : null;

  const recoveryError = scoreRecovery?.error ?? null;
  const recoveryIsStale = Boolean(scoreRecovery?.isStale);
  const paymentMarker = normalizeMarker(scoreRecovery?.paymentCompletedAt);
  const onRetryScore = scoreRecovery?.onRetryScore;
  const callerRetrying = Boolean(scoreRecovery?.retrying);

  const incoming = createConfirmedScore(agent, scoreRecovery);

  const [confirmed, setConfirmed] = useState<ConfirmedScore>(incoming);
  const [stale, setStale] = useState<boolean>(
    recoveryIsStale || Boolean(recoveryError)
  );
  const [announcement, setAnnouncement] = useState('');
  const [retryingLocal, setRetryingLocal] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const previousRef = useRef({
    address: agent.address,
    totalPayments: safeTotalPayments,
    paymentMarker,
    stale: recoveryIsStale || Boolean(recoveryError),
    confirmed: incoming,
  });

  useEffect(() => {
    const next = createConfirmedScore(agent, scoreRecovery);
    const previous = previousRef.current;

    // Switching to another agent is a new context. Reset without stale announcements.
    if (previous.address !== agent.address) {
      const nextStale = recoveryIsStale || Boolean(recoveryError);
      previousRef.current = {
        address: agent.address,
        totalPayments: safeTotalPayments,
        paymentMarker,
        stale: nextStale,
        confirmed: next,
      };
      setConfirmed(next);
      setStale(nextStale);
      setRetryError(null);
      setAnnouncement('');
      return;
    }

    const paymentCountIncreased = safeTotalPayments > previous.totalPayments;
    const paymentMarkerAdvanced =
      paymentMarker !== null && paymentMarker !== previous.paymentMarker;
    const paymentCompletedWhileMounted = paymentCountIncreased || paymentMarkerAdvanced;

    const ledgerRegressed =
      next.ledger !== null &&
      previous.confirmed.ledger !== null &&
      next.ledger < previous.confirmed.ledger;
    const timestampRegressed =
      next.timestampMs !== null &&
      previous.confirmed.timestampMs !== null &&
      next.timestampMs < previous.confirmed.timestampMs;

    const ledgerAdvanced =
      next.ledger !== null &&
      (previous.confirmed.ledger === null || next.ledger > previous.confirmed.ledger);
    const timestampAdvanced =
      next.timestampMs !== null &&
      (previous.confirmed.timestampMs === null ||
        next.timestampMs > previous.confirmed.timestampMs);

    const scoreUnchangedAfterPayment =
      paymentCompletedWhileMounted &&
      next.score === previous.confirmed.score &&
      !ledgerAdvanced &&
      !timestampAdvanced;

    const isStaleResponse =
      recoveryIsStale ||
      Boolean(recoveryError) ||
      ledgerRegressed ||
      timestampRegressed ||
      scoreUnchangedAfterPayment;

    if (isStaleResponse) {
      // Keep the last confirmed score. A stale response must not overwrite it.
      const held = previous.confirmed;
      const shouldAnnounce = paymentCompletedWhileMounted || !previous.stale;

      previousRef.current = {
        address: agent.address,
        totalPayments: safeTotalPayments,
        paymentMarker,
        stale: true,
        confirmed: held,
      };
      setConfirmed(held);
      setStale(true);

      if (shouldAnnounce) {
        const message = recoveryError
          ? `Score refresh failed for ${agent.name}. Showing last confirmed score ${held.score}.`
          : paymentCompletedWhileMounted
          ? `Payment settled for ${agent.name}, but the score request returned a stale value. Showing last confirmed score ${held.score}.`
          : `The score request returned a stale value for ${agent.name}. Showing last confirmed score ${held.score}.`;
        setAnnouncement(`${message} Score timestamp: ${held.displayTime}.`);
      }
      return;
    }

    const recovered = previous.stale || next.score !== previous.confirmed.score;
    previousRef.current = {
      address: agent.address,
      totalPayments: safeTotalPayments,
      paymentMarker,
      stale: false,
      confirmed: next,
    };
    setConfirmed(next);
    setStale(false);
    if (recovered) {
      setAnnouncement(
        `Score confirmed for ${agent.name}. Last confirmed score: ${next.score}. Score timestamp: ${next.displayTime}.`
      );
    }
  }, [
    agent,
    safeTotalPayments,
    paymentMarker,
    recoveryError,
    recoveryIsStale,
    scoreRecovery,
  ]);

  const retrying = retryingLocal || callerRetrying;

  async function handleRetryScore() {
    if (!onRetryScore || retrying || inFlightRef.current) return;
    inFlightRef.current = true;
    setRetryingLocal(true);
    setRetryError(null);
    try {
      // Only re-read the score. This path never sends a payment request.
      await onRetryScore();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Score request failed';
      setRetryError(message);
      setAnnouncement(
        `Score refresh failed for ${agent.name}: ${message}. Last confirmed score: ${confirmed.score}.`
      );
    } finally {
      inFlightRef.current = false;
      setRetryingLocal(false);
    }
  }

  const hasDifferentStaleScore = stale && incoming.score !== confirmed.score;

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
        <ScoreBadge score={confirmed.score} />
      </div>

      <p className="text-xs text-secondary" data-testid="score-freshness">
        Last confirmed score:{' '}
        <span className="mono font-medium text-primary" data-testid="last-confirmed-score">
          {confirmed.score}
        </span>
        {' · '}Score timestamp:{' '}
        {confirmed.isoTimestamp ? (
          <time
            dateTime={confirmed.isoTimestamp}
            className="mono text-primary"
            data-testid="score-timestamp"
          >
            {confirmed.displayTime}
          </time>
        ) : (
          <span className="mono text-primary" data-testid="score-timestamp">
            {confirmed.displayTime}
          </span>
        )}
        {stale && (
          <span
            data-testid="score-stale-indicator"
            className="ml-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold bg-amber-500/20 text-amber-800 dark:text-amber-200"
          >
            Stale
          </span>
        )}
      </p>

      {stale && (
        <div
          data-testid="score-recovery-notice"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs flex flex-col gap-2"
        >
          <p className="text-primary">
            {retryError
              ? `Score refresh failed: ${retryError}.`
              : recoveryError
              ? `Score refresh failed: ${recoveryError}.`
              : hasDifferentStaleScore
              ? `Received stale score ${incoming.score}.`
              : 'The score request returned a stale value.'}{' '}
            Showing last confirmed score{' '}
            <span className="mono font-semibold">{confirmed.score}</span> from{' '}
            <span className="mono">{confirmed.displayTime}</span>.
          </p>
          {onRetryScore && (
            <div>
              <button
                type="button"
                onClick={handleRetryScore}
                disabled={retrying}
                aria-label={`Retry score for ${agent.name}`}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-border bg-background hover:bg-border/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {retrying ? 'Retrying…' : 'Retry score'}
              </button>
            </div>
          )}
        </div>
      )}

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="score-freshness-announcement"
        className="sr-only"
      >
        {announcement}
      </div>

      <p className="text-sm text-secondary leading-relaxed line-clamp-2">
        {agent.description}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat label="Payments" value={safeTotalPayments.toLocaleString('en-US')} />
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
        <span className="text-xs text-secondary">
          Ledger #{(parseLedger(agent.registered_at) ?? 0).toLocaleString('en-US')}
        </span>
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
