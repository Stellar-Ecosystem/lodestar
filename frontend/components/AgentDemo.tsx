'use client';

import { useState, useRef, useEffect } from 'react';
import type { AgentStep } from '@/lib/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

const DEMO_AGENT_ADDRESS = process.env.NEXT_PUBLIC_DEMO_AGENT_ADDRESS ?? '';

export const DEMO_RUN_TIMEOUT_MS = 15_000;

type ServiceNeed = 'weather' | 'search';

interface AttemptedRun {
  serviceName: string;
  price: string;
}

interface AgentDemoProps {
  demoRunTimeoutMs?: number;
}

const SERVICE_OPTIONS: { label: string; value: ServiceNeed }[] = [
  { label: 'Weather', value: 'weather' },
  { label: 'Search', value: 'search' },
];

interface DemoResult {
  data: unknown;
  txHash: string;
  serviceName: string;
  price: string;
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

export default function AgentDemo({
  demoRunTimeoutMs = DEMO_RUN_TIMEOUT_MS,
}: AgentDemoProps = {}) {
  const [need, setNeed] = useState<ServiceNeed>('weather');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState('');
  const [settlementUnknown, setSettlementUnknown] = useState(false);
  const [attempted, setAttempted] = useState<AttemptedRun | null>(null);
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
    if (abortControllerRef.current || settlementUnknown) return;
    returnFocus.current = true;
    let paymentRequested = false;
    let timedOut = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    setRunning(true);
    setSteps([]);
    setResult(null);
    setError('');
    setSettlementUnknown(false);
    setAttempted(null);

    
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
      timeoutId = setTimeout(() => {
        timedOut = true;
        abortControllerRef.current?.abort();
      }, demoRunTimeoutMs);
      const demoRes = await fetch(`${API_URL}/api/demo-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: best.id, category: need }),
        signal,
      });
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }

      if (!demoRes.ok) {
        const errBody = (await demoRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ?? 'Demo request failed');
      }

      const demoData = (await demoRes.json()) as { data: unknown; txHash: string; dataValid: boolean };

      // Gate on the data-quality flag surfaced by the backend.
      // A missing flag (older backend) is treated as valid to stay backwards-compatible.
      const dataValid = demoData.dataValid !== false;

      setResult({
        data: dataValid ? demoData.data : undefined,
        txHash: demoData.txHash,
        serviceName: best.name,
        price: best.price_usdc,
      });

      if (!demoData.txHash) {
        setSettlementUnknown(true);
        setAttempted({ serviceName: best.name, price: best.price_usdc });
      }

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
      const isTimeout = timedOut;
      const isAbort = err.name === 'AbortError' && !isTimeout;
      const message = isTimeout
        ? 'Payment confirmation timed out.'
        : isAbort
          ? 'Agent run was cancelled.'
          : (err instanceof Error ? err.message : 'Agent run failed');
      if (paymentRequested) {
        setSettlementUnknown(true);
        if (best) {
          setAttempted({ serviceName: best.name, price: best.price_usdc });
          setResult((prev) => prev ?? {
            data: undefined,
            txHash: '',
            serviceName: best.name,
            price: best.price_usdc,
          });
        }
        setError(`Settlement unknown. ${message} Check activity before running again.`);
      } else {
        setError(message);
      }
      setSteps((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && last.status === 'active') {
          next[next.length - 1] = {
            ...last,
            status: 'error',
            detail: isTimeout ? 'Timed out' : isAbort ? 'Cancelled' : last.detail,
          };
        }
        return next;
      });

      // Penalise reputation for hard failures (network error, non-2xx response,
      // payment error). Best-effort — swallow any reputation submission errors.
      if (DEMO_AGENT_ADDRESS && best && !isAbort && !isTimeout) {
        await fetch(`${API_URL}/api/reputation/${best.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ positive: false, agent: DEMO_AGENT_ADDRESS }),
        }).catch(() => {});
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      setRunning(false);
      abortControllerRef.current = null;
    }
  }

  function enableNewRun() {
    setSettlementUnknown(false);
    setAttempted(null);
    setError('');
    setResult(null);
    setSteps([]);
  }

  return (
    <div className="card min-w-0 p-4 sm:p-6 flex flex-col gap-6 [overflow-wrap:anywhere]">
      <div>
        <h2 className="font-semibold text-sm mb-4">Agent Simulator</h2>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <select
            aria-label="Agent needs"
            value={need}
            onChange={(e) => setNeed(e.target.value as ServiceNeed)}
            disabled={running || settlementUnknown}
            className="min-w-0 flex-1 border border-border rounded-lg px-2 sm:px-3 py-2.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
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
            disabled={running || settlementUnknown}
            className="btn-accent shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {running ? 'Running…' : 'Run Agent'}
          </button>
          {running && (
            <button
              ref={cancelRef}
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              className="px-4 py-2.5 rounded-lg bg-error/10 text-error border border-error/20 hover:bg-error/20 transition-colors text-sm font-medium shrink-0"
            >
              Stop watching
            </button>
          )}
        </div>
      </div>

      <section aria-labelledby="payment-status-heading">
        <h3 ref={statusRef} tabIndex={-1} id="payment-status-heading" className="font-semibold text-sm">
          Payment status
        </h3>
        <p role="status" className="text-sm">
          {running
            ? steps[steps.length - 1]?.label ?? 'Starting agent…'
            : settlementUnknown
              ? 'Settlement unknown. Check activity before running again.'
              : result
                ? result.txHash
                  ? 'Payment settled.'
                  : 'Settlement unknown. Check activity before running again.'
                : error ? '' : 'Ready to run.'}
        </p>
      </section>

      {/* Steps */}
      {steps.length > 0 && (
        <div className="space-y-3">
          {steps.map((step, i) => (
            <div key={i} className="flex items-start gap-3 fade-in">
              <StepIndicator status={step.status} />
              <div>
                <p className="text-sm">{step.label}</p>
                {step.detail && (
                  <p className="text-xs text-secondary mono mt-0.5">{step.detail}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {error && (
        <div role="alert" className="bg-error/5 border border-error/20 rounded-lg px-4 py-3 text-sm text-error fade-in">
          {error}
        </div>
      )}

      {/* Recovery actions for an unconfirmed payment outcome */}
      {settlementUnknown && (
        <section
          aria-labelledby="payment-recovery-heading"
          className="bg-error/5 border border-error/20 rounded-lg px-4 py-3 text-sm space-y-3 fade-in"
        >
          <h3 id="payment-recovery-heading" className="font-semibold">
            Payment outcome unknown
          </h3>
          <p>
            {attempted
              ? `${attempted.serviceName} · ${attempted.price} USDC was submitted, but the payment could not be confirmed. `
              : 'The payment could not be confirmed. '}
            Check recent activity before starting another run — running again could duplicate the payment.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a
              href="#activity-feed"
              className="btn-secondary text-xs py-1.5 px-4 text-center"
            >
              Check activity
            </a>
            <button
              type="button"
              onClick={enableNewRun}
              className="btn-secondary text-xs py-1.5 px-4"
            >
              I checked activity — enable new run
            </button>
          </div>
        </section>
      )}

      {/* Result */}
      {result && (
        <div className="border border-border rounded-xl p-4 space-y-3 fade-in">
          <p className="text-sm">
            {result.serviceName} · {result.price} USDC {result.txHash ? 'paid' : 'quoted'}
          </p>
          {result.data !== undefined && (
            <>
              <p className="text-sm font-medium">Data received</p>
              <pre className="mono text-xs bg-background rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                {JSON.stringify(result.data, null, 2)}
              </pre>
            </>
          )}
          {result.txHash ? (
            <div className="space-y-2 text-sm">
              <p>Payment reference <span className="mono">{result.txHash}</span></p>
              <a
                href={`${EXPLORER_URL}/tx/${result.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block underline text-accent focus-visible:outline focus-visible:outline-2"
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
