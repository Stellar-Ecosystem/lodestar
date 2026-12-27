import { Router } from 'express';
import { randomUUID, createHash } from 'node:crypto';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import config from '../config.js';
import logger from '../lib/logger.js';
import { getService } from '../lib/contract.js';
import { waitForActivityTxHash } from '../lib/waitForActivityTxHash.js';
import { recordActivity, getActivityFeed } from './services.js';
import { validateDemoEndpoint } from './demoValidate.js';
import { getCachedService, getDemoCacheMetrics } from '../lib/demoRunCache.js';
import {
  getEntry,
  isValidIdempotencyKey,
  markComplete,
  markFailed,
  markPending,
} from '../lib/idempotency.js';

const router = Router();

// --------------------------------------------------------------------------------------------------------------------
// Demo-only guard
// ---------------------------------------------------------------------------------------------------------------------
// This router implements demo endpoints.  It must never be enabled in a live
// deployment because the operations it performs (running demo services,
// inflating scores, etc.) are intended for development only.
const DEMO_ONLY_MESSAGE = 'Demo routes are only available in demo mode';
const KNOWN_NON_DEMO_DELOYMENTS = config.nonDemoDeployments || [];

function isDemoMode() {
  return (
    config.environment === 'demo' ||
    config.demoMode === true ||
    process.env.DEMO_MODE === 'true' ||
    process.env.NODE_ENV === 'demo'
  );
}

function isKnownNonDemoDeployment(service) {
  const target = service?.contract || service?.endpoint || '';
  return KNOWN_NON_DEMO_DELOYMENTS.includes(target);
}

// Reject all demo routes unless we are in demo mode.
router.use((req, res, next) => {
  if (!isDemoMode()) {
    logger.warn({ path: req.originalUrl }, 'Demo route attempted outside demo mode');
    return res.status(403).json({ error: DEMO_ONLY_MESSAGE, code: 'DEMO_MODE_REQUIRED' });
  }
  next();
});

router.get('/demo-run/metrics', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getDemoCacheMetrics());
});

function buildHttpClient() {
  const signer = createEd25519Signer(config.server.secret, 'stellar:testnet');
  const scheme = new ExactStellarScheme(signer, { url: config.stellar.rpcUrl });
  const x402 = new x402Client().register('stellar:*', scheme);
  const httpClient = new x402HTTPClient(x402);

  // Returns { response, txHash }
  httpClient.fetchWithTx = async (url, init = {}) => {
    const probe = await fetch(url, init);
    if (probe.status !== 402) return { response: probe, txHash: '' };

    const body = await probe.json().catch(() => undefined);
    const paymentRequired = httpClient.getPaymentRequiredResponse(
      (name) => probe.headers.get(name),
      body
    );

    const paymentPayload = await httpClient.createPaymentPayload(paymentRequired);
    const paymentHeaders = httpClient.encodePaymentSignatureHeader(paymentPayload);

    const paid = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), ...paymentHeaders },
    });

    // Extract the transaction hash from response headers if present
    const txHash = paid.headers.get('x-payment-transaction') || '';
    return { response: paid, txHash };
  };

  return httpClient;
}

