import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { EventEmitter } from 'node:events';
import {
  X402_SCHEME,
  X402_NETWORK,
  X402_TESTNET_USDC_ADDRESS,
  PROOF_TTL_MS,
  decodeProofHeader,
  proofIdFor,
  validateProofPayload,
  claimProof,
  getProof,
  markProofSettled,
  markProofFailed,
  _resetProofLedger,
  _setProofTtlForTests,
  createReconcilingFacilitator,
  createX402ProofGuard,
} from './x402Proof.js';

const PAY_TO = 'G' + 'A'.repeat(55);
const PAYER = 'G' + 'B'.repeat(55);

const ROUTE = {
  serviceId: 1,
  serviceLabel: 'weather',
  activityService: 'Lodestar Weather Service',
  price: '0.001',
  amount: 10000n,
  network: X402_NETWORK,
  scheme: X402_SCHEME,
  asset: X402_TESTNET_USDC_ADDRESS,
  payTo: PAY_TO,
};

const REQUIREMENTS = {
  scheme: 'exact',
  network: 'stellar:testnet',
  amount: '10000',
  asset: X402_TESTNET_USDC_ADDRESS,
  payTo: PAY_TO,
};

function makePayload(overrides = {}) {
  return {
    x402Version: overrides.x402Version ?? 2,
    accepted: {
      scheme: 'exact',
      network: 'stellar:testnet',
      amount: '10000',
      asset: X402_TESTNET_USDC_ADDRESS,
      payTo: PAY_TO,
      ...(overrides.accepted ?? {}),
    },
    payload: {
      transaction: overrides.transaction ?? 'PROOF_XDR_1',
    },
  };
}

function reserve(paymentPayload = makePayload(), route = ROUTE) {
  const validation = validateProofPayload(paymentPayload, route);
  expect(validation.ok).toBe(true);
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
    routePath: '/weather',
    routeMethod: 'GET',
  });
  expect(claim.ok).toBe(true);
  return {
    record: claim.record,
    payload: paymentPayload,
    proofId: validation.proofId,
  };
}

function makeFacilitator(overrides = {}) {
  return {
    getSupported: vi.fn(async () => ({ kinds: [], extensions: [] })),
    verify: vi.fn(async () => ({
      isValid: true,
      payer: PAYER,
    })),
    settle: vi.fn(async () => ({
      success: true,
      transaction: 'tx-hash-1',
      network: 'stellar:testnet',
      payer: PAYER,
    })),
    ...overrides,
  };
}

function makeReconciler(facilitator, overrides = {}) {
  const deps = {
    facilitator,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    recordActivity: vi.fn(),
    creditPayment: vi.fn(async () => 'credited'),
    ...overrides,
  };
  return {
    ...deps,
    facilitator: createReconcilingFacilitator(deps),
  };
}

beforeEach(() => {
  _resetProofLedger();
  _setProofTtlForTests(PROOF_TTL_MS);
});

afterAll(() => {
  _setProofTtlForTests(PROOF_TTL_MS);
});

