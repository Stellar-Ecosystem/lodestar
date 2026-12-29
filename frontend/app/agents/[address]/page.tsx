'use client';

import { useEffect, useState, useLayoutEffect, useRef, ChangeEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { AgentEntry, SpendingPolicy } from '@/lib/types';
import { scoreTier, TIER_LABELS } from '@/lib/types';
import ScoreBadge from '@/components/ScoreBadge';
import SpendingPolicyDisplay from '@/components/SpendingPolicy';
import { fetchAgentEligibility } from '@/lib/contract';
import { useWallet } from '@/components/WalletContext';
import { kitSignTransaction } from '@/lib/wallet';
import { ScoreHistoryChart } from '@/components/ScoreHistoryChart';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

const ACCESS_TIERS = [
  { label: 'Basic services', minScore: 0 },
  { label: 'Standard services', minScore: 300 },
  { label: 'Premium services', minScore: 600 },
  { label: 'Elite services', minScore: 900 },
];

/** Build an unsigned tx XDR from the backend, sign with wallet, submit. */
async function walletSignAndSubmit(
  address: string,
  callerAddress: string,
  action: string,
  params: Record<string, unknown>,
  checkWallet: () => void
): Promise<void> {
  // 1. Build unsigned XDR
  const buildRes = await fetch(`${API}/api/agents/${address}/build-tx`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-caller-address': callerAddress,
    },
    body: JSON.stringify({ action, ...params }),
  });
  const buildData = await buildRes.json();
  if (!buildRes.ok) throw new Error(buildData.error ?? 'Failed to build transaction');

  // 2. Sign with wallet (Freighter)
  checkWallet();
  const signedXdr = await kitSignTransaction(buildData.xdr);

  checkWallet();
  // 3. Submit signed XDR
  const submitRes = await fetch(`${API}/api/agents/${address}/submit-signed-tx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signedXdr }),
  });
  const submitData = await submitRes.json();
  if (!submitRes.ok) throw new Error(submitData.error ?? 'Failed to submit transaction');
}

export default function AgentProfilePage() {
  const { address } = useParams<{ address: string }>();
  const { address: walletAddress } = useWallet();
  const [agent, setAgent] = useState<AgentEntry | null>(null);
  const [policy, setPolicy] = useState<SpendingPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const activeWallet = useRef(walletAddress);
  useLayoutEffect(() => {
    activeWallet.current = walletAddress;
  }, [walletAddress]);
  const [copied, setCopied] = useState(false);

  const [customMinScore, setCustomMinScore] = useState(0);
  const [isEligible, setIsEligible] = useState<boolean | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [checkingEligibility, setCheckingEligibility] = useState(false);

  useEffect(() => {
    if (!address) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    async function load() {
      try {
        const res = await fetch(`${API}/api/agents/${address}`, { signal: controller.signal });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || data.error) throw new Error(data.error ?? 'Could not load spending policy');
        setAgent(data.agent ?? data);
        setPolicy(data.policy ?? null);
        setLoadedFor(walletAddress);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Could not reach the Lodestar backend');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [address, walletAddress, reloadCount]);

  const policyLoading = loading || (loadedFor !== walletAddress && !error);

  function copyAddress() {
    if (!agent) return;
    navigator.clipboard.writeText(agent.address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const checkEligibility = async () => {
    if (!address) return;
    setCheckingEligibility(true);
    setEligibilityError(null);
    try {
      const data = await fetchAgentEligibility(address, customMinScore);
      setIsEligible(data.eligible);
    } catch (err) {
      console.error('Failed to check eligibility:', err);
      setEligibilityError('Failed to check eligibility');
    } finally {
      setCheckingEligibility(false);
    }
  };

  if (loading && !agent) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <p role="status" className="text-sm sm:text-base break-words">Loading agent and spending policy…</p>
        <div className="card p-8 h-64 animate-pulse bg-border/40 mb-6" />
        <div className="card p-8 h-40 animate-pulse bg-border/40" />
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-24 text-center">
        <p role="alert" className="text-error text-sm mb-4 break-words">{error ?? 'Agent not found'}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setReloadCount((count) => count + 1)}
            className="btn-primary max-w-full whitespace-normal"
          >
            Retry loading spending policy
          </button>
          <Link href="/agents" className="btn-secondary px-5 py-2.5 text-sm max-w-full">
            Back to agents
          </Link>
        </div>
      </div>
    );
  }

  const handlePolicyUpdate = async (params: {
    maxPerTxStroops: string;
    maxPerDayStroops: string;
    allowedCategories: string[];
    minScoreToEarn: number;
  }) => {
    if (!address || !walletAddress) throw new Error('Wallet not connected');
    const checkWallet = () => {
      if (activeWallet.current !== walletAddress) {
        throw new Error('Wallet changed. Reconnect the agent owner wallet before saving.');
      }
    };
    checkWallet();
    await walletSignAndSubmit(address, walletAddress, 'update_policy', {
      maxPerTxStroops: params.maxPerTxStroops,
      maxPerDayStroops: params.maxPerDayStroops,
      allowedCategories: params.allowedCategories,
      minScoreToEarn: params.minScoreToEarn,
    }, checkWallet);
    setReloadCount((count) => count + 1);
  };

  const totalPayments = Number(agent.total_payments);
  const successfulPayments = Number(agent.successful_payments);
  const failedPayments = Number(agent.failed_payments);

  const successRate =
    totalPayments > 0
      ? Math.round((successfulPayments / totalPayments) * 100)
      : null;

  const tier = scoreTier(agent.score);
  const totalVolumeStroops = BigInt(agent.total_volume_stroops);
  const usdcWhole = totalVolumeStroops / 10_000_000n;
  const usdcCents = totalVolumeStroops % 10_000_000n;
  const totalVolumeUsdc = `${usdcWhole}.${String(usdcCents).padStart(7, '0').slice(0, 4)}`;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
      <Link
        href="/agents"
        className="text-sm text-secondary hover:text-primary transition-colors mb-8 inline-block"
      >
        ← All agents
      </Link>

      {/* Profile header */}
      <div className="card p-4 sm:p-8 mb-6">
        <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight mb-2">{agent.name}</h1>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={`${EXPLORER_URL}/account/${agent.address}`}
                target="_blank"
                rel="noopener noreferrer"
                title={agent.address}
                className="mono text-sm text-secondary hover:text-primary transition-colors min-w-0 max-w-full truncate"
              >
                {agent.address}
              </a>
              <button
                onClick={copyAddress}
                className="text-xs text-secondary hover:text-primary transition-colors shrink-0"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:gap-6">
            <ScoreHistoryChart
              currentScore={agent.score}
              totalPayments={totalPayments}
              successfulPayments={successfulPayments}
              failedPayments={failedPayments}
            />
            <ScoreBadge score={agent.score} size="md" />
          </div>
        </div>

        <p className="text-sm text-secondary leading-relaxed mb-6">{agent.description}</p>

        {/* Flagged / inactive banner */}
        {(agent.flagged || !agent.active) && (
          <div className="bg-error/5 border border-error/20 rounded-lg px-4 py-3 mb-6">
            {agent.flagged && (
              <p className="text-sm text-error font-medium">
                Flagged: {agent.flag_reason || 'No reason provided'}
              </p>
            )}
            {!agent.active && !agent.flagged && (
              <p className="text-sm text-secondary">This agent has been deactivated.</p>
            )}
          </div>
        )}

        {/* Score bar */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-secondary">Credit score</span>
            <span className="mono text-sm font-semibold">{agent.score} / 1000</span>
          </div>
          <div className="w-full bg-border rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all ${
                tier === 'elite'
                  ? 'bg-amber-500'
                  : tier === 'trusted'
                  ? 'bg-emerald-500'
                  : tier === 'established'
                  ? 'bg-violet-500'
                  : tier === 'building'
                  ? 'bg-blue-500'
                  : 'bg-gray-400'
              }`}
              style={{ width: `${(agent.score / 1000) * 100}%` }}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-secondary mt-1.5">
            <span>New</span>
            <span>Building</span>
            <span>Established</span>
            <span>Trusted</span>
            <span>Elite</span>
          </div>
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <StatCard label="Total payments" value={totalPayments.toLocaleString()} />
          <StatCard
            label="Successful"
            value={successfulPayments.toLocaleString()}
            color="success"
          />
          <StatCard
            label="Failed"
            value={failedPayments.toLocaleString()}
            color={failedPayments > 0 ? 'error' : undefined}
          />
          <StatCard
            label="Success rate"
            value={successRate !== null ? `${successRate}%` : '—'}
            color={successRate !== null && successRate >= 90 ? 'success' : undefined}
          />
        </div>
      </div>

      {/* Spending policy */}
      {policyLoading && (
        <p role="status" className="mb-6 text-sm sm:text-base break-words">
          Loading spending policy for the current wallet
          {walletAddress
            ? ` (${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)})`
            : ''}
          …
        </p>
      )}
      {error && !policyLoading && (
        <div className="card p-6 mb-6">
          <p role="alert" className="mb-3">{error}</p>
          <button type="button" onClick={() => setReloadCount((count) => count + 1)} className="btn-primary">
            Retry loading spending policy
          </button>
        </div>
      )}
      {policy && (
        <div className="mb-6" hidden={policyLoading || Boolean(error)}>
          <SpendingPolicyDisplay
            policy={policy}
            walletAddress={policyLoading || error ? undefined : walletAddress}
            agentOwner={agent.owner}
            onUpdate={handlePolicyUpdate}
          />
        </div>
      )}

      {/* Access level */}
      <div className="card p-6 mb-6">
        <h3 className="font-semibold text-base mb-4">Access Level</h3>
        <div className="space-y-2">
          {ACCESS_TIERS.map(({ label, minScore }) => {
            const eligible = agent.score >= minScore;
            return (
              <div key={minScore} className="flex items-center gap-3">
                <span className={`text-sm ${eligible ? 'text-success' : 'text-secondary'}`}>
                  {eligible ? '✓' : '○'}
                </span>
                <span className={`text-sm ${eligible ? 'text-primary' : 'text-secondary'}`}>
                  {label}
                </span>
                <span className="mono text-xs text-secondary ml-auto">score {minScore}+</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Custom Eligibility Check */}
      <div className="card p-6 mb-6">
        <h3 className="font-semibold text-base mb-4">Custom Eligibility Check</h3>
        <p className="text-sm text-secondary mb-4">
          Verify if this agent meets a specific minimum credit score requirement.
        </p>
        <div className="flex flex-wrap gap-3">
          <input
            type="number"
            value={customMinScore}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setCustomMinScore(Number(e.target.value));
              setIsEligible(null);
            }}
            placeholder="Min score"
            className="input w-36 max-w-full"
            min="0"
            max="1000"
          />
          <button
            onClick={checkEligibility}
            disabled={checkingEligibility}
            className="btn-primary"
          >
            {checkingEligibility ? 'Checking...' : 'Check Eligibility'}
          </button>
        </div>
        {eligibilityError && <p role="alert">{eligibilityError}</p>}
        {isEligible !== null && !checkingEligibility && (
          <div className={`mt-4 p-3 rounded-lg border flex items-center gap-3 fade-in ${
            isEligible ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-600' : 'bg-red-500/5 border-red-500/20 text-red-600'
          }`}>
            <span className="text-lg font-bold">{isEligible ? '✓' : '×'}</span>
            <span className="text-sm font-medium">
              {isEligible 
                ? `Agent is ELIGIBLE for services requiring a score of ${customMinScore}+` 
                : `Agent is NOT ELIGIBLE for services requiring a score of ${customMinScore}+`}
            </span>
          </div>
        )}
      </div>

      {/* Metadata */}
      <div className="card p-5 flex flex-wrap gap-6">
        <MetaItem label="Tier" value={TIER_LABELS[tier]} />
        <MetaItem label="Total volume" value={`$${totalVolumeUsdc} USDC`} />
        <MetaItem label="Registered at ledger" value={`#${Number(agent.registered_at).toLocaleString()}`} />
        <MetaItem label="Last active at ledger" value={`#${Number(agent.last_active).toLocaleString()}`} />
        <MetaItem label="Owner" value={`${agent.owner.slice(0, 6)}…${agent.owner.slice(-4)}`} mono />
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: 'success' | 'error';
}) {
  return (
    <div className="bg-background rounded-lg px-4 py-3 border border-border text-center">
      <div
        className={`mono text-lg font-semibold ${
          color === 'success' ? 'text-success' : color === 'error' ? 'text-error' : 'text-primary'
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-secondary mt-0.5">{label}</div>
    </div>
  );
}

function MetaItem({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs text-secondary mb-0.5">{label}</div>
      <div className={`text-sm font-medium ${mono ? 'mono' : ''}`}>{value}</div>
    </div>
  );
}
