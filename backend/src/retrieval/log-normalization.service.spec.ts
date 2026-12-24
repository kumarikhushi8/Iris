import AdmZip from "adm-zip";
import { LogNormalizationService } from "./log-normalization.service";

async function excerpt(files: Record<string, string>) {
  const zip = new AdmZip();
  for (const [name, text] of Object.entries(files)) zip.addFile(name, Buffer.from(text));
  const service = new LogNormalizationService();
  jest.spyOn(service as any, "fetchWithRetry").mockResolvedValue(zip.toBuffer());
  return service.fetchAndNormalize("url");
}

const FAILURE = "2026-01-01T00:00:00.0000000Z AssertionError: cart total\n##[error]Process completed with exit code 1.\n";
const NOISE = "error page built, expected assets, fail-safe on\n".repeat(900);

describe("LogNormalizationService", () => {
  it("picks the job GitHub marked as failed, not the wordiest one", async () => {
    const text = await excerpt({ "0_test.txt": FAILURE, "1_docs.txt": NOISE, "test/2_Run.txt": FAILURE, "docs/2_Build.txt": NOISE });
    expect(text).toContain("AssertionError: cart total");
    expect(text).not.toContain("error page built");
  });

  it("keeps the failure when long cleanup output follows it", async () => {
    const text = await excerpt({ "test/2_Run.txt": FAILURE, "test/9_Post.txt": "cleaning up\n".repeat(3000) });
    expect(text).toContain("AssertionError: cart total");
    expect(text.length).toBeLessThanOrEqual(12_000);
  });

  it("falls back to the tail when there is no marker", async () => {
    expect(await excerpt({ "test/1_Run.txt": "x\n".repeat(9000) + "Error: boom" })).toContain("Error: boom");
  });

  it("orders steps by number", async () => {
    const text = await excerpt({ "t/10_b.txt": "second", "t/2_a.txt": "first" });
    expect(text.indexOf("first")).toBeLessThan(text.indexOf("second"));
  });
});
