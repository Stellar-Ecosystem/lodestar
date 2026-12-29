import { createHash } from 'node:crypto';
import { requestContext } from './logger.js';

const EVENT = 'x402.proof_verification';
const REUSE_WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_PROOFS = 10_000;
const seenProofs = new Map();

function getFailureText(result) {
  return [result?.invalidReason, result?.invalidMessage, result?.error, result?.code]
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase();
}

function proofFingerprint(paymentPayload) {
  const transaction = paymentPayload?.payload?.transaction;
  return typeof transaction === 'string' && transaction.length > 0
    ? createHash('sha256').update(transaction).digest('hex')
    : null;
}

function isPreviouslyVerifiedProof(fingerprint) {
  if (!fingerprint) return false;

  const now = Date.now();
  for (const [key, expiresAt] of seenProofs) {
    if (expiresAt > now) break;
    seenProofs.delete(key);
  }

  const expiresAt = seenProofs.get(fingerprint);
  if (expiresAt && expiresAt > now) return true;
  if (expiresAt) seenProofs.delete(fingerprint);
  return false;
}

function recordVerifiedProof(fingerprint) {
  if (!fingerprint) return;
  seenProofs.delete(fingerprint);
  seenProofs.set(fingerprint, Date.now() + REUSE_WINDOW_MS);
  while (seenProofs.size > MAX_TRACKED_PROOFS) {
    seenProofs.delete(seenProofs.keys().next().value);
  }
}

function suppliedProofNetwork(req) {
  const header = req.headers['payment-signature'] ?? req.headers['x-payment'];
  if (typeof header !== 'string') return undefined;

  try {
    const payload = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
    return payload?.accepted?.network ?? payload?.network;
  } catch {
    return undefined;
  }
}

function logOutcome(logger, outcome, network) {
  const requestId = requestContext.getStore()?.requestId;
  logger.info(
    {
      event: EVENT,
      outcome,
      network,
      ...(requestId ? { requestId } : {}),
    },
    'x402 payment proof verification completed',
  );
}

/** Observe proofs rejected by x402 before the facilitator verify call. */
export function observePaymentMiddleware(middleware, logger, network = 'stellar:testnet') {
  return (req, res, next) => {
    const header = req.headers['payment-signature'] ?? req.headers['x-payment'];
    if (typeof header !== 'string') return middleware(req, res, next);

    const paymentNetwork = suppliedProofNetwork(req);
    const originalJson = res.json;
    let restored = false;
    let outcomeLogged = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      res.json = originalJson;
    };

    res.json = function observeX402Response(body) {
      if (res.statusCode === 402) {
        const outcome = paymentNetwork && paymentNetwork !== network
          ? 'wrong_network'
          : classifyRejection(body);
        logOutcome(logger, outcome, network);
        outcomeLogged = true;
      }
      return originalJson.call(this, body);
    };

    res.once('finish', () => {
      if (!outcomeLogged && res.statusCode === 402) {
        logOutcome(
          logger,
          paymentNetwork && paymentNetwork !== network ? 'wrong_network' : 'rejected',
          network,
        );
      }
      restore();
    });
    const observedNext = (error) => {
      restore();
      next(error);
    };

    try {
      const result = middleware(req, res, observedNext);
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          restore();
          next(error);
        });
      }
      return result;
    } catch (error) {
      restore();
      return next(error);
    }
  };
}

function classifyRejection(result) {
  const reason = getFailureText(result);

  if (/reuse|replay|duplicate|already[\s_-]?(used|spent|processed|settled)/.test(reason)) {
    return 'reused_proof';
  }
  if (/wrong[\s_-]?network|network[\s_-]?(mismatch|invalid|unsupported)|invalid[\s_-]?network|chain[\s_-]?(mismatch|invalid)/.test(reason)) {
    return 'wrong_network';
  }
  return 'rejected';
}

function isTimeout(error) {
  let current = error;
  for (let depth = 0; depth < 10 && current && typeof current === 'object'; depth += 1) {
    if (
      current.name === 'FacilitatorTimeoutError' ||
      current.name === 'TimeoutError' ||
      current.name === 'AbortError' ||
      ['ETIMEDOUT', 'ERR_TIMEOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(current.code) ||
      (typeof current.message === 'string' && /timed?\s*out|timeout|deadline exceeded/i.test(current.message))
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

/**
 * Wrap a facilitator's verify method to log bounded, credential-free outcomes.
 * Request IDs are supplied by the request-context logger middleware.
 */
export function observeFacilitatorVerification(facilitator, logger, network = 'stellar:testnet') {
  if (!facilitator || typeof facilitator.verify !== 'function') return facilitator;

  const verify = facilitator.verify.bind(facilitator);
  facilitator.verify = async (paymentPayload, paymentRequirements) => {
    const resultNetwork = paymentRequirements?.network === network ? network : 'other';
    const fingerprint = proofFingerprint(paymentPayload);
    const reused = isPreviouslyVerifiedProof(fingerprint);

    try {
      const result = await verify(paymentPayload, paymentRequirements);
      if (result?.isValid) {
        logOutcome(logger, reused ? 'reused_proof' : 'verified', resultNetwork);
        recordVerifiedProof(fingerprint);
      } else {
        logOutcome(logger, reused ? 'reused_proof' : classifyRejection(result), resultNetwork);
      }
      return result;
    } catch (error) {
      logOutcome(logger, isTimeout(error) ? 'verification_timeout' : 'verification_error', resultNetwork);
      throw error;
    }
  };

  return facilitator;
}

export { classifyRejection, isTimeout };