describe('x402 proof parsing and validation', () => {
  it('decodes only base64 JSON proof headers', () => {
    const encoded = Buffer.from(JSON.stringify(makePayload())).toString('base64');
    expect(decodeProofHeader(encoded)).toEqual({
      ok: true,
      value: makePayload(),
    });
    expect(decodeProofHeader('not-base64!')).toEqual({ ok: false });
    expect(decodeProofHeader(Buffer.from('not json').toString('base64'))).toEqual({
      ok: false,
    });
    expect(decodeProofHeader(Buffer.from('[]').toString('base64'))).toEqual({
      ok: false,
    });
    expect(decodeProofHeader(undefined)).toEqual({ ok: false });
  });

  it('accepts an exact stellar:testnet USDC proof and derives a deterministic identity', () => {
    const payload = makePayload();
    const result = validateProofPayload(payload, ROUTE);

    expect(result).toMatchObject({
      ok: true,
      proofId: proofIdFor(payload),
      network: 'stellar:testnet',
      amount: '10000',
      asset: X402_TESTNET_USDC_ADDRESS,
      payTo: PAY_TO,
    });
    expect(proofIdFor(payload)).toBe(proofIdFor(makePayload()));
    expect(proofIdFor(payload)).not.toBe(proofIdFor(makePayload({ transaction: 'PROOF_XDR_2' })));
    expect(proofIdFor(payload)).not.toBe(
      proofIdFor(makePayload({ accepted: { network: 'stellar:pubnet' } }))
    );
  });

  it.each([
    ['wrong version', { x402Version: 1 }, 'PAYMENT_PROOF_UNSUPPORTED_VERSION'],
    ['wrong scheme', { accepted: { scheme: 'upto' } }, 'PAYMENT_SCHEME_MISMATCH'],
    ['wrong network', { accepted: { network: 'stellar:pubnet' } }, 'PAYMENT_NETWORK_MISMATCH'],
    ['wrong asset', { accepted: { asset: 'C' + 'A'.repeat(55) } }, 'PAYMENT_ASSET_MISMATCH'],
    [
      'wrong recipient',
      { accepted: { payTo: 'G' + 'C'.repeat(55) } },
      'PAYMENT_RECIPIENT_MISMATCH',
    ],
    ['wrong amount', { accepted: { amount: '10001' } }, 'PAYMENT_AMOUNT_MISMATCH'],
    ['non-numeric amount', { accepted: { amount: '1.0' } }, 'PAYMENT_AMOUNT_MISMATCH'],
    ['missing transaction', { transaction: '' }, 'PAYMENT_PROOF_MALFORMED'],
  ])('rejects %s with %s', (_name, overrides, expectedCode) => {
    const result = validateProofPayload(makePayload(overrides), ROUTE);
    expect(result.ok).toBe(false);
    expect(result.code).toBe(expectedCode);
    if (expectedCode === 'PAYMENT_NETWORK_MISMATCH') {
      expect(result.verifiedNetwork).toBe('stellar:pubnet');
      expect(result.expectedNetwork).toBe('stellar:testnet');
    }
  });
});

describe('proof ledger uniqueness and lifecycle', () => {
  it('rejects a second claim for the same proof while the first is pending', () => {
    const { proofId } = reserve();
    const second = claimProof({
      proofId,
      network: X402_NETWORK,
      scheme: X402_SCHEME,
      amount: '10000',
      asset: X402_TESTNET_USDC_ADDRESS,
      payTo: PAY_TO,
      serviceId: 1,
      serviceLabel: 'weather',
    });

    expect(second.ok).toBe(false);
    expect(second.existing.proofId).toBe(proofId);
    expect(second.existing.status).toBe('pending');
  });

  it('never downgrades a settled proof to failed', () => {
    const { proofId } = reserve();
    markProofSettled(proofId, {
      txHash: 'tx-settled',
      verifiedNetwork: 'stellar:testnet',
      payer: PAYER,
    });
    markProofFailed(proofId, 'late_failure');

    expect(getProof(proofId)).toMatchObject({
      status: 'settled',
      txHash: 'tx-settled',
      failureReason: null,
      payer: PAYER,
    });
  });

  it('expires stale proof claims after the TTL so storage is bounded', async () => {
    _setProofTtlForTests(5);
    const { proofId } = reserve();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(getProof(proofId)).toBeNull();
    const reclaimed = claimProof({
      proofId,
      network: X402_NETWORK,
      scheme: X402_SCHEME,
      amount: '10000',
      asset: X402_TESTNET_USDC_ADDRESS,
      payTo: PAY_TO,
      serviceId: 1,
      serviceLabel: 'weather',
    });
    expect(reclaimed.ok).toBe(true);
  });
});

