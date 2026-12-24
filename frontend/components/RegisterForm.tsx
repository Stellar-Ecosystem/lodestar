'use client';

import { useRef, useState } from 'react';
import type { Category } from '@/lib/types';
import { fetchServices, registerService, type RegisterFormData } from '@/lib/contract';

const CATEGORIES: Category[] = ['search', 'weather', 'finance', 'ai', 'data', 'compute'];

const PRICE_USDC_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet';

const NAME_HINT = '3–64 characters';
const DESCRIPTION_HINT = '10–256 characters';
const ENDPOINT_HINT = 'https://, max 256 characters';
const PRICE_HINT = 'Min 0.0001';

// The contract caps page_size at 20, so the duplicate check must page in
// increments of 20 to cover the complete registry.
const REGISTRY_PAGE_SIZE = 20;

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

interface PreviewSnapshot {
  data: FormState;
  providerAddress: string;
}

const EMPTY: FormState = {
  name: '',
  description: '',
  endpoint: '',
  price_usdc: '',
  category: 'search',
};

function isValidEndpoint(value: string) {
  if (!value.startsWith('https://')) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0;
  } catch {
    return false;
  }
}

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
  else if (!isValidEndpoint(trimmedEndpoint))
    errors.endpoint = 'Endpoint must be a valid https:// URL';

  const trimmedPrice = f.price_usdc.trim();
  if (trimmedPrice.length === 0 || trimmedPrice !== f.price_usdc || !PRICE_USDC_REGEX.test(trimmedPrice)) {
    errors.price_usdc = 'Invalid price format';
  } else {
    const price = parseFloat(trimmedPrice);
    if (isNaN(price) || price < 0.0001)
      errors.price_usdc = 'Price must be at least 0.0001 USDC';
  }

  return errors;
}

function isFormValid(form: FormState) {
  return (
    form.name.trim().length >= 3 &&
    form.name.trim().length <= 64 &&
    form.description.trim().length >= 10 &&
    form.description.trim().length <= 256 &&
    isValidEndpoint(form.endpoint.trim()) &&
    form.endpoint.trim().length <= 256 &&
    PRICE_USDC_REGEX.test(form.price_usdc.trim()) &&
    Number(form.price_usdc.trim()) >= 0.0001
  );
}

function normalize(form: FormState): FormState {
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    endpoint: form.endpoint.trim(),
    price_usdc: form.price_usdc.trim(),
    category: form.category,
  };
}

function sameForm(a: FormState, b: FormState) {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.endpoint === b.endpoint &&
    a.price_usdc === b.price_usdc &&
    a.category === b.category
  );
}

function errorId(id: string) {
  return `${id}-error`;
}

function hintId(id: string) {
  return `${id}-hint`;
}

