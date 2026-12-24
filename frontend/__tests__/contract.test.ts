import { AGENTS_CONTRACT_ID, DEMO_AGENT_ADDRESS, fetchStats } from '../lib/contract';

describe('contract module constants', () => {
  describe('AGENTS_CONTRACT_ID', () => {
    it('is exported as a string', () => {
      expect(typeof AGENTS_CONTRACT_ID).toBe('string');
    });

    it('falls back to empty string when NEXT_PUBLIC_AGENTS_CONTRACT_ID is not set', () => {
      // In the test environment no env var is configured, so the default kicks in.
      expect(AGENTS_CONTRACT_ID).toBe('');
    });
  });

  describe('DEMO_AGENT_ADDRESS', () => {
    it('is exported as a string', () => {
      expect(typeof DEMO_AGENT_ADDRESS).toBe('string');
    });

    it('falls back to empty string when NEXT_PUBLIC_DEMO_AGENT_ADDRESS is not set', () => {
      expect(DEMO_AGENT_ADDRESS).toBe('');
    });
  });
});

describe('apiFetch error outcomes', () => {
  const originalFetch = global.fetch;
  const originalTimeout = AbortSignal.timeout;

  beforeEach(() => {
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true,
      writable: true,
      value: jest.fn(() => new AbortController().signal),
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true,
      writable: true,
      value: originalTimeout,
    });
  });

  it('preserves the transaction hash and uncertainty on non-2xx responses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 504,
      json: async () => ({
        error: 'Transaction not confirmed: deadbeef',
        code: 'TRANSACTION_TIMEOUT',
        hash: 'deadbeef',
        uncertain: true,
      }),
    }) as unknown as typeof fetch;

    await expect(fetchStats()).rejects.toMatchObject({
      status: 504,
      code: 'TRANSACTION_TIMEOUT',
      hash: 'deadbeef',
      uncertain: true,
    });
  });
});
