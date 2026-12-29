import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { requestContext } from './logger.js';
import {
  observeFacilitatorVerification,
  observePaymentMiddleware,
} from './x402Verification.js';

const PAYMENT_PAYLOAD = {
  x402Version: 2,
  payload: { proof: 'do-not-log-this-proof' },
};
const PAYMENT_REQUIREMENTS = {
  scheme: 'exact',
  network: 'stellar:testnet',
};

function createObservedFacilitator(verify) {
  const logger = { info: vi.fn() };
  const facilitator = observeFacilitatorVerification({ verify }, logger);
  return { facilitator, logger };
}

async function verifyWithRequestId(facilitator, requestId = 'proof-request-123') {
  return requestContext.run({ requestId }, () =>
    facilitator.verify(PAYMENT_PAYLOAD, PAYMENT_REQUIREMENTS),
  );
}

describe('x402 facilitator verification observability', () => {
  it('records successful proof verification with the request ID and safe context', async () => {
    const { facilitator, logger } = createObservedFacilitator(
      vi.fn().mockResolvedValue({ isValid: true, payer: 'must-not-be-logged' }),
    );

    await verifyWithRequestId(facilitator);

    expect(logger.info).toHaveBeenCalledWith(
      {
        event: 'x402.proof_verification',
        outcome: 'verified',
        network: 'stellar:testnet',
        requestId: 'proof-request-123',
      },
      'x402 payment proof verification completed',
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('do-not-log-this-proof');
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('must-not-be-logged');
  });

  it.each([
    [{ isValid: false, invalidReason: 'invalid_signature' }, 'rejected'],
    [{ isValid: false, invalidReason: 'duplicate_payment' }, 'reused_proof'],
    [{ isValid: false, invalidReason: 'network_mismatch' }, 'wrong_network'],
  ])('classifies facilitator rejection as %s', async (result, expectedOutcome) => {
    const { facilitator, logger } = createObservedFacilitator(vi.fn().mockResolvedValue(result));

    await verifyWithRequestId(facilitator);

    expect(logger.info.mock.calls[0][0]).toEqual(
      expect.objectContaining({ outcome: expectedOutcome, requestId: 'proof-request-123' }),
    );
  });

  it('records facilitator timeout separately from proof rejection and rethrows it', async () => {
    const timeout = new Error('Facilitator verify timed out after deadline');
    timeout.name = 'FacilitatorTimeoutError';
    const { facilitator, logger } = createObservedFacilitator(vi.fn().mockRejectedValue(timeout));

    await expect(verifyWithRequestId(facilitator)).rejects.toBe(timeout);
    expect(logger.info.mock.calls[0][0]).toEqual(
      expect.objectContaining({ outcome: 'verification_timeout', requestId: 'proof-request-123' }),
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(timeout.message);
  });

  it('records a previously verified transaction proof as reused', async () => {
    const transaction = 'unique-reused-proof-transaction';
    const { facilitator, logger } = createObservedFacilitator(
      vi.fn().mockResolvedValue({ isValid: true }),
    );
    const payload = { ...PAYMENT_PAYLOAD, payload: { transaction } };

    await requestContext.run({ requestId: 'first-proof-request' }, () =>
      facilitator.verify(payload, PAYMENT_REQUIREMENTS),
    );
    await requestContext.run({ requestId: 'reused-proof-request' }, () =>
      facilitator.verify(payload, PAYMENT_REQUIREMENTS),
    );

    expect(logger.info.mock.calls.map(([fields]) => fields.outcome)).toEqual([
      'verified',
      'reused_proof',
    ]);
    expect(logger.info.mock.calls[1][0].requestId).toBe('reused-proof-request');
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(transaction);
  });

  it('records a wrong-network proof rejected by the x402 middleware', async () => {
    const logger = { info: vi.fn() };
    const app = express();
    app.use((req, res, next) => requestContext.run({ requestId: 'wrong-network-request' }, next));
    app.use(observePaymentMiddleware(
      (_req, res) => res.status(402).json({ error: 'network_mismatch' }),
      logger,
    ));

    const paymentSignature = Buffer.from(JSON.stringify({
      accepted: { network: 'stellar:pubnet' },
      payload: { transaction: 'must-not-be-logged' },
    })).toString('base64');
    const response = await request(app).get('/protected').set('Payment-Signature', paymentSignature);

    expect(response.status).toBe(402);
    expect(logger.info).toHaveBeenCalledWith(
      {
        event: 'x402.proof_verification',
        outcome: 'wrong_network',
        network: 'stellar:testnet',
        requestId: 'wrong-network-request',
      },
      'x402 payment proof verification completed',
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(paymentSignature);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('must-not-be-logged');
  });
});
