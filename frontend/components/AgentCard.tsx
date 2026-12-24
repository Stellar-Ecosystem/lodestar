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

export interface AgentScoreFreshness {
  /** Wall-clock timestamp (ISO-8601, epoch ms/s, or Date) for the last confirmed score. */
  scoreTimestamp?: string | number | Date | null;
  /** Explicit last confirmed score when a post-payment poll returns stale data. */
  lastConfirmedScore?: number | null;
  /** Marks the latest score response as stale while awaiting on-chain confirmation. */
  isStale?: boolean;
  /** Marker or timestamp updated when a payment completes while this card stays mounted. */
  paymentCompletedAt?: string | number | Date | null;
  /** Optional retry action allowing keyboard users to request a fresh score read. */
  onRefreshScore?: () => void;
  /** Indicates an in-flight manual score refresh. */
  refreshingScore?: boolean;
}

interface Props {
  agent: AgentEntry;
  rank?: number;
  freshness?: AgentScoreFreshness;
}

interface ConfirmedSnapshot {
  address: string;
  score: number;
  ledger: number | null;
  timestampMs: number | null;
  isoTimestamp: string | null;
  displayTimestamp: string;
}

function parseTimestamp(value?: string | number | Date | null): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const ms = value < 1_000_000_000_000 && value >= 1_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatUtcTimestamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

function parseLedger(value?: string | number | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.trunc(parsed);
}

