import { createHash } from 'node:crypto';

export const X402_SCHEME = 'exact';
export const X402_NETWORK = 'stellar:testnet';
export const X402_TESTNET_USDC_ADDRESS = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';

export const PROOF_TTL_MS = 24 * 60 * 60 * 1000;

const proofLedger = new Map();
let proofTtlMs = PROOF_TTL_MS;

function purgeExpired(now = Date.now()) {
  for (const [proofId, record] of proofLedger) {
    if (record.expiresAt <= now) {
      proofLedger.delete(proofId);
    }
  }
}

function touch(record, now = Date.now()) {
  record.updatedAt = now;
  record.expiresAt = now + proofTtlMs;
}

export function decodeProofHeader(headerValue) {
  if (typeof headerValue !== 'string') return { ok: false };
  const normalized = headerValue.trim();
  if (normalized === '' || !/^[A-Za-z0-9+/=_-]+$/.test(normalized)) {
    return { ok: false };
  }

  let decoded;
  try {
    decoded = Buffer.from(normalized, 'base64').toString('utf8');
  } catch {
    return { ok: false };
  }

  try {
    const value = JSON.parse(decoded);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false };
    }
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

export function proofIdFor(paymentPayload) {
  const network = paymentPayload?.accepted?.network;
  const scheme = paymentPayload?.accepted?.scheme;
  const transaction = paymentPayload?.payload?.transaction;
  if (typeof network !== 'string' || typeof scheme !== 'string') return null;
  if (typeof transaction !== 'string' || transaction.trim() === '') return null;

  const digest = createHash('sha256').update(`${scheme}|${network}|${transaction}`).digest('hex');
  return `x402_${digest}`;
}

function normalizeAmount(value) {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  return null;
}

export function validateProofPayload(paymentPayload, expected = {}) {
  const expectedNetwork = expected.network ?? X402_NETWORK;
  const expectedScheme = expected.scheme ?? X402_SCHEME;
  const expectedAsset = expected.asset ?? X402_TESTNET_USDC_ADDRESS;
  const expectedPayTo = expected.payTo;
  const expectedAmount = normalizeAmount(expected.amount ?? expected.priceStroops);

  const malformed = {
    ok: false,
    code: 'PAYMENT_PROOF_MALFORMED',
    error: 'Payment proof is malformed',
  };

  if (!paymentPayload || typeof paymentPayload !== 'object' || Array.isArray(paymentPayload)) {
    return malformed;
  }
  if (paymentPayload.x402Version !== 2) {
    return {
      ok: false,
      code: 'PAYMENT_PROOF_UNSUPPORTED_VERSION',
      error: 'Unsupported x402 payment proof version',
    };
  }
  const accepted = paymentPayload.accepted;
  if (!accepted || typeof accepted !== 'object' || Array.isArray(accepted)) {
    return malformed;
  }
  const transaction = paymentPayload.payload?.transaction;
  if (typeof transaction !== 'string' || transaction.trim() === '') {
    return malformed;
  }

  const proofId = proofIdFor(paymentPayload);
  const verifiedNetwork = typeof accepted.network === 'string' ? accepted.network : undefined;
  const baseDetails = {
    proofId,
    verifiedNetwork,
    expectedNetwork,
  };

  if (accepted.scheme !== expectedScheme) {
    return {
      ok: false,
      code: 'PAYMENT_SCHEME_MISMATCH',
      error: `Expected x402 scheme "${expectedScheme}"`,
      ...baseDetails,
    };
  }
  if (accepted.network !== expectedNetwork) {
    return {
      ok: false,
      code: 'PAYMENT_NETWORK_MISMATCH',
      error: `Expected payment proof for network "${expectedNetwork}"`,
      ...baseDetails,
    };
  }
  if (accepted.asset !== expectedAsset) {
    return {
      ok: false,
      code: 'PAYMENT_ASSET_MISMATCH',
      error: 'Payment proof asset does not match the required USDC contract',
      ...baseDetails,
      expectedAsset,
    };
  }
  if (!expectedPayTo || accepted.payTo !== expectedPayTo) {
    return {
      ok: false,
      code: 'PAYMENT_RECIPIENT_MISMATCH',
      error: 'Payment proof recipient does not match the configured payment address',
      ...baseDetails,
      expectedPayTo,
    };
  }

  const amount = normalizeAmount(accepted.amount);
  if (amount === null || expectedAmount === null || amount !== expectedAmount) {
    return {
      ok: false,
      code: 'PAYMENT_AMOUNT_MISMATCH',
      error: 'Payment proof amount does not match the exact route price',
      ...baseDetails,
      expectedAmount: expectedAmount === null ? undefined : expectedAmount.toString(),
      verifiedAmount: accepted.amount ?? undefined,
    };
  }

  return {
    ok: true,
    proofId,
    network: accepted.network,
    scheme: accepted.scheme,
    amount: amount.toString(),
    asset: accepted.asset,
    payTo: accepted.payTo,
    transaction,
  };
}

