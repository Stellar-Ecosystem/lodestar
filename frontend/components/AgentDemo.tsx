'use client';

import { useState, useRef, useEffect } from 'react';
import type { AgentStep } from '@/lib/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

const DEMO_AGENT_ADDRESS = process.env.NEXT_PUBLIC_DEMO_AGENT_ADDRESS ?? '';

type ServiceNeed = 'weather' | 'search';

const SERVICE_OPTIONS: { label: string; value: ServiceNeed }[] = [
  { label: 'Weather', value: 'weather' },
  { label: 'Search', value: 'search' },
];

type TxStatus = 'confirmed' | 'pending' | 'failed' | 'unknown';

interface DemoResult {
  data: unknown;
  txHash: string;
  txStatus?: TxStatus;
  serviceName: string;
  price: string;
}

const TX_STATUS_LABELS: Record<TxStatus, string> = {
  confirmed: 'Confirmed',
  pending: 'Pending',
  failed: 'Failed',
  unknown: 'Unknown',
};

const TX_STATUS_STYLES: Record<TxStatus, string> = {
  confirmed: 'bg-success/10 text-success border-success/20',
  pending: 'bg-amber-100 text-amber-800 border-amber-300',
  failed: 'bg-error/10 text-error border-error/20',
  unknown: 'bg-secondary/10 text-secondary border-border',
};

function normalizeTxStatus(value: unknown): TxStatus | undefined {
  if (value === 'confirmed' || value === 'pending' || value === 'failed' || value === 'unknown') {
    return value;
  }
  return undefined;
}

function statusHeadline(result: DemoResult): string {
  if (!result.txHash) return 'Settlement unknown. Check activity before running again.';
  if (result.txStatus === 'pending') return 'Payment pending.';
  if (result.txStatus === 'confirmed') return 'Payment confirmed.';
  if (result.txStatus === 'failed') return 'Payment failed.';
  if (result.txStatus === 'unknown') return 'Payment status unknown. Check activity before running again.';
  return 'Payment settled.';
}

function StepIndicator({ status }: { status: AgentStep['status'] }) {
  if (status === 'pending')
    return <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-border inline-block shrink-0 mt-1" />;
  if (status === 'active')
    return (
      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full border-2 border-accent border-t-transparent inline-block spinner shrink-0 mt-1" />
    );
  if (status === 'complete')
    return <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-success inline-block shrink-0 mt-1" />;
  return <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-error inline-block shrink-0 mt-1" />;
}