export default function RegisterForm({ walletAddress }: Props) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [pendingTx, setPendingTx] = useState<{ txHash: string } | null>(null);
  const [result, setResult] = useState<{ txHash: string; id: number } | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [preview, setPreview] = useState<PreviewSnapshot | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const nameRef = useRef<HTMLInputElement>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const previewRequestRef = useRef(0);

  const normalized = normalize(form);
  const endpointChanged = preview !== null && normalized.endpoint !== preview.data.endpoint;
  const detailsChanged = preview !== null && !sameForm(normalized, preview.data);
  const providerChanged = preview !== null && preview.providerAddress !== walletAddress;
  const previewStale = detailsChanged || providerChanged;
  const nameLength = form.name.trim().length;

  function set(field: keyof FormState, value: string) {
    const updatedForm = { ...form, [field]: value };
    setForm(updatedForm);

    const errs = validate(updatedForm);
    setErrors(errs);

    if (field === 'name') {
      const len = value.trim().length;
      if (len === 3) {
        setAnnouncement('Service name is at the 3-character minimum and is accepted.');
      } else if (len === 64) {
        setAnnouncement('Service name is at the 64-character maximum and is accepted.');
      } else if (len > 0 && len < 3) {
        setAnnouncement(`Service name is ${len} characters. The minimum is 3 characters.`);
      } else if (len > 64) {
        setAnnouncement(`Service name is ${len} characters. The maximum is 64 characters.`);
      } else {
        setAnnouncement('');
      }
    }
  }

  function showError(message: string) {
    setSubmitError(message);
    setAnnouncement(message);
    requestAnimationFrame(() => alertRef.current?.focus());
  }

  async function findActiveServiceByProviderEndpoint(provider: string, endpoint: string) {
    let page = 0;
    while (true) {
      const result = await fetchServices(undefined, {
        dense: true,
        page,
        pageSize: REGISTRY_PAGE_SIZE,
      });
      const services = Array.isArray(result) ? result : result.services;
      if (!Array.isArray(services) || services.length === 0) return null;

      // The registry duplicate key is provider plus endpoint; another provider
      // may use the same URL.
      const duplicate = services.find(
        (service) =>
          service.active &&
          service.provider === provider &&
          service.endpoint.trim() === endpoint
      );
      if (duplicate) return duplicate;

      // Dense active-service pages skip inactive entries and report
      // continuation explicitly; a short or empty raw slice is not exhaustion.
      const hasMore = Array.isArray(result)
        ? services.length >= REGISTRY_PAGE_SIZE
        : result.hasMore;
      if (!hasMore) return null;
      page += 1;
    }
  }

  async function buildPreview() {
    const errs = validate(form);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const details = normalize(form);
    const requestId = ++previewRequestRef.current;
    setPreparing(true);
    setSubmitError('');

    try {
      const duplicate = await findActiveServiceByProviderEndpoint(
        walletAddress,
        details.endpoint
      );
      if (requestId !== previewRequestRef.current) return;

      if (duplicate) {
        setPreview(null);
        showError(
          `An active service ("${duplicate.name}") from this wallet already uses this endpoint: ${details.endpoint}. Change the endpoint URL to continue.`
        );
        return;
      }

      setPreview({ data: details, providerAddress: walletAddress });
      setAnnouncement(
        `Review the registration details before signing. Provider ${walletAddress}. Nothing has been sent to your wallet yet.`
      );
      requestAnimationFrame(() => previewHeadingRef.current?.focus());
    } catch {
      if (requestId !== previewRequestRef.current) return;
      setPreview(null);
      showError(
        'Could not check the service registry for duplicate endpoints. Try again. No registration was submitted.'
      );
    } finally {
      if (requestId === previewRequestRef.current) setPreparing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await buildPreview();
  }

  async function handleSign() {
    if (!preview || submitting) return;

    if (providerChanged) {
      showError(
        'The wallet address changed after preview. Update the preview before signing. No registration was submitted.'
      );
      return;
    }

    if (detailsChanged) {
      showError(
        endpointChanged
          ? 'The endpoint changed after preview. Update the preview before signing. No registration was submitted.'
          : 'The registration details changed after preview. Update the preview before signing. No registration was submitted.'
      );
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await registerService(preview.data as RegisterFormData, preview.providerAddress);
      setPendingTx({ txHash: res.txHash });
      setAnnouncement('Transaction submitted. Waiting for network confirmation.');

      await new Promise(resolve => setTimeout(resolve, 2000));
      setResult(res);
      setPendingTx(null);
      setForm(EMPTY);
      setPreview(null);
      setAnnouncement('Service registered.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Registration failed';
      const walletChanged = /wallet address changed/i.test(message);
      const rejected = /reject|denied|declined|cancel/i.test(message);
      if (walletChanged) {
        setPreview(null);
        showError(message);
      } else {
        showError(
          rejected
            ? `Your wallet rejected the signing request: ${message}. No registration was submitted. Try signing again, or edit the details.`
            : `Registration failed: ${message}. Your details are unchanged. Try signing again, or edit the details.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleEditDetails() {
    requestAnimationFrame(() => nameRef.current?.focus());
  }

  function handleCancelPreview() {
    previewRequestRef.current += 1;
    setPreparing(false);
    setPreview(null);
    setSubmitError('');
    setAnnouncement('Preview cancelled. Nothing was submitted.');
    requestAnimationFrame(() => nameRef.current?.focus());
  }

  const canSubmit = isFormValid(form) && !submitting && !preparing;

  const liveRegion = (
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </p>
  );

  if (pendingTx) {
    return (
      <>
        {liveRegion}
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
      </>
    );
  }

  if (result) {
    return (
      <>
        {liveRegion}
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
      </>
    );
  }

  return (
    <div className="space-y-6">
      {liveRegion}

      <form onSubmit={handleSubmit} className="card p-8 space-y-5 fade-in" noValidate>
        <Field
          label="Service Name"
          error={errors.name}
          hint={NAME_HINT}
          htmlFor="service-name"
        >
          <input
            ref={nameRef}
            id="service-name"
            type="text"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="My Weather API"
            disabled={submitting}
            aria-invalid={!!errors.name}
            aria-describedby={[
              hintId('service-name'),
              'service-name-bounds',
              errors.name ? errorId('service-name') : null,
            ]
              .filter(Boolean)
              .join(' ')}
            className={input(!!errors.name)}
          />
          <p id="service-name-bounds" className="text-xs text-secondary">
            3 characters (minimum) and 64 characters (maximum) are both accepted. Shorter than 3 or
            longer than 64 is rejected. Current: {nameLength} characters.
          </p>
        </Field>

        <Field
          label="Description"
          error={errors.description}
          hint={DESCRIPTION_HINT}
          htmlFor="service-description"
        >
          <textarea
            id="service-description"
            rows={3}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Describe what your service does and what data it returns..."
            disabled={submitting}
            aria-invalid={!!errors.description}
            aria-describedby={[
              hintId('service-description'),
              errors.description ? errorId('service-description') : null,
            ]
              .filter(Boolean)
              .join(' ')}
            className={input(!!errors.description)}
          />
        </Field>

        <Field
          label="Endpoint URL"
          error={errors.endpoint}
          hint={ENDPOINT_HINT}
          htmlFor="service-endpoint"
        >
          <input
            id="service-endpoint"
            type="url"
            value={form.endpoint}
            onChange={(e) => set('endpoint', e.target.value)}
            placeholder="https://api.example.com/weather"
            disabled={submitting}
            aria-invalid={!!errors.endpoint}
            aria-describedby={[
              hintId('service-endpoint'),
              errors.endpoint ? errorId('service-endpoint') : null,
            ]
              .filter(Boolean)
              .join(' ')}
            className={`mono ${input(!!errors.endpoint)}`}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Price (USDC)" error={errors.price_usdc} hint={PRICE_HINT} htmlFor="service-price">
            <input
              id="service-price"
              type="text"
              inputMode="decimal"
              value={form.price_usdc}
              onChange={(e) => set('price_usdc', e.target.value)}
              placeholder="0.001"
              disabled={submitting}
              aria-invalid={!!errors.price_usdc}
              aria-describedby={[
                hintId('service-price'),
                errors.price_usdc ? errorId('service-price') : null,
              ]
                .filter(Boolean)
                .join(' ')}
              className={`mono ${input(!!errors.price_usdc)}`}
            />
          </Field>

          <Field label="Category" error={errors.category} htmlFor="service-category">
            <select
              id="service-category"
              value={form.category}
              onChange={(e) => set('category', e.target.value as Category)}
              disabled={submitting}
              aria-invalid={!!errors.category}
              aria-describedby={errors.category ? errorId('service-category') : undefined}
              className={input(false)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>

        {submitError && (
          <div
            ref={alertRef}
            role="alert"
            tabIndex={-1}
            className="text-error text-sm bg-error/5 border border-error/20 rounded-lg px-4 py-3"
          >
            {submitError}
          </div>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          aria-busy={preparing}
          className="btn-primary w-full py-3 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {preparing ? 'Checking…' : preview ? 'Update preview' : 'Register Service'}
        </button>

        {preparing && !preview && (
          <button
            type="button"
            onClick={handleCancelPreview}
            className="btn-secondary w-full py-3"
          >
            Cancel
          </button>
        )}
      </form>

      {preview && (
        <section
          aria-labelledby="preview-heading"
          className="card p-8 space-y-5 fade-in"
        >
          <div>
            <h3
              id="preview-heading"
              ref={previewHeadingRef}
              tabIndex={-1}
              className="font-semibold text-lg"
            >
              Review before signing
            </h3>
            <p className="text-secondary text-sm mt-1">
              Check the exact values below. Nothing is signed until you choose Sign and register.
            </p>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-sm">
            <div>
              <dt className="text-xs text-secondary">Service name</dt>
              <dd>{preview.data.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Description</dt>
              <dd>{preview.data.description}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Endpoint URL</dt>
              <dd className="mono break-all">{preview.data.endpoint}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Price (USDC)</dt>
              <dd className="mono">{preview.data.price_usdc}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Category</dt>
              <dd>{preview.data.category}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Provider address</dt>
              <dd className="mono break-all">{preview.providerAddress}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Network</dt>
              <dd>Stellar Testnet</dd>
            </div>
          </dl>

          {endpointChanged && (
            <p
              id="endpoint-changed-notice"
              role="alert"
              className="text-error text-sm bg-error/5 border border-error/20 rounded-lg px-4 py-3"
            >
              The endpoint changed after preview. Update the preview before signing. No registration
              has been submitted.
            </p>
          )}

          {!endpointChanged && detailsChanged && (
            <p
              role="alert"
              className="text-error text-sm bg-error/5 border border-error/20 rounded-lg px-4 py-3"
            >
              The registration details changed after preview. Update the preview before signing. No
              registration has been submitted.
            </p>
          )}

          {providerChanged && (
            <p
              id="provider-changed-notice"
              role="alert"
              className="text-error text-sm bg-error/5 border border-error/20 rounded-lg px-4 py-3"
            >
              The wallet address changed after preview. Update the preview before signing. No
              registration has been submitted.
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleSign}
              disabled={submitting || previewStale}
              aria-describedby={
                endpointChanged
                  ? 'endpoint-changed-notice'
                  : providerChanged
                    ? 'provider-changed-notice'
                    : undefined
              }
              className="btn-primary flex-1 py-3 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Waiting for wallet…' : 'Sign and register'}
            </button>
            <button
              type="button"
              onClick={handleEditDetails}
              disabled={submitting}
              className="btn-secondary flex-1 py-3 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Edit details
            </button>
            <button
              type="button"
              onClick={handleCancelPreview}
              disabled={submitting}
              className="btn-secondary flex-1 py-3 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </section>
      )}
    </div>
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
        {hint && (
          <span
            id={htmlFor ? hintId(htmlFor) : undefined}
            className={error ? 'sr-only' : 'text-xs text-secondary'}
          >
            {hint}
          </span>
        )}
        {error && (
          <span id={htmlFor ? errorId(htmlFor) : undefined} role="alert" className="text-xs text-error">
            {error}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
