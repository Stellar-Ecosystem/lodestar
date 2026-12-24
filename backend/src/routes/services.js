import { Router } from 'express';
import { paymentMiddlewareFromConfig } from '@x402/express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactStellarScheme } from '@x402/stellar/exact/server';
import config from '../config.js';
import logger from '../lib/logger.js';
import { recordPaymentOnChain, isAgentRegistered } from '../lib/contract.js';
import { usdcToStroops } from '../lib/stroops.js';
import { isValidStellarAddress } from '../middleware/addressValidator.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import { validateWeatherRequest } from './servicesSchemas.js';
import {
  X402_NETWORK,
  X402_SCHEME,
  X402_TESTNET_USDC_ADDRESS,
  createReconcilingFacilitator,
  createX402ProofGuard,
  settlementFailedResponseBody,
} from '../lib/x402Proof.js';

const router = Router();

// Validates and records a payment on-chain. All three guards (txHash presence,
// address format, and agent registration) must pass before touching the contract,
// so a forged or bypass-injected x-payment-address header is silently discarded.
const WEATHER_SERVICE_ID = 1;
const SEARCH_SERVICE_ID = 2;

// Validates and records a payment on-chain. All three guards (txHash presence,
// address format, and agent registration) must pass before touching the contract,
// so a forged or bypass-injected x-payment-address header is silently discarded.
async function creditPayment(agentAddress, txHash, serviceId, priceStroops, serviceLabel) {
  if (!txHash) {
    logger.warn(
      { agentAddress },
      `${serviceLabel} payment skipped: x-payment-transaction header absent (possible middleware bypass)`
    );
    return 'skipped';
  }
  if (!isValidStellarAddress(agentAddress)) {
    logger.warn(
      { agentAddress },
      `${serviceLabel} payment skipped: x-payment-address fails Stellar address validation`
    );
    return 'skipped';
  }
  const registered = await isAgentRegistered(agentAddress);
  if (!registered) {
    logger.warn(
      { agentAddress },
      `${serviceLabel} payment skipped: agent not registered on-chain`
    );
    return 'skipped';
  }

  const credited = await recordPaymentOnChain(agentAddress, serviceId, priceStroops, true);
  if (credited === false) {
    logger.warn(
      { agentAddress, txHash },
      `${serviceLabel} payment credit was not confirmed on-chain`
    );
    return 'uncertain';
  }

  logger.info({ agentAddress, txHash }, `${serviceLabel} payment credited to registered agent`);
  return 'credited';
}

// Activity feed lives in its own dependency-free module so the feed and
// pagination logic stay unit-testable in isolation.
export {
  recordActivity,
  getActivityFeed,
  parseActivityPagination,
  ACTIVITY_MAX_ENTRIES,
  ACTIVITY_DEFAULT_LIMIT,
  ACTIVITY_MAX_LIMIT,
} from '../lib/activityFeed.js';

import {
  recordActivity,
  getActivityFeed,
  parseActivityPagination,
} from '../lib/activityFeed.js';

const PAYMENT_ROUTES = {
  '/weather': {
    serviceId: WEATHER_SERVICE_ID,
    serviceLabel: 'weather',
    activityService: 'Lodestar Weather Service',
    price: config.x402.weatherPrice,
    amount: usdcToStroops(config.x402.weatherPrice),
    network: X402_NETWORK,
    scheme: X402_SCHEME,
    asset: X402_TESTNET_USDC_ADDRESS,
    payTo: config.x402.payTo,
  },
  '/search': {
    serviceId: SEARCH_SERVICE_ID,
    serviceLabel: 'search',
    activityService: 'Lodestar Search Service',
    price: config.x402.searchPrice,
    amount: usdcToStroops(config.x402.searchPrice),
    network: X402_NETWORK,
    scheme: X402_SCHEME,
    asset: X402_TESTNET_USDC_ADDRESS,
    payTo: config.x402.payTo,
  },
};

