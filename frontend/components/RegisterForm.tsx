'use client';

import { useState } from 'react';
import type { Category } from '@/lib/types';
import { registerService, type RegisterFormData } from '@/lib/contract';

const CATEGORIES: Category[] = ['search', 'weather', 'finance', 'ai', 'data', 'compute'];

const PRICE_USDC_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const STROOPS_PER_USDC = 10_000_000n;

function parseUsdcToStroops(value: string): bigint | null {
  const s = value.trim();
  if (!PRICE_USDC_REGEX.test(s)) return null;
  const [intPart, fracPart = ''] = s.split('.');
  if (fracPart.length > 7) return null;
  const frac = fracPart.padEnd(7, '0');
  try {
    return BigInt(intPart) * STROOPS_PER_USDC + BigInt(frac);
  } catch {
    return null;
  }
}

function formatStroopsToUsdc(stroops: bigint): string {
  const sign = stroops < 0n ? '-' : '';
  const abs = stroops < 0n ? -stroops : stroops;
  const intPart = abs / STROOPS_PER_USDC;
  const frac = (abs % STROOPS_PER_USDC).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${sign}${intPart.toString()}.${frac}` : `${sign}${intPart.toString()}`;
}

function getPricePrecisionIssue(price: string): { corrected: string } | null {
  const trimmed = price.trim();
  if (!trimmed || !PRICE_USDC_REGEX.test(trimmed)) return null;
  const [, fracPart = ''] = trimmed.split('.');
  if (fracPart.length <= 7) return null;

  const [intPart, rawFrac = ''] = trimmed.split('.');
  const kept = rawFrac.slice(0, 7).padEnd(7, '0');
  const dropped = rawFrac.slice(7);
  const shouldRoundUp = /^[5-9]/.test(dropped);
  let roundedStroops = BigInt(intPart) * STROOPS_PER_USDC + BigInt(kept);
  if (shouldRoundUp) roundedStroops += 1n;
  const minStroops = 1000n;
  if (roundedStroops < minStroops) roundedStroops = minStroops;
  const corrected = formatStroopsToUsdc(roundedStroops);

  return { corrected };
}

const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

interface Props {
  walletAddress: string;
}

interface FormState {
  name: string;
  description: string;
  endpoint: string;
  price_usdc: string;
  category: Category;
}

const EMPTY: FormState = {
  name: '',
  description: '',
  endpoint: '',
  price_usdc: '',
  category: 'search',
};

function validate(f: FormState): Record<string, string> {
  const errors: Record<string, string> = {};

  const trimmedName = f.name.trim();
  if (trimmedName.length < 3 || trimmedName.length > 64)
    errors.name = 'Name must be 3–64 characters';

  const trimmedDescription = f.description.trim();
  if (trimmedDescription.length < 10 || trimmedDescription.length > 256)
    errors.description = 'Description must be 10–256 characters';

  const trimmedEndpoint = f.endpoint.trim();
  if (!trimmedEndpoint.startsWith('https://'))
    errors.endpoint = 'Endpoint must start with https://';
  else if (trimmedEndpoint.length > 256)
    errors.endpoint = 'Endpoint must be at most 256 characters';

  const trimmedPrice = f.price_usdc.trim();
  if (trimmedPrice.length === 0 || trimmedPrice !== f.price_usdc || !PRICE_USDC_REGEX.test(trimmedPrice)) {
    errors.price_usdc = 'Invalid price format';
  } else {
    const stroops = parseUsdcToStroops(trimmedPrice);
    if (stroops === null) {
      errors.price_usdc = 'Price has more than 7 decimal places (max precision is 0.0000001 USDC)';
    } else if (stroops < 1000n) {
      errors.price_usdc = 'Price must be at least 0.0001 USDC';
    }
  }

  return errors;
}

function isFormValid(form: FormState) {
  const stroops = parseUsdcToStroops(form.price_usdc.trim());
  return (
    form.name.trim().length >= 3 &&
    form.name.trim().length <= 64 &&
    form.description.trim().length >= 10 &&
    form.description.trim().length <= 256 &&
    form.endpoint.trim().startsWith('https://') &&
    form.endpoint.trim().length <= 256 &&
    stroops !== null &&
    stroops >= 1000n
  );
}

export default function RegisterForm({ walletAddress }: Props) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [pendingTx, setPendingTx] = useState<{ txHash: string } | null>(null);
  const [result, setResult] = useState<{ txHash: string; id: number } | null>(null);
  const [submitError, setSubmitError] = useState('');

  function set(field: keyof FormState, value: string) {
    const updatedForm = { ...form, [field]: value };
    setForm(updatedForm);

    const errs = validate(updatedForm);
    setErrors(errs);
  }

  const pricePrecisionIssue = getPricePrecisionIssue(form.price_usdc);
  const canSubmit = isFormValid(form) && !submitting;

  function applyPriceCorrection() {
    if (!pricePrecisionIssue) return;
    const updatedForm = { ...form, price_usdc: pricePrecisionIssue.corrected };
    setForm(updatedForm);
    setErrors(validate(updatedForm));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate(form);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    setPendingTx(null);
    try {
      const res = await registerService(form as RegisterFormData, walletAddress);
      setPendingTx({ txHash: res.txHash });

      await new Promise(resolve => setTimeout(resolve, 2000));
      setPendingTx(null);
      setResult(res);
      setForm(EMPTY);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (pendingTx) {
    return (
      <div className="card p-8 text-center fade-in">
        <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
          <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full spinner" />
        </div>
        <h3 className="font-semibold text-lg mb-2">Confirming transaction</h3>
        <p className="text-secondary text-sm mb-4">
          Your registration is being confirmed on the network.
        </p>
        <a
          href={`${EXPLORER_URL}/tx/${pendingTx.txHash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mono text-xs text-accent break-all hover:underline"
        >
          {pendingTx.txHash}
        </a>
      </div>
    );
  }

  if (result) {
    return (
      <div className="card p-8 text-center fade-in">
        <div className="w-10 h-10 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-4">
          <span className="text-success text-xl">✓</span>
        </div>
        <h3 className="font-semibold text-lg mb-2">Service registered</h3>
        <p className="text-secondary text-sm mb-4">
          Your service is now live on the Lodestar registry.
        </p>
        <a
          href={`${EXPLORER_URL}/tx/${result.txHash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mono text-xs text-accent break-all hover:underline"
        >
          {result.txHash}
        </a>
        <div className="mt-6">
          <button onClick={() => setResult(null)} className="btn-secondary">
            Register another
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="card p-8 space-y-5 fade-in">
      <Field
        label="Service Name"
        error={errors.name}
        hint="3–64 characters"
        htmlFor="service-name"
      >
        <input
          id="service-name"
          type="text"
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="My Weather API"
          disabled={submitting}
          className={input(!!errors.name)}
        />
      </Field>

      <Field
        label="Description"
        error={errors.description}
        hint="10–256 characters"
        htmlFor="service-description"
      >
        <textarea
          id="service-description"
          rows={3}
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="Describe what your service does and what data it returns..."
          disabled={submitting}
          className={input(!!errors.description)}
        />
      </Field>

      <Field
        label="Endpoint URL"
        error={errors.endpoint}
        hint="https://, max 256 characters"
        htmlFor="service-endpoint"
      >
        <input
          id="service-endpoint"
          type="url"
          value={form.endpoint}
          onChange={(e) => set('endpoint', e.target.value)}
          placeholder="https://api.example.com/weather"
          disabled={submitting}
          className={`mono ${input(!!errors.endpoint)}`}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Price (USDC)" error={errors.price_usdc} hint="Min 0.0001" htmlFor="service-price">
          <div className="space-y-1.5">
            <input
              id="service-price"
              type="text"
              inputMode="decimal"
              value={form.price_usdc}
              onChange={(e) => set('price_usdc', e.target.value)}
              placeholder="0.001"
              disabled={submitting}
              className={`mono ${input(!!errors.price_usdc)}`}
            />
            {pricePrecisionIssue && (
              <div
                className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200"
                role="status"
                aria-live="polite"
              >
                <p>USDC supports up to 7 decimal places. Use the rounded amount to continue.</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-secondary">Suggested:</span>
                  <code className="mono text-amber-100">{pricePrecisionIssue.corrected} USDC</code>
                  <button
                    type="button"
                    onClick={applyPriceCorrection}
                    disabled={submitting}
                    className="ml-auto underline decoration-amber-300/60 underline-offset-2 hover:text-amber-100 disabled:opacity-50"
                  >
                    Use {pricePrecisionIssue.corrected}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Field>

        <Field label="Category" error={errors.category} htmlFor="service-category">
          <select
            id="service-category"
            value={form.category}
            onChange={(e) => set('category', e.target.value as Category)}
            disabled={submitting}
            className={input(false)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>

      {submitError && (
        <p className="text-error text-sm bg-error/5 border border-error/20 rounded-lg px-4 py-3">
          {submitError}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="btn-primary w-full py-3 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {submitting ? 'Registering…' : 'Register Service'}
      </button>
    </form>
  );
}

function input(hasError: boolean) {
  return `w-full border rounded-lg px-3 py-2.5 text-sm bg-background focus:outline-none focus:ring-1 transition-colors ${
    hasError
      ? 'border-error focus:ring-error'
      : 'border-border focus:ring-primary'
  }`;
}

function Field({
  label,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
        {hint && !error && <span className="text-xs text-secondary">{hint}</span>}
        {error && <span className="text-xs text-error">{error}</span>}
      </div>
      {children}
    </div>
  );
}
