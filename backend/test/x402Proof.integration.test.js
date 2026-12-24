import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.CONTRACT_ID = 'C_X402_PROOF_TEST_CONTRACT';
process.env.SERVER_STELLAR_ADDRESS = 'GAMASX3TLJIDO42FO3GTX7IQAYN7RJ4U4CXJOROTB7RSV3NGPUEIEQH3';
process.env.SERVER_STELLAR_SECRET =
  'S_X402_PROOF_TEST_SECRET_X402_PROOF_TEST_SECRET_X402_PROOF_TEST';
process.env.STELLAR_RPC_URL = 'https://soroban-testnet.stellar.org';
process.env.STELLAR_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
process.env.FACILITATOR_URL = 'https://facilitator.example';
process.env.USDC_CONTRACT_ID = 'C_X402_PROOF_TEST_USDC';
process.env.WEATHER_RATE_LIMIT_MAX = '1000';

const { mockFacilitator } = vi.hoisted(() => ({
  mockFacilitator: {
    getSupported: vi.fn(),
    verify: vi.fn(),
    settle: vi.fn(),
  },
}));

vi.mock('../src/lib/contract.js', async () => {
  const { createContractMock } = await import('./helpers/contractMock.js');
  return createContractMock();
});

vi.mock('../src/lib/activityFeed.js', async () => {
  const actual = await vi.importActual('../src/lib/activityFeed.js');
  return {
    ...actual,
    recordActivity: vi.fn(),
    getActivityFeed: vi.fn(() => []),
  };
});

vi.mock('@x402/core/server', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    HTTPFacilitatorClient: vi.fn(() => mockFacilitator),
  };
});

let app;
let contract;
let activity;
let x402Proof;
let previousFetch;

const PAY_TO = 'GAMASX3TLJIDO42FO3GTX7IQAYN7RJ4U4CXJOROTB7RSV3NGPUEIEQH3';
const VALID_PAYER = 'G' + 'B'.repeat(55);
const TX_HASH = 'a'.repeat(64);
const SUPPORTED = {
  kinds: [
    {
      x402Version: 2,
      scheme: 'exact',
      network: 'stellar:testnet',
      extra: {},
    },
  ],
  extensions: [],
};

const WEATHER_RESPONSE = {
  ok: true,
  json: async () => ({
    current: {
      temperature_2m: 21,
      wind_speed_10m: 7,
      weather_code: 2,
      time: '2026-01-01T00:00',
    },
  }),
};

function buildProof(overrides = {}) {
  const accepted = {
    scheme: 'exact',
    network: 'stellar:testnet',
    amount: '10000',
    asset: x402Proof.X402_TESTNET_USDC_ADDRESS,
    payTo: PAY_TO,
    maxTimeoutSeconds: 300,
    extra: {},
    ...(overrides.accepted ?? {}),
  };
  const paymentPayload = {
    x402Version: overrides.x402Version ?? 2,
    accepted,
    payload: {
      transaction: overrides.transaction ?? 'AAAA_TEST_XDR_PROOF',
    },
    ...(overrides.paymentPayload ?? {}),
  };
  const header = Buffer.from(JSON.stringify(paymentPayload)).toString('base64');
  return { paymentPayload, header };
}

function getWeather(proofHeader, query = '?lat=0&lon=0', path = '/demo/weather') {
  return request(app).get(`${path}${query}`).set('PAYMENT-SIGNATURE', proofHeader);
}

beforeAll(async () => {
  mockFacilitator.getSupported.mockResolvedValue(SUPPORTED);
  const services = await import('../src/routes/services.js');
  x402Proof = await import('../src/lib/x402Proof.js');
  contract = await import('../src/lib/contract.js');
  activity = await import('../src/lib/activityFeed.js');
  app = express();
  app.use(express.json());
  app.use('/demo', services.default);
  previousFetch = global.fetch;
});

beforeEach(() => {
  vi.clearAllMocks();
  x402Proof._resetProofLedger();
  mockFacilitator.getSupported.mockResolvedValue(SUPPORTED);
  mockFacilitator.verify.mockImplementation(async () => ({
    isValid: true,
    payer: VALID_PAYER,
  }));
  mockFacilitator.settle.mockImplementation(async () => ({
    success: true,
    transaction: TX_HASH,
    network: 'stellar:testnet',
    payer: VALID_PAYER,
  }));
  contract.isAgentRegistered.mockResolvedValue(true);
  contract.recordPaymentOnChain.mockResolvedValue(true);
  global.fetch = vi.fn().mockResolvedValue(WEATHER_RESPONSE);
});

