import { InfraClassifierService } from "./infra-classifier.service";

const isInfra = (log: string) => new InfraClassifierService().classify(log).isInfra;

describe("InfraClassifierService", () => {
  it.each([
    "npm error getaddrinfo ENOTFOUND registry.npmjs.org",
    "tar: write error: No space left on device",
    "The runner has received a shutdown signal.",
  ])("recognises a real infrastructure failure: %s", (log) => expect(isInfra(log)).toBe(true));

  it.each([
    "  ✓ retries when it gets ECONNREFUSED (12 ms)\n  ✕ adds up the cart\nAssertionError: expected 10, got 9",
    "  ✓ handles rate limit exceeded (3 ms)\nError: exit code 1",
    "src/a.ts(1,2): error TS2322: wrong type\nRequest timeout",
    "Tests: 1 failed, 4 passed\nsocket hang up",
  ])("leaves a code failure that mentions one to the AI", (log) => expect(isInfra(log)).toBe(false));

  it("still believes the runner when it was shut down mid-test", () => {
    expect(isInfra("✕ adds up\nThe runner has received a shutdown signal.")).toBe(true);
  });
});