describe('x402 settlement reconciler', () => {
  it('verifies, settles, records activity, and credits once for a unique proof', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator();
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);

    const verifyResult = await facilitator.verify(payload, REQUIREMENTS);
    expect(verifyResult).toMatchObject({ isValid: true, payer: PAYER });
    expect(getProof(proofId)).toMatchObject({
      status: 'verified',
      verifiedNetwork: 'stellar:testnet',
      payer: PAYER,
    });

    const settleResult = await facilitator.settle(payload, REQUIREMENTS);
    expect(settleResult).toMatchObject({
      success: true,
      transaction: 'tx-hash-1',
      network: 'stellar:testnet',
      proofId,
      creditStatus: 'credited',
      uncertain: false,
    });
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: PAYER,
        txHash: 'tx-hash-1',
        proofId,
        network: 'stellar:testnet',
        creditStatus: 'credited',
      })
    );
    expect(creditPayment).toHaveBeenCalledTimes(1);
    expect(creditPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        agentAddress: PAYER,
        txHash: 'tx-hash-1',
        serviceId: 1,
        serviceLabel: 'weather',
        priceStroops: 10000n,
        proofId,
        network: 'stellar:testnet',
      })
    );

    const duplicate = await facilitator.settle(payload, REQUIREMENTS);
    expect(duplicate).toMatchObject({
      success: false,
      errorReason: 'payment_proof_reused',
      transaction: 'tx-hash-1',
      uncertain: false,
    });
    expect(base.settle).toHaveBeenCalledTimes(1);
    expect(creditPayment).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledTimes(1);
  });

  it('blocks an in-flight duplicate settlement before calling the facilitator again', async () => {
    const { payload, proofId } = reserve();
    let releaseSettle;
    const settleGate = new Promise((resolve) => {
      releaseSettle = resolve;
    });
    const base = makeFacilitator({
      settle: vi.fn(async () => {
        await settleGate;
        return {
          success: true,
          transaction: 'tx-concurrent',
          network: 'stellar:testnet',
          payer: PAYER,
        };
      }),
    });
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);

    await facilitator.verify(payload, REQUIREMENTS);
    const first = facilitator.settle(payload, REQUIREMENTS).then((result) => result);
    await vi.waitFor(() => expect(base.settle).toHaveBeenCalledTimes(1));

    const second = await facilitator.settle(payload, REQUIREMENTS);
    expect(second).toMatchObject({
      success: false,
      errorReason: 'payment_proof_in_progress',
      proofId,
      uncertain: false,
    });
    expect(base.settle).toHaveBeenCalledTimes(1);
    expect(recordActivity).not.toHaveBeenCalled();

    releaseSettle();
    const firstResult = await first;
    expect(firstResult).toMatchObject({
      success: true,
      transaction: 'tx-concurrent',
    });
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(creditPayment).toHaveBeenCalledTimes(1);
  });

  it('rejects requirements that drift from the verified proof boundary', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator();
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);

    const result = await facilitator.verify(payload, {
      ...REQUIREMENTS,
      network: 'stellar:pubnet',
    });

    expect(result).toMatchObject({
      isValid: false,
      invalidReason: 'payment_network_mismatch',
    });
    expect(base.verify).not.toHaveBeenCalled();
    expect(getProof(proofId)).toMatchObject({
      status: 'failed',
      failureReason: 'payment_network_mismatch',
    });
    expect(recordActivity).not.toHaveBeenCalled();
    expect(creditPayment).not.toHaveBeenCalled();
  });

  it('marks verification failures as failed and never settles', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator({
      verify: vi.fn(async () => ({
        isValid: false,
        invalidReason: 'invalid_exact_stellar_payload_wrong_amount',
        payer: PAYER,
      })),
    });
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);

    const result = await facilitator.verify(payload, REQUIREMENTS);
    expect(result.isValid).toBe(false);
    expect(getProof(proofId)).toMatchObject({
      status: 'failed',
      failureReason: 'invalid_exact_stellar_payload_wrong_amount',
      uncertain: false,
    });
    expect(base.settle).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
    expect(creditPayment).not.toHaveBeenCalled();
  });

  it('marks a thrown verification call as failed and preserves the error', async () => {
    const { payload } = reserve();
    const error = Object.assign(new Error('facilitator verify timed out'), {
      name: 'FacilitatorTimeoutError',
    });
    const base = makeFacilitator({
      verify: vi.fn(async () => {
        throw error;
      }),
    });
    const { facilitator } = makeReconciler(base);

    await expect(facilitator.verify(payload, REQUIREMENTS)).rejects.toBe(error);
  });

  it.each([
    [
      'settle throws',
      async () => {
        throw new Error('network timeout');
      },
      {
        success: false,
        errorReason: 'settlement_uncertain',
        uncertain: true,
      },
      'uncertain',
    ],
    [
      'settle returns success false with a submitted transaction',
      async () => ({
        success: false,
        transaction: 'tx-submitted-but-failed',
        network: 'stellar:testnet',
        payer: PAYER,
        errorReason: 'settle_exact_stellar_transaction_failed',
      }),
      {
        success: false,
        errorReason: 'settle_exact_stellar_transaction_failed',
        transaction: 'tx-submitted-but-failed',
        uncertain: true,
      },
      'uncertain',
    ],
    [
      'settle returns success false before submission',
      async () => ({
        success: false,
        transaction: '',
        network: 'stellar:testnet',
        payer: PAYER,
        errorReason: 'settle_exact_stellar_signer_selection_failed',
      }),
      {
        success: false,
        errorReason: 'settle_exact_stellar_signer_selection_failed',
        transaction: '',
        uncertain: false,
      },
      'failed',
    ],
  ])(
    '%s produces aligned ledger and response state',
    async (_name, settleImpl, expectedResult, expectedStatus) => {
      const { payload, proofId } = reserve();
      const base = makeFacilitator({ settle: vi.fn(settleImpl) });
      const { facilitator, recordActivity, creditPayment } = makeReconciler(base);
      await facilitator.verify(payload, REQUIREMENTS);

      const result = await facilitator.settle(payload, REQUIREMENTS);

      expect(result).toMatchObject(expectedResult);
      expect(getProof(proofId)).toMatchObject({
        status: expectedStatus,
        uncertain: expectedStatus === 'uncertain',
      });
      expect(recordActivity).not.toHaveBeenCalled();
      expect(creditPayment).not.toHaveBeenCalled();
    }
  );

  it('marks settlement uncertain when the facilitator reports a different network', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator({
      settle: vi.fn(async () => ({
        success: true,
        transaction: 'tx-wrong-network',
        network: 'stellar:pubnet',
        payer: PAYER,
      })),
    });
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);
    await facilitator.verify(payload, REQUIREMENTS);

    const result = await facilitator.settle(payload, REQUIREMENTS);

    expect(result).toMatchObject({
      success: false,
      errorReason: 'settlement_network_mismatch',
      expectedNetwork: 'stellar:testnet',
      network: 'stellar:pubnet',
      transaction: 'tx-wrong-network',
      uncertain: true,
    });
    expect(getProof(proofId)).toMatchObject({
      status: 'uncertain',
      verifiedNetwork: 'stellar:pubnet',
      txHash: 'tx-wrong-network',
      uncertain: true,
    });
    expect(recordActivity).not.toHaveBeenCalled();
    expect(creditPayment).not.toHaveBeenCalled();
  });

  it('marks settlement uncertain when success omits the transaction hash', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator({
      settle: vi.fn(async () => ({
        success: true,
        transaction: '',
        network: 'stellar:testnet',
        payer: PAYER,
      })),
    });
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);
    await facilitator.verify(payload, REQUIREMENTS);

    const result = await facilitator.settle(payload, REQUIREMENTS);

    expect(result).toMatchObject({
      success: false,
      errorReason: 'settlement_missing_transaction',
      uncertain: true,
    });
    expect(getProof(proofId).status).toBe('uncertain');
    expect(recordActivity).not.toHaveBeenCalled();
    expect(creditPayment).not.toHaveBeenCalled();
  });

  it('reports credit uncertainty while still recording the settled payment once', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator();
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base, {
      creditPayment: vi.fn(async () => {
        throw new Error('contract write failed');
      }),
    });
    await facilitator.verify(payload, REQUIREMENTS);

    const result = await facilitator.settle(payload, REQUIREMENTS);

    expect(result).toMatchObject({
      success: true,
      transaction: 'tx-hash-1',
      creditStatus: 'uncertain',
      uncertain: true,
    });
    expect(getProof(proofId)).toMatchObject({
      status: 'settled',
      creditStatus: 'uncertain',
      uncertain: true,
    });
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({ creditStatus: 'uncertain' })
    );
    expect(creditPayment).toHaveBeenCalledTimes(1);
  });

  it('reports uncertainty when activity persistence fails after settlement', async () => {
    const { payload, proofId } = reserve();
    const base = makeFacilitator();
    const { facilitator, creditPayment } = makeReconciler(base, {
      recordActivity: vi.fn(() => {
        throw new Error('disk full');
      }),
    });
    await facilitator.verify(payload, REQUIREMENTS);

    const result = await facilitator.settle(payload, REQUIREMENTS);

    expect(result).toMatchObject({
      success: true,
      transaction: 'tx-hash-1',
      creditStatus: 'credited',
      uncertain: true,
    });
    expect(getProof(proofId)).toMatchObject({
      status: 'settled',
      activityStatus: 'failed',
      uncertain: true,
    });
    expect(creditPayment).toHaveBeenCalledTimes(1);
  });

  it('does not call the facilitator when settling a proof that already failed', async () => {
    const { payload, proofId } = reserve();
    markProofFailed(proofId, 'invalid_exact_stellar_payload_wrong_amount');
    const base = makeFacilitator();
    const { facilitator, recordActivity, creditPayment } = makeReconciler(base);

    const result = await facilitator.settle(payload, REQUIREMENTS);

    expect(result).toMatchObject({
      success: false,
      errorReason: 'payment_proof_failed',
      uncertain: false,
    });
    expect(base.settle).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
    expect(creditPayment).not.toHaveBeenCalled();
  });
});