export function claimProof({
  proofId,
  network,
  scheme,
  amount,
  asset,
  payTo,
  serviceId,
  serviceLabel,
  activityService,
  price,
  routePath,
  routeMethod,
  demoRunId,
  response,
  reqHeaders,
  now = Date.now(),
}) {
  purgeExpired(now);
  const existing = proofLedger.get(proofId);
  if (existing) {
    return { ok: false, existing };
  }

  const record = {
    proofId,
    network,
    scheme,
    amount,
    asset,
    payTo,
    serviceId,
    serviceLabel,
    activityService,
    price,
    routePath,
    routeMethod,
    demoRunId,
    agentAddressHint: reqHeaders?.['x-payment-address'] ?? null,
    status: 'pending',
    verifiedNetwork: null,
    txHash: null,
    payer: null,
    creditStatus: 'pending',
    activityStatus: 'pending',
    uncertain: false,
    failureReason: null,
    settlementInFlight: false,
    createdAt: now,
    updatedAt: now,
    expiresAt: now + proofTtlMs,
  };
  Object.defineProperty(record, 'response', {
    value: response,
    enumerable: false,
    configurable: true,
    writable: true,
  });

  proofLedger.set(proofId, record);
  return { ok: true, record };
}

export function getProof(proofId) {
  purgeExpired();
  return proofLedger.get(proofId) ?? null;
}

function refreshRecord(proofId) {
  purgeExpired();
  return proofLedger.get(proofId) ?? null;
}

export function markProofVerified(proofId, { network, payer } = {}) {
  const record = typeof proofId === 'string' ? refreshRecord(proofId) : proofId;
  if (!record) return null;
  if (record.status !== 'pending' && record.status !== 'verified') return record;
  record.status = 'verified';
  record.verifiedNetwork = network ?? record.verifiedNetwork ?? record.network;
  if (typeof payer === 'string' && payer !== '') {
    record.payer = payer;
  }
  touch(record);
  return record;
}

export function markProofFailed(proofId, reason, details = {}) {
  const record = typeof proofId === 'string' ? refreshRecord(proofId) : proofId;
  if (!record) return null;
  if (record.status === 'settled' || record.status === 'uncertain') return record;
  record.status = 'failed';
  record.failureReason = reason ?? 'payment_proof_failed';
  record.uncertain = false;
  if (details.verifiedNetwork) record.verifiedNetwork = details.verifiedNetwork;
  if (typeof details.payer === 'string' && details.payer !== '') {
    record.payer = details.payer;
  }
  touch(record);
  return record;
}

export function markProofUncertain(proofId, reason, details = {}) {
  const record = typeof proofId === 'string' ? refreshRecord(proofId) : proofId;
  if (!record) return null;
  if (record.status === 'settled') {
    record.uncertain = true;
    if (reason) record.failureReason = reason;
    touch(record);
    return record;
  }
  record.status = 'uncertain';
  record.uncertain = true;
  record.failureReason = reason ?? 'payment_proof_uncertain';
  if (details.txHash !== undefined) record.txHash = details.txHash;
  if (details.verifiedNetwork) record.verifiedNetwork = details.verifiedNetwork;
  if (typeof details.payer === 'string' && details.payer !== '') {
    record.payer = details.payer;
  }
  touch(record);
  return record;
}

export function markProofSettled(proofId, { txHash, verifiedNetwork, payer } = {}) {
  const record = typeof proofId === 'string' ? refreshRecord(proofId) : proofId;
  if (!record) return null;
  record.status = 'settled';
  record.txHash = txHash ?? record.txHash;
  record.verifiedNetwork = verifiedNetwork ?? record.verifiedNetwork ?? record.network;
  if (typeof payer === 'string' && payer !== '') {
    record.payer = payer;
  }
  record.uncertain = false;
  touch(record);
  return record;
}

