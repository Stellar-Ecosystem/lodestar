import { describe, it, expect, vi, beforeAll } from "vitest";
import request from "supertest";

// The app validates its environment when it is imported, so the required
// variables are set before the module is loaded. `dotenv` never overrides a
// variable that is already set, so these win over `backend/.env`.
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.CONTRACT_ID = "C_INTEGRATION_TEST_CONTRACT";
process.env.SERVER_STELLAR_ADDRESS =
  "GAMASX3TLJIDO42FO3GTX7IQAYN7RJ4U4CXJOROTB7RSV3NGPUEIEQH3";
process.env.SERVER_STELLAR_SECRET =
  "S_INTEGRATION_TEST_SECRET_INTEGRATION_TEST_SECRET_INTEGRATION_";
process.env.STELLAR_RPC_URL = "https://soroban-testnet.stellar.org";
process.env.STELLAR_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
process.env.FACILITATOR_URL = "https://facilitator.example";
process.env.USDC_CONTRACT_ID = "C_INTEGRATION_TEST_USDC";

vi.mock("../src/lib/contract.js", async () => {
  const { createContractMock } = await import("./helpers/contractMock.js");
  return createContractMock();
});

// The x402 payment middleware is stubbed: no facilitator call is attempted.
vi.mock("@x402/express", () => ({
  paymentMiddlewareFromConfig: () => (_req, _res, next) => next(),
}));
vi.mock("@x402/core/server", () => ({
  HTTPFacilitatorClient: vi.fn(() => ({})),
}));
vi.mock("@x402/stellar/exact/server", () => ({
  ExactStellarScheme: vi.fn(() => ({})),
}));
vi.mock("@x402/core/client", () => ({
  x402Client: vi.fn(() => ({ register: vi.fn() })),
  x402HTTPClient: vi.fn(() => ({ fetchWithTx: vi.fn() })),
}));
vi.mock("@x402/stellar", () => ({ createEd25519Signer: vi.fn() }));
vi.mock("@x402/stellar/exact/client", () => ({ ExactStellarScheme: vi.fn() }));

describe("Security Headers (Helmet Middleware)", () => {
  let app;

  beforeAll(async () => {
    const indexModule = await import("../src/index.js");
    app = indexModule.default || indexModule.app;
  });

  it("omits the X-Powered-By header", async () => {
    const response = await request(app).get("/healthz");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("includes X-Content-Type-Options: nosniff", async () => {
    const response = await request(app).get("/healthz");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("includes X-Frame-Options header", async () => {
    const response = await request(app).get("/healthz");
    expect(response.headers["x-frame-options"]).toBeDefined();
    expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
  });

  it("includes Strict-Transport-Security header", async () => {
    const response = await request(app).get("/healthz");
    expect(response.headers["strict-transport-security"]).toBeDefined();
  });

  it("includes Content-Security-Policy header", async () => {
    const response = await request(app).get("/healthz");
    expect(response.headers["content-security-policy"]).toBeDefined();
  });
});