router.post('/demo-run', async (req, res) => {
  const idempotencyKey = req.get('Idempotency-Key');
  if (!idempotencyKey || !isValidIdempotencyKey(idempotencyKey)) {
    return res.status(400).json({ error: 'A valid Idempotency-Key header is required', code: 'INVALID_IDEMPOTENCY_KEY' });
  }

  const storeKey = `demo-run:${idempotencyKey}`;
  const existing = getEntry(storeKey);
  if (existing?.status === 'pending') {
    return res.status(409).json({ error: 'A demo run with this key is still in progress', code: 'IDEMPOTENCY_IN_PROGRESS' });
  }
  if (existing?.status === 'complete') {
    res.set('Idempotency-Replayed', 'true');
    return res.json(existing.result);
  }
  if (existing?.status === 'failed') {
    res.set('Idempotency-Replayed', 'true');
    return res.status(existing.result.httpStatus).json({
      error: existing.result.error,
      code: existing.result.code,
    });
  }

  // Reserve before the first await so concurrent requests using the same key
  // cannot both reach the x402 payment flow.
  markPending(storeKey);
  const fail = (status, payload) => {
    markFailed(storeKey, {
      httpStatus: status,
      error: payload.error,
      code: payload.code,
    });
    return res.status(status).json(payload);
  };

  // Wire the abort plumbing once, up front, so a client disconnect propagates
  // through the WHOLE handler — including the waitForActivityTxHash polling
  // phase — and not just the fetchWithTx call.
  const abortController = new AbortController();
  const onClose = () => abortController.abort();
  req.on('close', onClose);

  try {
    const { serviceId, category } = req.body;

    if (!serviceId || !category) {
      return fail(400, { error: 'serviceId and category are required', code: 'INVALID_BODY' });
    }

    const service = await getCachedService(Number(serviceId), getService);
    if (!service) {
      return fail(404, { error: 'Service not found', code: 'NOT_FOUND' });
    }

    // Explicitly refuse to run demo actions against known production deployments.
    if (isKnownNonDemoDeployment(service)) {
      logger.warn({ serviceId, endpoint: service.endpoint }, 'Demo action blocked for known non-demo deployment');
      return fail(403, { error: 'Known non-demo deployment', code: 'KNOWN_DEPLOYMENT_REJECTED' });
    }

    // Validate and sanitize the endpoint URL to prevent SSRF
    let endpointUrl;
    try {
      endpointUrl = validateDemoEndpoint(service.endpoint, category);
    } catch (e) {
      return fail(400, { error: e.message, code: e.code || 'ENDPOINT_NOT_ALLOWED' });
    }

    const demoRunId = randomUUID();
    const endpoint = new URL(endpointUrl);
    
    // Append category‐specific query parameters
    if (category === 'weather') {
      endpoint.searchParams.set('lat', '40.7128');
      endpoint.searchParams.set('lon', '-74.0060');
    } else if (category === 'search') {
      endpoint.searchParams.set('q', 'Stellar blockchain AI agents');
    }
    
    endpoint.searchParams.set('demoRunId', demoRunId);
    const finalEndpointUrl = endpoint.toString();

    const httpClient = buildHttpClient();
    const activityCountBefore = getActivityFeed().length;

    const { response, txHash: fetchedTxHash } = await httpClient.fetchWithTx(finalEndpointUrl, { signal: abortController.signal });

    if (!response.ok) {
      throw new Error(`Service responded with ${response.status}`);
    }

    const data = await response.json();

    // Evaluate data quality: the response must be a non-null object (or a
    // non-empty array) and must not carry a top-level `error` field.
    const dataValid =
      data !== null &&
      typeof data === 'object' &&
      !('error' in data) &&
      (Array.isArray(data) ? data.length > 0 : Object.keys(data).length > 0);

    if (!dataValid) {
      logger.warn({ serviceId, category }, 'Demo run returned empty or error payload — marking data invalid');
    }

    // Poll cost is logged per wait so the RPC budget a wait spends is visible
    // in production, not just inferred from the backoff settings (#852).
    let pollSample = null;
    const txHash = fetchedTxHash || (await waitForActivityTxHash(
      getActivityFeed,
      activityCountBefore,
      {
        maxWaitMs: config.demoRun.pollMaxWaitMs,
        initialDelayMs: config.demoRun.pollInitialDelayMs,
        maxDelayMs: config.demoRun.pollMaxDelayMs,
        signal: abortController.signal,
        onPollSample: (sample) => { pollSample = sample; },
      },
      (entry) => entry.demoRunId === demoRunId,
    ));

    if (pollSample) {
      logger.info(
        {
          event: 'activity_poll_complete',
          serviceId,
          category,
          polls: pollSample.polls,
          sleeps: pollSample.sleeps,
          totalDelayMs: pollSample.totalDelayMs,
          durationMs: pollSample.durationMs,
          outcome: pollSample.outcome,
        },
        'Activity poll finished',
      );
    }
    if (!txHash) {
      logger.warn({ serviceId, category, maxWaitMs: config.demoRun.pollMaxWaitMs }, 'Activity txHash not found before poll timeout');
    }

    recordActivity({
      timestamp: new Date().toISOString(),
      agent: config.server.address,
      service: service.name,
      amount: service.price_usdc,
      txHash,
    });

    const payload = { data, txHash, dataValid };
    markComplete(storeKey, payload);
    const etag = `W/"${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}"`;
    res.set('Cache-Control', `private, max-age=${config.demoRun.cacheTtlSeconds}, must-revalidate`);
    res.set('ETag', etag);
    logger.info({ serviceId, category, txHash, dataValid }, 'Demo run complete');
    if (req.get('If-None-Match')?.split(',').map((value) => value.trim()).includes(etag)) {
      return res.status(304).end();
    }
    res.json(payload);
  } catch (err) {
    if (err.name === 'AbortError') {
      logger.info({ serviceId: req.body?.serviceId, category: req.body?.category }, 'Demo run aborted by client');
      return fail(499, { error: 'Request cancelled', code: 'CANCELLED' });
    }
    logger.error({ err }, 'POST /api/demo-run failed');
    fail(500, { error: err instanceof Error ? err.message : 'Demo run failed', code: 'DEMO_ERROR' });
  } finally {
    req.removeListener('close', onClose);
  }
});

export default router;