export default function AgentDemo() {
  const [need, setNeed] = useState<ServiceNeed>('weather');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState('');
  const abortControllerRef = useRef<AbortController | null>(null);

  const cancelRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (running && returnFocus.current) cancelRef.current?.focus();
    if (!running && returnFocus.current) {
      returnFocus.current = false;
      if (document.activeElement === document.body) statusRef.current?.focus();
    }
  }, [running]);

  function pushStep(label: string, status: AgentStep['status'], detail?: string) {
    setSteps((prev) => [...prev, { label, status, detail }]);
  }

  function completeLastStep(detail?: string) {
    setSteps((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last) next[next.length - 1] = { ...last, status: 'complete', detail: detail ?? last.detail };
      return next;
    });
  }

  async function runAgent() {
    if (abortControllerRef.current) return;
    returnFocus.current = true;
    let paymentRequested = false;
    setRunning(true);
    setSteps([]);
    setResult(null);
    setError('');

    
    let best: { id: number; name: string; endpoint: string; price_usdc: string; reputation: number } | undefined;

    try {
      abortControllerRef.current = new AbortController();
      const { signal } = abortControllerRef.current;

      // Step 1 — query registry
      pushStep('Querying Lodestar registry…', 'active');
      const servicesRes = await fetch(`${API_URL}/api/services?category=${need}`, { signal });
      const servicesData = (await servicesRes.json()) as { services: Array<{ id: number; name: string; endpoint: string; price_usdc: string; reputation: number }> };
      const services = servicesData.services;
      completeLastStep();

      if (!services || services.length === 0) {
        pushStep('No services found in registry', 'error');
        setError('No services registered for this category. Run the seed script first.');
        setRunning(false);
        return;
      }

      // Step 2 — found services
      pushStep(`Found ${services.length} matching service${services.length > 1 ? 's' : ''}`, 'complete');

      // Step 3 — select best
      best = [...services].sort((a, b) => b.reputation - a.reputation)[0];
      pushStep(`Selected "${best.name}" at $${best.price_usdc} USDC`, 'complete');

      // Step 4 — send payment
      pushStep('Sending x402 payment on Stellar…', 'active');
      await new Promise((r) => setTimeout(r, 800));

      // The backend demo agent handles payment internally
      if (signal.aborted) throw new DOMException('Agent run cancelled', 'AbortError');
      paymentRequested = true;
      const demoRes = await fetch(`${API_URL}/api/demo-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: best.id, category: need }),
        signal,
      });

      if (!demoRes.ok) {
        const errBody = (await demoRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ?? 'Demo request failed');
      }

      const demoData = (await demoRes.json()) as {
        data: unknown;
        txHash: string;
        dataValid: boolean;
        txStatus?: unknown;
      };

      // Gate on the data-quality flag surfaced by the backend.
      // A missing flag (older backend) is treated as valid to stay backwards-compatible.
      const dataValid = demoData.dataValid !== false;

      setResult({
        data: dataValid ? demoData.data : undefined,
        txHash: demoData.txHash,
        txStatus: normalizeTxStatus(demoData.txStatus),
        serviceName: best.name,
        price: best.price_usdc,
      });

      if (!dataValid) {
        // Payment went through but the service returned empty or error data —
        // mark the step as an error and penalise reputation.
        setSteps((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.status === 'active') {
            next[next.length - 1] = { ...last, status: 'error' };
          }
          return next;
        });
        pushStep('Service returned invalid data', 'error');
        setError('The service returned empty or invalid data.');

        if (DEMO_AGENT_ADDRESS) {
          await fetch(`${API_URL}/api/reputation/${best.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ positive: false, agent: DEMO_AGENT_ADDRESS }),
          }).catch(() => {});
        }
        return;
      }

      completeLastStep();

      // Update reputation based on verified data quality, signed on-chain as the
      // demo agent. Best-effort: a missing agent config or the on-chain cooldown
      // shouldn't fail the demo run that already succeeded.
      if (DEMO_AGENT_ADDRESS) {
        await fetch(`${API_URL}/api/reputation/${best.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ positive: true, agent: DEMO_AGENT_ADDRESS }),
          signal,
        }).catch(() => {});
      }
    } catch (err: any) {
      const isAbort = err.name === 'AbortError';
      const message = isAbort ? 'Agent run was cancelled.' :
        (err instanceof Error ? err.message : 'Agent run failed');
      setError(paymentRequested
        ? `Settlement unknown. ${message} Check activity before running again.`
        : message);
      setSteps((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && last.status === 'active') {
          next[next.length - 1] = { ...last, status: 'error', detail: isAbort ? 'Cancelled' : last.detail };
        }
        return next;
      });

      // Penalise reputation for hard failures (network error, non-2xx response,
      // payment error). Best-effort — swallow any reputation submission errors.
      if (DEMO_AGENT_ADDRESS && best && !isAbort) {
        await fetch(`${API_URL}/api/reputation/${best.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ positive: false, agent: DEMO_AGENT_ADDRESS }),
        }).catch(() => {});
      }
    } finally {
      setRunning(false);
      abortControllerRef.current = null;
    }
  }

  return (
    <div className="card min-w-0 w-full max-w-full p-3 sm:p-6 flex flex-col gap-6 [overflow-wrap:anywhere]">
      <div className="min-w-0">
        <h2 className="font-semibold text-sm mb-4">Agent Simulator</h2>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <select
            aria-label="Agent needs"
            value={need}
            onChange={(e) => setNeed(e.target.value as ServiceNeed)}
            disabled={running}
            className="min-h-[44px] w-full min-w-0 flex-1 border border-border rounded-lg px-2 sm:px-3 py-2.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 sm:w-auto"
          >
            {SERVICE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={runAgent}
            disabled={running}
            className="btn-accent min-h-[44px] w-full shrink-0 whitespace-normal text-center disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
          >
            {running ? 'Running…' : 'Run Agent'}
          </button>
          {running && (
            <button
              ref={cancelRef}
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              className="min-h-[44px] w-full shrink-0 whitespace-normal px-4 py-2.5 rounded-lg bg-error/10 text-error border border-error/20 hover:bg-error/20 transition-colors text-sm font-medium sm:w-auto"
            >
              Stop watching
            </button>
          )}
        </div>
      </div>

      <section aria-labelledby="payment-status-heading" className="min-w-0">
        <h3 ref={statusRef} tabIndex={-1} id="payment-status-heading" className="font-semibold text-sm break-words">
          Payment status
        </h3>
        <p role="status" className="text-sm break-words">
          {running
            ? steps[steps.length - 1]?.label ?? 'Starting agent…'
            : result
              ? statusHeadline(result)
              : error ? '' : 'Ready to run.'}
        </p>
      </section>

      {/* Steps */}
      {steps.length > 0 && (
        <div className="space-y-3 min-w-0">
          {steps.map((step, i) => (
            <div key={i} className="flex items-start gap-3 fade-in min-w-0">
              <StepIndicator status={step.status} />
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words">{step.label}</p>
                {step.detail && (
                  <p className="text-xs text-secondary mono mt-0.5 break-words">{step.detail}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {error && (
        <div role="alert" className="bg-error/5 border border-error/20 rounded-lg px-4 py-3 text-sm text-error break-words fade-in">
          {error}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="border border-border rounded-xl p-3 sm:p-4 space-y-3 fade-in min-w-0">
          <p className="text-sm break-words">
            {result.serviceName} · {result.price} USDC {result.txHash ? 'paid' : 'quoted'}
          </p>
          {result.data !== undefined && (
            <>
              <p className="text-sm font-medium">Data received</p>
              <pre className="mono text-xs bg-background rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap break-words">
                {JSON.stringify(result.data, null, 2)}
              </pre>
            </>
          )}
          {result.txHash ? (
            <div className="space-y-2 text-sm min-w-0">
              <div className="space-y-1">
                <p className="text-xs text-secondary">Payment reference</p>
                <p className="mono text-xs sm:text-sm break-all leading-relaxed">{result.txHash}</p>
              </div>
              {result.txStatus && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-secondary">Ledger status:</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${TX_STATUS_STYLES[result.txStatus]}`}
                  >
                    {TX_STATUS_LABELS[result.txStatus]}
                  </span>
                </p>
              )}
              <a
                href={`${EXPLORER_URL}/tx/${result.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block underline text-accent break-words py-1 focus-visible:outline focus-visible:outline-2"
              >
                View transaction on Stellar Explorer
              </a>
            </div>
          ) : (
            <p className="text-sm">Payment reference unavailable.</p>
          )}
        </div>
      )}
    </div>
  );
}