afterAll(() => {
  global.fetch = previousFetch;
});

describe('x402 proof route integration (#1170)', () => {
  it('settles an exact-price stellar:testnet USDC proof once and records consistent state', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'SETTLED_XDR_1',
    });

    const res = await getWeather(header);

    expect(res.status).toBe(200);
    expect(res.body.temperature_c).toBe(21);
    expect(mockFacilitator.verify).toHaveBeenCalledTimes(1);
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);

    const proofId = x402Proof.proofIdFor(paymentPayload);
    expect(res.headers['x-payment-proof-id']).toBe(proofId);
    expect(res.headers['x-payment-network']).toBe('stellar:testnet');
    expect(res.headers['x-payment-verification-status']).toBe('settled');
    expect(res.headers['x-payment-credit-status']).toBe('credited');
    expect(res.headers['x-payment-transaction']).toBe(TX_HASH);

    const paymentResponse = JSON.parse(
      Buffer.from(res.headers['payment-response'], 'base64').toString('utf8')
    );
    expect(paymentResponse).toMatchObject({
      success: true,
      transaction: TX_HASH,
      network: 'stellar:testnet',
      payer: VALID_PAYER,
      proofId,
      creditStatus: 'credited',
      uncertain: false,
    });

    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
    expect(activity.recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: VALID_PAYER,
        service: 'Lodestar Weather Service',
        amount: '0.001',
        txHash: TX_HASH,
        proofId,
        network: 'stellar:testnet',
        status: 'settled',
        creditStatus: 'credited',
      })
    );
    expect(contract.recordPaymentOnChain).toHaveBeenCalledTimes(1);
    expect(contract.recordPaymentOnChain).toHaveBeenCalledWith(VALID_PAYER, 1, 10000n, true);

    const ledger = x402Proof.getProof(proofId);
    expect(ledger).toMatchObject({
      status: 'settled',
      verifiedNetwork: 'stellar:testnet',
      txHash: TX_HASH,
      payer: VALID_PAYER,
      creditStatus: 'credited',
      uncertain: false,
    });
  });

  it('rejects a wrong-network proof at the boundary without calling the facilitator or provider', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'PUBTNET_XDR',
      accepted: { network: 'stellar:pubnet' },
    });

    const res = await getWeather(header);

    expect(res.status).toBe(402);
    expect(res.body.code).toBe('PAYMENT_NETWORK_MISMATCH');
    expect(res.body.expectedNetwork).toBe('stellar:testnet');
    expect(res.body.verifiedNetwork).toBe('stellar:pubnet');
    expect(res.body.proofId).toBe(x402Proof.proofIdFor(paymentPayload));
    expect(mockFacilitator.verify).not.toHaveBeenCalled();
    expect(mockFacilitator.settle).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(activity.recordActivity).not.toHaveBeenCalled();
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
  });

  it('rejects wrong-price and wrong-recipient proofs before settlement', async () => {
    const wrongPrice = buildProof({
      transaction: 'WRONG_PRICE_XDR',
      accepted: { amount: '9999' },
    });
    const priceRes = await getWeather(wrongPrice.header);
    expect(priceRes.status).toBe(402);
    expect(priceRes.body.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    const wrongRecipient = buildProof({
      transaction: 'WRONG_RECIPIENT_XDR',
      accepted: { payTo: 'G' + 'C'.repeat(55) },
    });
    const recipientRes = await getWeather(wrongRecipient.header);
    expect(recipientRes.status).toBe(402);
    expect(recipientRes.body.code).toBe('PAYMENT_RECIPIENT_MISMATCH');

    expect(mockFacilitator.verify).not.toHaveBeenCalled();
    expect(mockFacilitator.settle).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
  });

  it('stops a reused proof with 409 and does not duplicate activity, credit, or settlement', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'REUSED_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const first = await getWeather(header);
    expect(first.status).toBe(200);

    const second = await getWeather(header);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({
      code: 'PAYMENT_PROOF_REUSED',
      proofId,
      status: 'settled',
      verifiedNetwork: 'stellar:testnet',
      txHash: TX_HASH,
      uncertain: false,
    });
    expect(mockFacilitator.verify).toHaveBeenCalledTimes(1);
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
    expect(contract.recordPaymentOnChain).toHaveBeenCalledTimes(1);
  });

  it('rejects a concurrent duplicate proof while the first request is still in flight', async () => {
    let releaseVerify;
    const verifyGate = new Promise((resolve) => {
      releaseVerify = resolve;
    });
    mockFacilitator.verify.mockImplementation(async () => {
      await verifyGate;
      return { isValid: true, payer: VALID_PAYER };
    });

    const { header, paymentPayload } = buildProof({
      transaction: 'CONCURRENT_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const firstPromise = getWeather(header).then((res) => res);
    await vi.waitFor(() => expect(mockFacilitator.verify).toHaveBeenCalledTimes(1));

    const second = await getWeather(header);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({
      code: 'PAYMENT_PROOF_IN_PROGRESS',
      proofId,
      verifiedNetwork: 'stellar:testnet',
      uncertain: false,
    });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(activity.recordActivity).not.toHaveBeenCalled();

    releaseVerify();
    const first = await firstPromise;
    expect(first.status).toBe(200);
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);
    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
    expect(contract.recordPaymentOnChain).toHaveBeenCalledTimes(1);
  });

  it('reports uncertain settlement and records no credit when a submitted tx fails confirmation', async () => {
    mockFacilitator.settle.mockResolvedValue({
      success: false,
      transaction: 'FAILED_CONFIRM_TX',
      network: 'stellar:testnet',
      payer: VALID_PAYER,
      errorReason: 'settle_exact_stellar_transaction_failed',
    });
    const { header, paymentPayload } = buildProof({
      transaction: 'UNCERTAIN_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);

    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({
      code: 'PAYMENT_SETTLEMENT_UNCERTAIN',
      uncertain: true,
      status: 'uncertain',
      reason: 'settle_exact_stellar_transaction_failed',
      proofId,
      transaction: 'FAILED_CONFIRM_TX',
      network: 'stellar:testnet',
    });
    expect(res.headers['x-payment-uncertain']).toBe('true');
    expect(res.headers['x-payment-verification-status']).toBe('uncertain');
    expect(res.headers['x-payment-transaction']).toBe('FAILED_CONFIRM_TX');
    expect(activity.recordActivity).not.toHaveBeenCalled();
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();

    const retry = await getWeather(header);
    expect(retry.status).toBe(409);
    expect(retry.body).toMatchObject({
      code: 'PAYMENT_PROOF_UNCERTAIN',
      proofId,
      status: 'uncertain',
      uncertain: true,
    });
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);
  });

  it('reports uncertainty when settlement succeeds but on-chain credit fails', async () => {
    contract.recordPaymentOnChain.mockRejectedValue(new Error('rpc unavailable'));
    const { header, paymentPayload } = buildProof({
      transaction: 'CREDIT_FAIL_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);

    expect(res.status).toBe(200);
    expect(res.headers['x-payment-transaction']).toBe(TX_HASH);
    expect(res.headers['x-payment-credit-status']).toBe('uncertain');
    expect(res.headers['x-payment-uncertain']).toBe('true');
    expect(res.headers['x-payment-verification-status']).toBe('settled_uncertain');

    const paymentResponse = JSON.parse(
      Buffer.from(res.headers['payment-response'], 'base64').toString('utf8')
    );
    expect(paymentResponse).toMatchObject({
      success: true,
      transaction: TX_HASH,
      proofId,
      creditStatus: 'uncertain',
      uncertain: true,
    });

    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
    expect(activity.recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        proofId,
        txHash: TX_HASH,
        status: 'settled',
        creditStatus: 'uncertain',
      })
    );
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'settled',
      uncertain: true,
      creditStatus: 'uncertain',
    });
  });

  it('records a proof as failed when the facilitator rejects verification', async () => {
    mockFacilitator.verify.mockResolvedValue({
      isValid: false,
      invalidReason: 'invalid_exact_stellar_payload_wrong_amount',
      payer: VALID_PAYER,
    });
    const { header, paymentPayload } = buildProof({
      transaction: 'REJECTED_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);
    expect(res.status).toBe(402);
    expect(res.headers['x-payment-verification-status']).toBe('failed');
    expect(mockFacilitator.settle).not.toHaveBeenCalled();
    expect(activity.recordActivity).not.toHaveBeenCalled();
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'failed',
      failureReason: 'invalid_exact_stellar_payload_wrong_amount',
      uncertain: false,
    });

    const retry = await getWeather(header);
    expect(retry.status).toBe(409);
    expect(retry.body).toMatchObject({
      code: 'PAYMENT_PROOF_FAILED',
      proofId,
      status: 'failed',
      uncertain: false,
    });
  });
  it('tracks a trailing-slash request with the same proof ledger entry', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'TRAILING_SLASH_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const first = await getWeather(header, '?lat=0&lon=0', '/demo/weather/');

    expect(first.status).toBe(200);
    expect(first.headers['x-payment-proof-id']).toBe(proofId);
    expect(first.headers['x-payment-verification-status']).toBe('settled');
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'settled',
      txHash: TX_HASH,
    });
    expect(mockFacilitator.verify).toHaveBeenCalledTimes(1);
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);

    const retry = await getWeather(header);
    expect(retry.status).toBe(409);
    expect(retry.body).toMatchObject({
      code: 'PAYMENT_PROOF_REUSED',
      proofId,
      status: 'settled',
    });
    expect(mockFacilitator.settle).toHaveBeenCalledTimes(1);
  });

  it('reports a handler rejection as failed in both the response and proof ledger', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'HANDLER_REJECTED_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header, '?lat=91&lon=0');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_COORDINATES');
    expect(res.headers['x-payment-proof-id']).toBe(proofId);
    expect(res.headers['x-payment-verification-status']).toBe('failed');
    expect(res.headers['x-payment-uncertain']).toBeUndefined();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(activity.recordActivity).not.toHaveBeenCalled();
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'failed',
      failureReason: 'handler_failed_400',
      uncertain: false,
    });
    expect(mockFacilitator.settle).not.toHaveBeenCalled();

    const retry = await getWeather(header);
    expect(retry.status).toBe(409);
    expect(retry.body).toMatchObject({
      code: 'PAYMENT_PROOF_FAILED',
      proofId,
      status: 'failed',
      reason: 'handler_failed_400',
      uncertain: false,
    });
  });

  it('releases the response reference from the ledger after completion', async () => {
    const { header, paymentPayload } = buildProof({
      transaction: 'RESPONSE_RELEASE_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);

    expect(res.status).toBe(200);
    const record = x402Proof.getProof(proofId);
    expect(record).toMatchObject({ status: 'settled', txHash: TX_HASH });
    expect(record.response).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(record, 'response')).toBe(false);
  });

  it('reports credit uncertainty when the agent lookup fails operationally', async () => {
    contract.isAgentRegistered.mockRejectedValue(new Error('rpc unavailable'));
    const { header, paymentPayload } = buildProof({
      transaction: 'AGENT_LOOKUP_FAILED_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);

    expect(res.status).toBe(200);
    expect(res.headers['x-payment-credit-status']).toBe('uncertain');
    expect(res.headers['x-payment-uncertain']).toBe('true');
    expect(res.headers['x-payment-verification-status']).toBe('settled_uncertain');
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
    expect(activity.recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        proofId,
        txHash: TX_HASH,
        status: 'settled',
        creditStatus: 'uncertain',
      })
    );
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'settled',
      creditStatus: 'uncertain',
      uncertain: true,
    });
  });

  it('reports skipped credit when the agent is confirmed unregistered', async () => {
    contract.isAgentRegistered.mockResolvedValue(false);
    const { header, paymentPayload } = buildProof({
      transaction: 'AGENT_UNREGISTERED_XDR',
    });
    const proofId = x402Proof.proofIdFor(paymentPayload);

    const res = await getWeather(header);

    expect(res.status).toBe(200);
    expect(res.headers['x-payment-credit-status']).toBe('skipped');
    expect(res.headers['x-payment-uncertain']).toBeUndefined();
    expect(res.headers['x-payment-verification-status']).toBe('settled');
    expect(contract.recordPaymentOnChain).not.toHaveBeenCalled();
    expect(x402Proof.getProof(proofId)).toMatchObject({
      status: 'settled',
      creditStatus: 'skipped',
      uncertain: false,
    });
  });
});