const baseFacilitator = new HTTPFacilitatorClient({ url: config.x402.facilitatorUrl });
const facilitator = createReconcilingFacilitator({
  facilitator: baseFacilitator,
  logger,
  recordActivity,
  creditPayment: async ({ agentAddress, txHash, serviceId, serviceLabel, priceStroops }) => {
    if (!config.contract.agentsId) return 'skipped';
    if (!agentAddress) {
      logger.warn(
        { serviceLabel, txHash },
        `${serviceLabel} payment credit skipped: verified payer address absent`
      );
      return 'skipped';
    }
    return creditPayment(agentAddress, txHash, serviceId, priceStroops, serviceLabel);
  },
});
const stellarScheme = new ExactStellarScheme();

const paymentConfig = {
  'GET /weather': {
    accepts: {
      scheme: X402_SCHEME,
      price: `$${config.x402.weatherPrice}`,
      network: X402_NETWORK,
      payTo: config.x402.payTo,
    },
    description: 'Real-time weather data via Lodestar',
    settlementFailedResponseBody,
  },
  'GET /search': {
    accepts: {
      scheme: X402_SCHEME,
      price: `$${config.x402.searchPrice}`,
      network: X402_NETWORK,
      payTo: config.x402.payTo,
    },
    description: 'Web search results via Lodestar',
    settlementFailedResponseBody,
  },
};

// Ceiling for GET /demo/weather (#674). Every accepted call costs a
// facilitator verification plus an upstream Open-Meteo fetch, so the route is
// an amplifier: a cheap request to Lodestar becomes an expensive one against
// those upstreams. 30 requests per minute per IP is far above interactive
// use, yet still bounds the amplification — the number is chosen for this
// route's cost profile, not inherited from the generic write limit.
const weatherRateLimiter = createRateLimiter(
  config.rateLimit.weather.max,
  config.rateLimit.weather.windowMs,
);

// Mounted before the x402 middleware so a flood is rejected before it costs a
// facilitator verification or an upstream weather fetch.
router.use('/weather', weatherRateLimiter);

// Validate the exact route price, testnet USDC asset, recipient, and verified
// network before the x402 middleware spends a facilitator call. Claiming the
// proof here also makes duplicate/concurrent requests stop before side effects.
router.use(createX402ProofGuard(PAYMENT_ROUTES, { logger }));

router.use(
  paymentMiddlewareFromConfig(paymentConfig, facilitator, [
    { network: X402_NETWORK, server: stellarScheme },
  ])
);

router.get('/weather', async (req, res) => {
  try {
    // The schema is the route boundary (#675): a malformed request is a 400
    // with a catalogued code, and it never reaches the upstream provider or
    // the contract layer.
    const validation = validateWeatherRequest(req);
    if (!validation.ok) {
      logger.warn(
        { field: validation.field, code: validation.code },
        'Invalid request supplied to GET /demo/weather'
      );
      return res.status(validation.status).json({ error: validation.error, code: validation.code });
    }

    const lat = validation.data.query.lat ?? 40.7128;
    const lon = validation.data.query.lon ?? -74.006;

    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,wind_speed_10m,weather_code` +
      `&forecast_days=1`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Open-Meteo error: ${response.status}`);
    }

    const data = await response.json();
    const current = data.current;

    const result = {
      latitude: lat,
      longitude: lon,
      temperature_c: current.temperature_2m,
      wind_speed_kmh: current.wind_speed_10m,
      weather_code: current.weather_code,
      time: current.time,
    };

    const proof = req.x402Proof;
    if (proof) {
      if (validation.data.query.demoRunId !== undefined) {
        proof.record.demoRunId = validation.data.query.demoRunId;
      }
      logger.info({ lat, lon }, 'Weather request fulfilled');
      return res.json(result);
    }

    // Legacy path preserved for middleware-bypassed/test traffic that supplies
    // the old x-payment-address / x-payment-transaction headers directly.
    const agentAddress = req.headers['x-payment-address'] ?? '';
    const txHash = req.headers['x-payment-transaction'] ?? '';

    recordActivity({
      timestamp: new Date().toISOString(),
      agent: agentAddress || 'unknown',
      service: 'Lodestar Weather Service',
      amount: config.x402.weatherPrice,
      txHash,
      ...(validation.data.query.demoRunId && { demoRunId: validation.data.query.demoRunId }),
    });

    if (agentAddress && config.contract.agentsId) {
      const priceStroops = usdcToStroops(config.x402.weatherPrice);
      creditPayment(agentAddress, txHash, WEATHER_SERVICE_ID, priceStroops, 'weather').catch((err) =>
        logger.warn({ err, agentAddress }, 'Failed to record weather payment for agent')
      );
    }

    logger.info({ lat, lon }, 'Weather request fulfilled');
    if (txHash) res.setHeader('x-payment-transaction', txHash);
    res.json(result);
  } catch (err) {
    logger.error({ err }, 'GET /demo/weather failed');
    res.status(500).json({ error: 'Weather fetch failed', code: 'WEATHER_ERROR' });
  }
});

