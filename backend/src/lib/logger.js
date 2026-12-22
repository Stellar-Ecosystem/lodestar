import { AsyncLocalStorage } from 'node:async_hooks';
import pino from 'pino';
import config from '../config.js';

export const requestContext = new AsyncLocalStorage();

export function createLogger(destination) {
  const options = {
    level: config.logLevel,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        "req.headers['payment-signature']",
        "req.headers['payment-authorization']",
        "req.headers['x-payment']",
        "req.headers['x-payment-authorization']",
        "req.headers['x-payment-address']",
        "req.headers['x-payment-transaction']",
      ],
      censor: '[REDACTED]',
    },
    mixin() {
      const context = requestContext.getStore();

      return context?.requestId
        ? { requestId: context.requestId }
        : {};
    },
    ...(!destination && config.nodeEnv === 'development'
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true },
          },
        }
      : {}),
  };

  return pino(options, destination);
}

const logger = createLogger();

export default logger;