describe('x402 proof guard lifecycle', () => {
  function makeResponse() {
    const res = new EventEmitter();
    res.headersSent = false;
    res.statusCode = 200;
    res.writableEnded = false;
    res.writableFinished = false;
    res.setHeader = vi.fn();
    res.removeHeader = vi.fn();
    res.writeHead = vi.fn(function writeHead(statusCode) {
      res.statusCode = statusCode;
      res.headersSent = true;
      return res;
    });
    res.status = vi.fn(function status(statusCode) {
      res.statusCode = statusCode;
      return res;
    });
    res.json = vi.fn(function json() {
      res.headersSent = true;
      return res;
    });
    return res;
  }

  function guardRequest(payload) {
    const res = makeResponse();
    const req = {
      method: 'GET',
      path: '/weather',
      headers: {
        'payment-signature': Buffer.from(JSON.stringify(payload)).toString('base64'),
      },
      query: {},
    };
    const guard = createX402ProofGuard(
      { '/weather': ROUTE },
      { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }
    );
    const next = vi.fn();
    guard(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    return { res, proofId: proofIdFor(payload) };
  }

  it('normalizes trailing slashes in the guard route lookup', () => {
    const payload = makePayload({ transaction: 'TRAILING_SLASH_PROOF' });
    const res = makeResponse();
    const req = {
      method: 'GET',
      path: '/weather//',
      headers: {
        'payment-signature': Buffer.from(JSON.stringify(payload)).toString('base64'),
      },
      query: {},
    };
    const guard = createX402ProofGuard(
      { '/weather': ROUTE },
      { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }
    );
    const next = vi.fn();
    guard(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(getProof(proofIdFor(payload))).toMatchObject({
      routePath: '/weather',
      status: 'pending',
    });
  });

  it('does not touch a newer claim when an expired request finishes', async () => {
    const payload = makePayload({ transaction: 'TTL_REUSE_PROOF' });
    const proofId = proofIdFor(payload);

    _setProofTtlForTests(1);
    const first = guardRequest(payload);
    const firstRecord = getProof(proofId);
    expect(firstRecord.response).toBe(first.res);

    await new Promise((resolve) => setTimeout(resolve, 5));
    _setProofTtlForTests(PROOF_TTL_MS);
    const second = guardRequest(payload);
    const secondRecord = getProof(proofId);

    expect(secondRecord).not.toBe(firstRecord);
    expect(secondRecord.response).toBe(second.res);

    first.res.emit('finish');

    expect(getProof(proofId)).toBe(secondRecord);
    expect(secondRecord).toMatchObject({ status: 'pending' });
    expect(secondRecord.response).toBe(second.res);
    expect(firstRecord.response).toBeUndefined();
  });

  it('marks an unfinished closed response uncertain even when end was called', () => {
    const payload = makePayload({ transaction: 'CLOSE_BEFORE_FLUSH_PROOF' });
    const { res, proofId } = guardRequest(payload);
    res.writableEnded = true;
    res.writableFinished = false;

    res.emit('close');

    const record = getProof(proofId);
    expect(record).toMatchObject({
      status: 'uncertain',
      failureReason: 'request_aborted',
      uncertain: true,
    });
    expect(record.response).toBeUndefined();
  });

  it('leaves an in-flight settlement outcome to the settle reconciler on close', () => {
    const payload = makePayload({ transaction: 'SETTLEMENT_IN_FLIGHT_PROOF' });
    const { res, proofId } = guardRequest(payload);
    const record = getProof(proofId);
    record.status = 'verified';
    record.settlementInFlight = true;
    res.writableEnded = true;
    res.writableFinished = false;

    res.emit('close');

    expect(getProof(proofId)).toBe(record);
    expect(record).toMatchObject({
      status: 'verified',
      settlementInFlight: true,
    });
    expect(record.response).toBeUndefined();
  });
});