router.get('/search', async (req, res) => {
  try {
    const rawQuery = req.query.q;
    if (!rawQuery) {
      return res.status(400).json({ error: 'Query parameter `q` is required', code: 'MISSING_QUERY' });
    }

    const sanitizedQ = String(rawQuery)
      .trim()
      .replace(/[\u0000-\u001F\u007F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (sanitizedQ.length === 0 || sanitizedQ.length > 256) {
      logger.warn({ rawQuery }, 'Invalid search query supplied to GET /demo/search');
      return res.status(400).json({ error: 'Search query is invalid or too long', code: 'INVALID_QUERY' });
    }

    const response = await fetch(
      'https://google.serper.dev/search',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': config.braveApiKey,
        },
        body: JSON.stringify({ q: sanitizedQ, num: 5 }),
      }
    );

    if (!response.ok) {
      throw new Error(`Serper Search error: ${response.status}`);
    }

    const data = await response.json();
    const results = (data.organic ?? []).slice(0, 5).map((r) => ({
      title: r.title,
      url: r.link,
      description: r.snippet,
    }));

    const proof = req.x402Proof;
    if (proof) {
      proof.record.demoRunId = req.query.demoRunId ? String(req.query.demoRunId) : undefined;
      logger.info({ q: sanitizedQ }, 'Search request fulfilled');
      return res.json({ query: sanitizedQ, results });
    }

    // Legacy path preserved for middleware-bypassed/test traffic that supplies
    // the old x-payment-address / x-payment-transaction headers directly.
    const searchAgentAddress = req.headers['x-payment-address'] ?? '';
    const searchTxHash = req.headers['x-payment-transaction'] ?? '';

    recordActivity({
      timestamp: new Date().toISOString(),
      agent: searchAgentAddress || 'unknown',
      service: 'Lodestar Search Service',
      amount: config.x402.searchPrice,
      txHash: searchTxHash,
      ...(req.query.demoRunId && { demoRunId: String(req.query.demoRunId) }),
    });

    if (searchAgentAddress && config.contract.agentsId) {
      const priceStroops = usdcToStroops(config.x402.searchPrice);
      creditPayment(searchAgentAddress, searchTxHash, SEARCH_SERVICE_ID, priceStroops, 'search').catch((err) =>
        logger.warn({ err, agentAddress: searchAgentAddress }, 'Failed to record search payment for agent')
      );
    }

    logger.info({ q: sanitizedQ }, 'Search request fulfilled');
    if (searchTxHash) res.setHeader('x-payment-transaction', searchTxHash);
    res.json({ query: sanitizedQ, results });
  } catch (err) {
    logger.error({ err }, 'GET /demo/search failed');
    res.status(500).json({ error: 'Search failed', code: 'SEARCH_ERROR' });
  }
});

router.get('/activity', (req, res) => {
  const { limit, offset, errors } = parseActivityPagination(req.query);
  if (errors.length > 0) {
    logger.warn({ query: req.query, errors }, 'Invalid activity pagination params');
    return res.status(400).json({ error: errors.join('; '), code: 'INVALID_PAGINATION' });
  }

  const feed = getActivityFeed();
  const total = feed.length;
  const items = feed.slice(offset, offset + limit);
  const hasMore = offset + items.length < total;

  logger.info({ limit, offset, total, returned: items.length }, 'Activity feed served');
  res.json({
    activity: items,
    pagination: { total, limit, offset, hasMore },
  });
});

export default router;