function buildDisplayTimestamp(date: Date | null, ledger: number | null): string {
  if (date) {
    return formatUtcTimestamp(date);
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

function createSnapshot(
  agent: AgentEntry,
  freshness?: AgentScoreFreshness
): ConfirmedSnapshot {
  const safeScore = Number.isFinite(agent.score) ? agent.score : 0;
  const explicitConfirmed =
    freshness?.lastConfirmedScore !== null &&
    freshness?.lastConfirmedScore !== undefined &&
    Number.isFinite(freshness.lastConfirmedScore)
      ? freshness.lastConfirmedScore
      : safeScore;
  const ledger = parseLedger(agent.last_active) ?? parseLedger(agent.registered_at);
  const parsedDate = parseTimestamp(freshness?.scoreTimestamp);

  return {
    address: agent.address,
    score: explicitConfirmed,
    ledger,
    timestampMs: parsedDate ? parsedDate.getTime() : null,
    isoTimestamp: parsedDate ? parsedDate.toISOString() : null,
    displayTimestamp: buildDisplayTimestamp(parsedDate, ledger),
  };
}

export default function AgentCard({ agent, rank, freshness }: Props) {
  const totalPaymentsRaw = Number(agent.total_payments);
  const totalPayments = Number.isFinite(totalPaymentsRaw) ? totalPaymentsRaw : 0;
  const successfulPaymentsRaw = Number(agent.successful_payments);
  const successfulPayments = Number.isFinite(successfulPaymentsRaw) ? successfulPaymentsRaw : 0;
  const successRate =
    totalPayments > 0
      ? Math.round((successfulPayments / totalPayments) * 100)
      : null;

  const registeredLedger = parseLedger(agent.registered_at) ?? 0;

  const [confirmed, setConfirmed] = useState<ConfirmedSnapshot>(() =>
    createSnapshot(agent, freshness)
  );
  const [isStale, setIsStale] = useState<boolean>(() => Boolean(freshness?.isStale));
  const [announcement, setAnnouncement] = useState<string>('');

  const prevRef = useRef<{
    address: string;
    totalPayments: number;
    paymentMarker: string | null;
    stale: boolean;
    pendingPaymentConfirmation: boolean;
    stalePaymentSeq: number;
    confirmed: ConfirmedSnapshot;
  }>({
    address: agent.address,
    totalPayments,
    paymentMarker: normalizeMarker(freshness?.paymentCompletedAt),
    stale: Boolean(freshness?.isStale),
    pendingPaymentConfirmation: false,
    stalePaymentSeq: 0,
    confirmed: createSnapshot(agent, freshness),
  });

  useEffect(() => {
    const incoming = createSnapshot(agent, freshness);
    const safeIncomingScore = Number.isFinite(agent.score) ? agent.score : 0;
    const paymentMarker = normalizeMarker(freshness?.paymentCompletedAt);
    const prev = prevRef.current;

    // Reset baseline without spurious announcements if the card switches to a different agent.
    if (prev.address !== agent.address) {
      const nextStale = Boolean(freshness?.isStale);
      prevRef.current = {
        address: agent.address,
        totalPayments,
        paymentMarker,
        stale: nextStale,
        pendingPaymentConfirmation: false,
        stalePaymentSeq: 0,
        confirmed: incoming,
      };
      setConfirmed(incoming);
      setIsStale(nextStale);
      setAnnouncement('');
      return;
    }

    const paymentCountIncreased = totalPayments > prev.totalPayments;
    const paymentMarkerAdvanced =
      paymentMarker !== null && paymentMarker !== prev.paymentMarker;
    const paymentCompletedWhileMounted = paymentCountIncreased || paymentMarkerAdvanced;

    const ledgerRegressed =
      incoming.ledger !== null &&
      prev.confirmed.ledger !== null &&
      incoming.ledger < prev.confirmed.ledger;
    const timestampRegressed =
      incoming.timestampMs !== null &&
      prev.confirmed.timestampMs !== null &&
      incoming.timestampMs < prev.confirmed.timestampMs;

    const ledgerAdvanced =
      incoming.ledger !== null &&
      (prev.confirmed.ledger === null || incoming.ledger > prev.confirmed.ledger);
    const timestampAdvanced =
      incoming.timestampMs !== null &&
      (prev.confirmed.timestampMs === null || incoming.timestampMs > prev.confirmed.timestampMs);

    const hasFreshConfirmationEvidence =
      !ledgerRegressed &&
      !timestampRegressed &&
      (safeIncomingScore !== prev.confirmed.score || ledgerAdvanced || timestampAdvanced);

    const awaitingPaymentConfirmation =
      (paymentCompletedWhileMounted || prev.pendingPaymentConfirmation) &&
      !hasFreshConfirmationEvidence;

    const detectedStale =
      Boolean(freshness?.isStale) ||
      ledgerRegressed ||
      timestampRegressed ||
      awaitingPaymentConfirmation;

    if (detectedStale) {
      const heldConfirmed: ConfirmedSnapshot =
        freshness?.lastConfirmedScore !== null &&
        freshness?.lastConfirmedScore !== undefined &&
        Number.isFinite(freshness.lastConfirmedScore)
          ? {
              ...prev.confirmed,
              score: freshness.lastConfirmedScore,
              ...(incoming.timestampMs !== null && !timestampRegressed
                ? {
                    timestampMs: incoming.timestampMs,
                    isoTimestamp: incoming.isoTimestamp,
                    displayTimestamp: incoming.displayTimestamp,
                  }
                : {}),
            }
          : prev.confirmed;

      const shouldAnnounce =
        paymentCompletedWhileMounted || !prev.stale || heldConfirmed.score !== prev.confirmed.score;
      const nextStalePaymentSeq = paymentCompletedWhileMounted
        ? prev.stalePaymentSeq + 1
        : prev.stalePaymentSeq;

      prevRef.current = {
        address: agent.address,
        totalPayments,
        paymentMarker,
        stale: true,
        pendingPaymentConfirmation: awaitingPaymentConfirmation,
        stalePaymentSeq: nextStalePaymentSeq,
        confirmed: heldConfirmed,
      };
      setConfirmed(heldConfirmed);
      setIsStale(true);

      if (shouldAnnounce) {
        const prefix = paymentCompletedWhileMounted
          ? nextStalePaymentSeq > 1
            ? `Payment completed for ${agent.name} (update #${nextStalePaymentSeq}); score request returned a stale value.`
            : `Payment completed for ${agent.name}; score request returned a stale value.`
          : `Score request returned a stale value for ${agent.name}.`;
        setAnnouncement(
          `${prefix} Last confirmed score: ${heldConfirmed.score}. Score timestamp: ${heldConfirmed.displayTimestamp}.`
        );
      }
      return;
    }

    const scoreChanged = incoming.score !== prev.confirmed.score;
    const freshnessChanged =
      prev.stale ||
      scoreChanged ||
      incoming.displayTimestamp !== prev.confirmed.displayTimestamp;

    prevRef.current = {
      address: agent.address,
      totalPayments,
      paymentMarker,
      stale: false,
      pendingPaymentConfirmation: false,
      stalePaymentSeq: 0,
      confirmed: incoming,
    };
    setConfirmed(incoming);
    setIsStale(false);

    if (freshnessChanged) {
      setAnnouncement(
        `Score confirmed for ${agent.name}. Last confirmed score: ${incoming.score}. Score timestamp: ${incoming.displayTimestamp}.`
      );
    }
  }, [
    agent,
    freshness,
    totalPayments,
  ]);

  const freshnessGroupLabel = isStale
    ? `Score freshness for ${agent.name}: stale response after recent activity. Last confirmed score ${confirmed.score}, score timestamp ${confirmed.displayTimestamp}.`
    : `Score freshness for ${agent.name}: last confirmed score ${confirmed.score}, score timestamp ${confirmed.displayTimestamp}.`;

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

      <p className="text-sm text-secondary leading-relaxed line-clamp-2">
        {agent.description}
      </p>

      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div
          tabIndex={0}
          role="group"
          aria-label={freshnessGroupLabel}
          data-testid="agent-score-freshness"
          className={`flex-1 min-w-0 rounded-lg px-3 py-2 border text-xs flex flex-wrap items-center justify-between gap-x-3 gap-y-1 [overflow-wrap:anywhere] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            isStale
              ? 'bg-amber-500/10 border-amber-500/40 text-primary'
              : 'bg-background border-border text-secondary'
          }`}
        >
          <span>
            Last confirmed score:{' '}
            <span className="mono font-semibold text-primary" data-testid="last-confirmed-score">
              {confirmed.score}
            </span>
          </span>
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span>Score timestamp:</span>
            {confirmed.isoTimestamp ? (
              <time
                dateTime={confirmed.isoTimestamp}
                className="mono font-medium text-primary"
                data-testid="score-timestamp"
              >
                {confirmed.displayTimestamp}
              </time>
            ) : (
              <span className="mono font-medium text-primary" data-testid="score-timestamp">
                {confirmed.displayTimestamp}
              </span>
            )}
            {isStale && (
              <span
                data-testid="score-stale-indicator"
                className="rounded px-1.5 py-0.5 text-[11px] font-semibold bg-amber-500/20 text-amber-800 dark:text-amber-200"
              >
                Stale
              </span>
            )}
          </span>
        </div>

        {freshness?.onRefreshScore && (
          <button
            type="button"
            onClick={freshness.onRefreshScore}
            disabled={Boolean(freshness.refreshingScore)}
            aria-label={`Refresh score for ${agent.name}`}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-border bg-background hover:bg-border/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
          >
            {freshness.refreshingScore ? 'Refreshing…' : 'Refresh score'}
          </button>
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label={`Score freshness status for ${agent.name}`}
        className="sr-only"
      >
        {announcement}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat label="Payments" value={totalPayments.toLocaleString('en-US')} />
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
          Ledger #{registeredLedger.toLocaleString('en-US')}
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
