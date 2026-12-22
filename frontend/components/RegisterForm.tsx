'use client';

import { useState } from 'react';
import type { Category } from '@/lib/types';
import { registerService, type RegisterFormData } from '@/lib/contract';

const CATEGORIES: Category[] = ['search', 'weather', 'finance', 'ai', 'data', 'compute'];

const PRICE_USDC_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

// Shift the decimal point as text so even prices above Number.MAX_SAFE_INTEGER
// in stroops retain the exact digits the provider entered.
function registrationPrice(value: string) {
  if (!PRICE_USDC_REGEX.test(value) || value !== value.trim()) {
    return { error: 'Invalid price format' };
  }
  const [whole, fraction = ''] = value.split('.');
  if (/[1-9]/.test(fraction.slice(7))) {
    return { error: 'Use up to 7 decimal places. Fractional stroops cannot be registered.' };
  }
  const stroops = BigInt(whole + fraction.slice(0, 7).padEnd(7, '0'));
  return {
    stroops,
    error: stroops < 1000n ? 'Price must be at least 0.0001 USDC' : undefined,
  };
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
  
  const price = registrationPrice(f.price_usdc);
  if (price.error) errors.price_usdc = price.error;

  return errors;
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

  const { stroops } = registrationPrice(form.price_usdc);
  const canSubmit = !submitting && Object.keys(validate(form)).length === 0;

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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Price (USDC)" htmlFor="service-price">
          <input
            id="service-price"
            aria-describedby="price-units price-preview"
            aria-invalid={!!errors.price_usdc}
            type="text"
            inputMode="decimal"
            value={form.price_usdc}
            onChange={(e) => set('price_usdc', e.target.value)}
            placeholder="0.001"
            disabled={submitting}
            className={`mono ${input(!!errors.price_usdc)}`}
          />
          <p id="price-units" className="text-xs text-secondary">
            1 stroop = 0.0000001 USDC. Minimum price: 0.0001 USDC (1,000 stroops).
          </p>
          <div id="price-preview" aria-live="polite" aria-atomic="true" className="break-words text-sm">
            {stroops !== undefined && (
              <p className="mono">
                {form.price_usdc} USDC = {stroops.toString()} {stroops === 1n ? 'stroop' : 'stroops'}
              </p>
            )}
            {errors.price_usdc && <p className="text-error">{errors.price_usdc}</p>}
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
  return `w-full border rounded-lg px-3 py-2.5 text-sm bg-background focus:outline-none focus:ring-2 transition-colors ${
    hasError
      ? 'border-error focus:ring-error'
      : 'border-border focus:ring-gray-500'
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