export function updateProof(proofId, patch) {
  const record = typeof proofId === 'string' ? refreshRecord(proofId) : proofId;
  if (!record) return null;
  Object.assign(record, patch);
  touch(record);
  return record;
}

export function _resetProofLedger() {
  proofLedger.clear();
}

export function _proofLedgerSize() {
  purgeExpired();
  return proofLedger.size;
}

export function _setProofTtlForTests(ttlMs) {
  proofTtlMs = ttlMs;
}

function setResponseHeader(record, name, value) {
  const response = record?.response;
  if (!response || response.headersSent) return;
  try {
    response.setHeader(name, String(value));
  } catch {
    // Header mutations are best-effort once the response has been committed.
  }
}

function clearProofResponse(record) {
  if (!record) return;
  try {
    delete record.response;
  } catch {
    record.response = undefined;
  }
}

function normalizeRoutePath(path) {
  if (typeof path !== 'string') return '';
  let normalized = path.replace(/\/+/g, '/');
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function applyProofHeaders(record, { status, uncertain = false, txHash = '' } = {}) {
  if (!record) return;
  setResponseHeader(record, 'x-payment-proof-id', record.proofId);
  setResponseHeader(record, 'x-payment-network', record.verifiedNetwork ?? record.network);
  if (status) {
    setResponseHeader(record, 'x-payment-verification-status', status);
  }
  if (uncertain) {
    setResponseHeader(record, 'x-payment-uncertain', 'true');
  } else {
    const response = record?.response;
    if (response && !response.headersSent) {
      try {
        response.removeHeader('x-payment-uncertain');
      } catch {
        // best-effort
      }
    }
  }
  if (txHash) {
    setResponseHeader(record, 'x-payment-transaction', txHash);
  }
}

function sendGuardError(res, status, body) {
  if (body.proofId) res.setHeader('x-payment-proof-id', body.proofId);
  if (body.verifiedNetwork) res.setHeader('x-payment-network', body.verifiedNetwork);
  if (body.status) res.setHeader('x-payment-verification-status', body.status);
  if (body.uncertain === true) res.setHeader('x-payment-uncertain', 'true');
  return res.status(status).json(body);
}

export function createX402ProofGuard(routesByPath, { logger } = {}) {
  return function x402ProofGuard(req, res, next) {
    if (req.method !== 'GET') return next();
    const routePath = normalizeRoutePath(req.path);
    const route = routesByPath[routePath];
    if (!route) return next();

    const rawHeader = req.headers['payment-signature'] ?? req.headers['x-payment'];
    if (rawHeader === undefined) return next();

    const decoded = decodeProofHeader(Array.isArray(rawHeader) ? rawHeader[0] : rawHeader);
    if (!decoded.ok) {
      return sendGuardError(res, 402, {
        error: 'Payment proof header is malformed',
        code: 'PAYMENT_PROOF_MALFORMED',
        expectedNetwork: route.network,
      });
    }

    const validation = validateProofPayload(decoded.value, route);
    if (!validation.ok) {
      return sendGuardError(res, 402, {
        error: validation.error,
        code: validation.code,
        proofId: validation.proofId,
        expectedNetwork: validation.expectedNetwork,
        verifiedNetwork: validation.verifiedNetwork,
        ...(validation.expectedAsset ? { expectedAsset: validation.expectedAsset } : {}),
        ...(validation.expectedPayTo ? { expectedPayTo: validation.expectedPayTo } : {}),
        ...(validation.expectedAmount ? { expectedAmount: validation.expectedAmount } : {}),
        ...(validation.verifiedAmount !== undefined
          ? { verifiedAmount: validation.verifiedAmount }
          : {}),
      });
    }

    const demoRunId =
      typeof req.query?.demoRunId === 'string' && req.query.demoRunId !== ''
        ? req.query.demoRunId
        : undefined;
    const claim = claimProof({
      proofId: validation.proofId,
      network: validation.network,
      scheme: validation.scheme,
      amount: validation.amount,
      asset: validation.asset,
      payTo: validation.payTo,
      serviceId: route.serviceId,
      serviceLabel: route.serviceLabel,
      activityService: route.activityService,
      price: route.price,
      routePath,
      routeMethod: req.method,
      demoRunId,
      response: res,
      reqHeaders: req.headers,
    });

    if (!claim.ok) {
      const existing = claim.existing;
      if (existing.status === 'pending' || existing.status === 'verified') {
        return sendGuardError(res, 409, {
          error: 'Payment proof is already being processed',
          code: 'PAYMENT_PROOF_IN_PROGRESS',
          proofId: existing.proofId,
          status: existing.status,
          expectedNetwork: route.network,
          verifiedNetwork: existing.verifiedNetwork ?? existing.network,
          uncertain: false,
        });
      }
      if (existing.status === 'settled') {
        return sendGuardError(res, 409, {
          error: 'Payment proof has already been used',
          code: 'PAYMENT_PROOF_REUSED',
          proofId: existing.proofId,
          status: 'settled',
          expectedNetwork: route.network,
          verifiedNetwork: existing.verifiedNetwork ?? existing.network,
          txHash: existing.txHash ?? undefined,
          creditStatus: existing.creditStatus,
          uncertain: existing.uncertain === true,
          ...(existing.failureReason ? { reason: existing.failureReason } : {}),
        });
      }
      if (existing.status === 'uncertain') {
        return sendGuardError(res, 409, {
          error: 'Payment proof outcome is uncertain; do not retry with the same proof',
          code: 'PAYMENT_PROOF_UNCERTAIN',
          proofId: existing.proofId,
          status: 'uncertain',
          expectedNetwork: route.network,
          verifiedNetwork: existing.verifiedNetwork ?? existing.network,
          txHash: existing.txHash ?? undefined,
          reason: existing.failureReason ?? 'payment_proof_uncertain',
          uncertain: true,
        });
      }
      return sendGuardError(res, 409, {
        error: 'Payment proof has already failed; request a new proof',
        code: 'PAYMENT_PROOF_FAILED',
        proofId: existing.proofId,
        status: 'failed',
        expectedNetwork: route.network,
        verifiedNetwork: existing.verifiedNetwork ?? existing.network,
        reason: existing.failureReason ?? 'payment_proof_failed',
        uncertain: false,
      });
    }

    const record = claim.record;
    req.x402Proof = {
      proofId: record.proofId,
      network: record.network,
      record,
    };
    applyProofHeaders(record, { status: 'pending' });

    const ownedRecord = () => {
      const current = getProof(record.proofId);
      return current === record ? current : null;
    };

    const failForHandlerResponse = (statusCode) => {
      const current = ownedRecord();
      if (!current) return;
      if (current.status !== 'pending' && current.status !== 'verified') return;
      markProofFailed(current, `handler_failed_${statusCode}`, {
        verifiedNetwork: current.verifiedNetwork ?? current.network,
      });
      applyProofHeaders(current, { status: 'failed', uncertain: false });
    };

    const settleUnresolved = (reason) => {
      const current = ownedRecord();
      if (!current) return;
      if (current.status !== 'pending' && current.status !== 'verified') return;
      if (current.settlementInFlight) return;
      if (reason === 'finish' && res.statusCode >= 400) {
        failForHandlerResponse(res.statusCode);
      } else {
        markProofUncertain(
          current,
          reason === 'finish' ? 'settlement_not_observed' : 'request_aborted',
          { verifiedNetwork: current.verifiedNetwork ?? current.network }
        );
        applyProofHeaders(current, { status: 'uncertain', uncertain: true });
        logger?.warn?.(
          {
            proofId: current.proofId,
            reason: reason === 'finish' ? 'settlement_not_observed' : 'request_aborted',
          },
          'x402 payment proof ended without an observed settlement outcome'
        );
      }
    };

    const originalWriteHead = res.writeHead.bind(res);
    res.writeHead = function guardedWriteHead(...args) {
      const statusCode = typeof args[0] === 'number' ? args[0] : res.statusCode;
      if (statusCode >= 400) {
        failForHandlerResponse(statusCode);
      }
      return originalWriteHead(...args);
    };

    res.once('finish', () => {
      settleUnresolved('finish');
      clearProofResponse(record);
    });
    res.once('close', () => {
      if (!res.writableFinished) settleUnresolved('close');
      clearProofResponse(record);
    });

    return next();
  };
}

function requirementMismatch(record, requirements) {
  if (!requirements || typeof requirements !== 'object') return 'invalid_payment_requirements';
  if (requirements.scheme !== record.scheme) return 'payment_scheme_mismatch';
  if (requirements.network !== record.network) return 'payment_network_mismatch';
  if (requirements.asset !== record.asset) return 'payment_asset_mismatch';
  if (requirements.payTo !== record.payTo) return 'payment_recipient_mismatch';
  const amount = normalizeAmount(requirements.amount);
  if (amount === null || amount.toString() !== record.amount) {
    return 'payment_amount_mismatch';
  }
  return null;
}

function proofReuseFailure(record) {
  const status = record.status;
  const uncertain = status === 'uncertain' || record.uncertain === true;
  let errorReason = 'payment_proof_failed';
  if (status === 'settled') errorReason = 'payment_proof_reused';
  else if (status === 'uncertain') errorReason = 'payment_proof_uncertain';
  else if (status === 'pending' || status === 'verified') errorReason = 'payment_proof_in_progress';
  return {
    success: false,
    errorReason,
    errorMessage: uncertain
      ? 'Payment proof outcome is uncertain; do not retry with the same proof'
      : 'Payment proof has already been processed',
    transaction: record.txHash ?? '',
    network: record.verifiedNetwork ?? record.network,
    payer: record.payer ?? undefined,
    proofId: record.proofId,
    uncertain,
  };
}

export function createReconcilingFacilitator({
  facilitator,
  logger,
  recordActivity,
  creditPayment,
}) {
  const wrapped = Object.create(
    facilitator && typeof facilitator === 'object' ? facilitator : Object.prototype
  );

  wrapped.getSupported = async (...args) => {
    if (typeof facilitator?.getSupported !== 'function') {
      throw new Error('Facilitator client does not implement getSupported');
    }
    return facilitator.getSupported(...args);
  };

  wrapped.verify = async (paymentPayload, requirements) => {
    const proofId = proofIdFor(paymentPayload);
    const record = proofId ? getProof(proofId) : null;
    if (!record) {
      return facilitator.verify(paymentPayload, requirements);
    }

    if (record.status !== 'pending') {
      const failure = proofReuseFailure(record);
      applyProofHeaders(record, {
        status: record.status,
        uncertain: failure.uncertain,
      });
      return {
        isValid: false,
        invalidReason: failure.errorReason,
        invalidMessage: failure.errorMessage,
        payer: record.payer ?? undefined,
      };
    }

    const mismatch = requirementMismatch(record, requirements);
    if (mismatch) {
      markProofFailed(record, mismatch);
      applyProofHeaders(record, { status: 'failed', uncertain: false });
      logger?.warn?.(
        { proofId: record.proofId, mismatch, expectedNetwork: record.network },
        'x402 payment proof requirements did not match the verified route boundary'
      );
      return {
        isValid: false,
        invalidReason: mismatch,
        invalidMessage: 'Payment proof does not match route requirements',
      };
    }

    let result;
    try {
      result = await facilitator.verify(paymentPayload, requirements);
    } catch (err) {
      const reason = err?.invalidReason || err?.message || 'verify_error';
      markProofFailed(record, reason, { payer: err?.payer });
      applyProofHeaders(record, { status: 'failed', uncertain: false });
      logger?.warn?.(
        { err, proofId: record.proofId, network: record.network },
        'x402 payment proof verification failed'
      );
      throw err;
    }

    if (!result || result.isValid !== true) {
      const reason = result?.invalidReason || 'invalid_payment_proof';
      markProofFailed(record, reason, { payer: result?.payer });
      applyProofHeaders(record, { status: 'failed', uncertain: false });
      logger?.warn?.(
        {
          proofId: record.proofId,
          network: record.network,
          reason,
          payer: result?.payer,
        },
        'x402 payment proof rejected by facilitator'
      );
      return (
        result ?? {
          isValid: false,
          invalidReason: reason,
          invalidMessage: 'Payment proof was rejected',
        }
      );
    }

    markProofVerified(record, {
      network: requirements?.network ?? record.network,
      payer: result.payer,
    });
    applyProofHeaders(record, { status: 'verified', uncertain: false });
    logger?.info?.(
      {
        proofId: record.proofId,
        network: record.verifiedNetwork,
        payer: record.payer,
      },
      'x402 payment proof verified'
    );
    return result;
  };

  wrapped.settle = async (paymentPayload, requirements) => {
    const proofId = proofIdFor(paymentPayload);
    const record = proofId ? getProof(proofId) : null;
    if (!record) {
      return facilitator.settle(paymentPayload, requirements);
    }

    if (record.settlementInFlight) {
      const failure = {
        success: false,
        errorReason: 'payment_proof_in_progress',
        errorMessage: 'Payment proof settlement is already in progress',
        transaction: '',
        network: record.verifiedNetwork ?? record.network,
        payer: record.payer ?? undefined,
        proofId: record.proofId,
        uncertain: false,
      };
      applyProofHeaders(record, { status: record.status, uncertain: false });
      return failure;
    }

    if (record.status !== 'pending' && record.status !== 'verified') {
      const failure = proofReuseFailure(record);
      applyProofHeaders(record, {
        status: record.status,
        uncertain: failure.uncertain,
      });
      return failure;
    }

    const mismatch = requirementMismatch(record, requirements);
    if (mismatch) {
      markProofFailed(record, mismatch);
      applyProofHeaders(record, { status: 'failed', uncertain: false });
      return {
        success: false,
        errorReason: mismatch,
        errorMessage: 'Payment proof does not match route requirements',
        transaction: '',
        network: record.verifiedNetwork ?? record.network,
        payer: record.payer ?? undefined,
        proofId: record.proofId,
        uncertain: false,
      };
    }

    record.settlementInFlight = true;
    let result;
    try {
      result = await facilitator.settle(paymentPayload, requirements);
    } catch (err) {
      record.settlementInFlight = false;
      const reason = err?.errorReason || err?.message || 'settlement_error';
      markProofUncertain(record, reason, {
        verifiedNetwork: record.verifiedNetwork ?? record.network,
        payer: err?.payer,
      });
      applyProofHeaders(record, { status: 'uncertain', uncertain: true });
      logger?.warn?.(
        { err, proofId: record.proofId, network: record.network },
        'x402 payment settlement threw; outcome is uncertain'
      );
      return {
        success: false,
        errorReason: 'settlement_uncertain',
        errorMessage: 'Payment settlement outcome is uncertain; do not retry with the same proof',
        reason,
        transaction: '',
        network: record.verifiedNetwork ?? record.network,
        payer: record.payer ?? undefined,
        proofId: record.proofId,
        uncertain: true,
      };
    }
    record.settlementInFlight = false;

    const settledNetwork = result?.network || requirements?.network || record.network;

    if (!result || result.success !== true) {
      const transaction = typeof result?.transaction === 'string' ? result.transaction : '';
      const reason = result?.errorReason || 'settlement_failed';
      const uncertain =
        Boolean(transaction) ||
        reason === 'unexpected_settle_error' ||
        reason === 'settlement_uncertain';
      if (uncertain) {
        markProofUncertain(record, reason, {
          txHash: transaction || null,
          verifiedNetwork: settledNetwork,
          payer: result?.payer,
        });
      } else {
        markProofFailed(record, reason, {
          verifiedNetwork: settledNetwork,
          payer: result?.payer,
        });
      }
      applyProofHeaders(record, {
        status: uncertain ? 'uncertain' : 'failed',
        uncertain,
        txHash: transaction,
      });
      logger?.warn?.(
        {
          proofId: record.proofId,
          txHash: transaction || null,
          network: settledNetwork,
          reason,
          uncertain,
        },
        uncertain
          ? 'x402 payment settlement outcome is uncertain'
          : 'x402 payment settlement failed'
      );
      return {
        ...(result ?? {}),
        success: false,
        errorReason: reason,
        transaction,
        network: settledNetwork,
        payer: result?.payer ?? record.payer ?? undefined,
        proofId: record.proofId,
        uncertain,
      };
    }

    if (settledNetwork !== record.network) {
      const txHash = typeof result.transaction === 'string' ? result.transaction : '';
      const reason = 'settlement_network_mismatch';
      markProofUncertain(record, reason, {
        txHash: txHash || null,
        verifiedNetwork: settledNetwork,
        payer: result.payer,
      });
      applyProofHeaders(record, {
        status: 'uncertain',
        uncertain: true,
        txHash,
      });
      logger?.error?.(
        {
          proofId: record.proofId,
          expectedNetwork: record.network,
          settledNetwork,
          txHash: txHash || null,
        },
        'x402 settlement network does not match verified payment network'
      );
      return {
        success: false,
        errorReason: reason,
        errorMessage: `Settlement network ${settledNetwork} does not match verified network ${record.network}`,
        transaction: txHash,
        network: settledNetwork,
        expectedNetwork: record.network,
        payer: result.payer ?? record.payer ?? undefined,
        proofId: record.proofId,
        uncertain: true,
      };
    }

    const txHash = typeof result.transaction === 'string' ? result.transaction.trim() : '';
    if (!txHash) {
      const reason = 'settlement_missing_transaction';
      markProofUncertain(record, reason, {
        verifiedNetwork: settledNetwork,
        payer: result.payer,
      });
      applyProofHeaders(record, { status: 'uncertain', uncertain: true });
      logger?.error?.(
        { proofId: record.proofId, network: settledNetwork },
        'x402 settlement succeeded without a transaction hash; outcome is uncertain'
      );
      return {
        success: false,
        errorReason: reason,
        errorMessage: 'Payment settlement succeeded without a transaction hash',
        transaction: '',
        network: settledNetwork,
        payer: result.payer ?? record.payer ?? undefined,
        proofId: record.proofId,
        uncertain: true,
      };
    }

    markProofSettled(record, {
      txHash,
      verifiedNetwork: settledNetwork,
      payer: result.payer,
    });

    let creditStatus = 'skipped';
    if (typeof creditPayment === 'function') {
      try {
        const outcome = await creditPayment({
          agentAddress: record.payer || '',
          txHash,
          serviceId: record.serviceId,
          serviceLabel: record.serviceLabel,
          priceStroops: BigInt(record.amount),
          proofId: record.proofId,
          network: settledNetwork,
          record,
        });
        creditStatus = outcome || 'skipped';
      } catch (err) {
        creditStatus = 'uncertain';
        logger?.warn?.(
          { err, proofId: record.proofId, txHash, agentAddress: record.payer },
          'Failed to credit settled x402 payment on-chain'
        );
      }
    }

    let activityStatus = 'skipped';
    if (typeof recordActivity === 'function') {
      try {
        recordActivity({
          timestamp: new Date().toISOString(),
          agent: record.payer || 'unknown',
          service: record.activityService ?? record.serviceLabel,
          amount: record.price,
          txHash,
          proofId: record.proofId,
          network: settledNetwork,
          status: 'settled',
          creditStatus,
          ...(record.demoRunId ? { demoRunId: record.demoRunId } : {}),
        });
        activityStatus = 'recorded';
      } catch (err) {
        activityStatus = 'failed';
        logger?.warn?.(
          { err, proofId: record.proofId, txHash },
          'Failed to record settled x402 payment activity'
        );
      }
    }

    const uncertain = creditStatus === 'uncertain' || activityStatus === 'failed';
    updateProof(record, {
      creditStatus,
      activityStatus,
      uncertain,
      ...(uncertain && !record.failureReason
        ? {
            failureReason:
              creditStatus === 'uncertain' ? 'payment_credit_uncertain' : 'activity_record_failed',
          }
        : {}),
    });

    applyProofHeaders(record, {
      status: uncertain ? 'settled_uncertain' : 'settled',
      uncertain,
      txHash,
    });
    setResponseHeader(record, 'x-payment-credit-status', creditStatus);

    logger?.info?.(
      {
        proofId: record.proofId,
        txHash,
        network: settledNetwork,
        payer: record.payer,
        creditStatus,
        activityStatus,
        uncertain,
      },
      'x402 payment proof settled and reconciled'
    );

    return {
      ...result,
      success: true,
      transaction: txHash,
      network: settledNetwork,
      payer: record.payer ?? result.payer,
      proofId: record.proofId,
      creditStatus,
      uncertain,
    };
  };

  return wrapped;
}

export function settlementFailedResponseBody(_request, failure) {
  const uncertain =
    failure?.uncertain === true ||
    Boolean(failure?.transaction) ||
    failure?.errorReason === 'settlement_uncertain' ||
    failure?.errorReason === 'settlement_network_mismatch' ||
    failure?.errorReason === 'settlement_missing_transaction';
  return {
    contentType: 'application/json',
    body: {
      error: uncertain ? 'Payment settlement outcome is uncertain' : 'Payment settlement failed',
      code: uncertain ? 'PAYMENT_SETTLEMENT_UNCERTAIN' : 'PAYMENT_SETTLEMENT_FAILED',
      uncertain,
      status: uncertain ? 'uncertain' : 'failed',
      reason: failure?.errorReason ?? 'settlement_failed',
      proofId: failure?.proofId,
      network: failure?.network,
      expectedNetwork: failure?.expectedNetwork,
      transaction: failure?.transaction || undefined,
    },
  };
}
