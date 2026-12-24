import { DiagnosisContextService } from "../retrieval/diagnosis-context.service";
import { InfraClassifierService } from "../retrieval/infra-classifier.service";
import { StructuralRetrievalService } from "../retrieval/structural-retrieval.service";
import { BuildFailureProcessor } from "./build-failure.processor";

// The real module pulls in @octokit, which ships ESM that ts-jest does not transform.
jest.mock("../github/github.service", () => ({ GithubService: class {} }));

const DIFF = "--- a/test.js\n+++ b/test.js\n@@ -1 +1 @@\n-1\n+2\n";
const answer = (diff: string | null = DIFF, extra = {}) => ({ rootCause: "Wrong total", fixType: "test", confidence: 0.9, proposedDiff: diff, ...extra });

function setup(opts: { diagnosis?: any; log?: string; code?: string; env?: Record<string, string> } = {}) {
  // Just enough of the database to see what state a build ends in.
  const db = { build: { id: "b1", status: "queued", diagnosis: opts.diagnosis ?? null } as any, approvals: [] as any[], runs: [] as any[] };
  const prisma: any = {
    build: {
      findUnique: async ({ where }: any) => (where.id === "b1" ? db.build : null),
      findFirst: async () => db.build,
      update: async ({ data }: any) => Object.assign(db.build, data),
    },
    diagnosis: {
      upsert: async ({ create, update }: any) =>
        (db.build.diagnosis = db.build.diagnosis ? { ...db.build.diagnosis, ...update } : { id: "d1", ...create }),
      update: async ({ data }: any) => Object.assign(db.build.diagnosis, data),
    },
    approval: { create: async ({ data }: any) => db.approvals.push(data) },
    sandboxRun: { create: async ({ data }: any) => db.runs.push(data) },
    $transaction: (all: any[]) => Promise.all(all),
  };
  const github: any = {
    getWorkflowRunLogsUrl: jest.fn().mockResolvedValue("url"),
    getFileContent: jest.fn().mockResolvedValue(opts.code ?? "1\n"),
    postComment: jest.fn().mockResolvedValue(undefined),
  };
  const ai = { name: "fake", diagnose: jest.fn().mockResolvedValue(answer()) };
  const sandbox = { runTests: jest.fn().mockResolvedValue({ result: "pass", testLog: "ok", durationMs: 1 }) };
  const embedding = { retrieveSimilar: jest.fn().mockResolvedValue([]) };
  const metrics = { diagnosesTotal: { inc: jest.fn() }, diagnosisLatency: { observe: jest.fn() } };
  const processor = new BuildFailureProcessor(
    prisma, github,
    { fetchAndNormalize: jest.fn().mockResolvedValue(opts.log ?? "FAIL test.js boom") } as any,
    new InfraClassifierService(),
    new DiagnosisContextService(github, new StructuralRetrievalService(), embedding as any),
    sandbox as any,
    { get: (k: string) => opts.env?.[k] } as any,
    metrics as any,
    { notifyReviewers: jest.fn() } as any,
    ai as any,
  );
  const run = (data = {}, job = {}) =>
    processor.process({
      data: { buildId: "b1", owner: "me", repo: "app", repoDbId: "r1", runId: 1, commitSha: "c", branch: "main", installationId: "1", pullRequestNumber: 7, ...data },
      opts: { attempts: 3 }, attemptsMade: 0, ...job,
    } as any);
  const comment = () => github.postComment.mock.calls[0]?.[4] as string;
  return { db, github, ai, sandbox, run, comment };
}

describe("BuildFailureProcessor", () => {
  it("queues a tested fix for review", async () => {
    const t = setup();
    await t.run();
    expect(t.db.build).toMatchObject({ status: "failed", diagnosis: { status: "awaiting_approval", proposedDiff: DIFF } });
    expect(t.db.approvals).toHaveLength(1);
    expect(t.comment()).toMatch(/passed/);
  });

  it("diagnoses the build it was queued for, not the newest one on that commit", async () => {
    const t = setup();
    await t.run({ buildId: "gone" });
    expect(t.ai.diagnose).not.toHaveBeenCalled();
  });

  describe("when the AI provider fails", () => {
    it("lets the queue retry, without closing the build", async () => {
      const t = setup();
      t.ai.diagnose.mockRejectedValueOnce(new Error("429 rate limit"));
      await expect(t.run()).rejects.toThrow("429");
      expect(t.db.build.diagnosis.status).toBe("diagnosing");
      await t.run({}, { attemptsMade: 1 });
      expect(t.db.build.diagnosis.status).toBe("awaiting_approval");
      expect(t.db.approvals).toHaveLength(1);
    });

    it("says so, instead of showing 'diagnosing' forever, once retries run out", async () => {
      const t = setup();
      t.ai.diagnose.mockRejectedValue(new Error("429 rate limit"));
      await expect(t.run({}, { attemptsMade: 2 })).rejects.toThrow("429");
      expect(t.db.build).toMatchObject({ status: "failed", diagnosis: { status: "error" } });
      expect(t.db.build.diagnosis.rootCause).toContain("429 rate limit");
    });
  });

  it("does not repeat finished work when a job runs twice", async () => {
    const t = setup({ diagnosis: { id: "d1", status: "awaiting_approval" } });
    await t.run();
    expect(t.ai.diagnose).not.toHaveBeenCalled();
    expect(t.db.approvals).toHaveLength(0);
  });

  it("keeps the result when the PR comment can't be posted", async () => {
    const t = setup();
    t.github.postComment.mockRejectedValue(new Error("403"));
    await t.run();
    expect(t.db.build.diagnosis.status).toBe("awaiting_approval");
  });

  it("shows the AI every earlier attempt, then gives up honestly", async () => {
    const t = setup({ env: { DIAGNOSIS_MAX_RETRIES: "2" } });
    t.sandbox.runTests.mockResolvedValue({ result: "fail", testLog: "expected 2", durationMs: 1 });
    await t.run();
    expect(t.ai.diagnose).toHaveBeenCalledTimes(3);
    expect(t.ai.diagnose.mock.calls[2][0].previousAttempts).toEqual([{ diff: DIFF, failure: "expected 2" }, { diff: DIFF, failure: "expected 2" }]);
    expect(t.db.build.diagnosis.status).toBe("inconclusive");
    expect(t.db.approvals).toHaveLength(0);
    expect(t.comment()).toMatch(/3 fixes.*none passed/i);
    expect(t.comment()).not.toMatch(/awaiting|review it/i);
  });

  it("never queues a fix that was not tested, and does not waste retries on it", async () => {
    const t = setup();
    t.sandbox.runTests.mockResolvedValue({ result: "unavailable", testLog: "Docker is not installed", durationMs: 1 });
    await t.run();
    expect(t.ai.diagnose).toHaveBeenCalledTimes(1);
    expect(t.db.build.diagnosis.status).toBe("untested");
    expect(t.db.approvals).toHaveLength(0);
    expect(t.comment()).toMatch(/could not be tested/i);
  });

  it("does not count 'no fix' as something waiting for approval", async () => {
    const t = setup();
    t.ai.diagnose.mockResolvedValue(answer(null));
    await t.run();
    expect(t.db.build.diagnosis.status).toBe("no_fix");
    expect(t.db.approvals).toHaveLength(0);
    expect(t.comment()).not.toMatch(/validated|awaiting/i);
  });

  it("links the comment to the real review page, or not at all", async () => {
    const withUrl = setup({ env: { FRONTEND_URL: "https://iris.example/" } });
    await withUrl.run();
    expect(withUrl.comment()).toContain("(https://iris.example/approvals)");
    const without = setup();
    await without.run();
    expect(without.comment()).not.toContain("](");
  });

  it("hides secrets in source code from the AI", async () => {
    const t = setup({ code: `const stripe = "sk_live_${"a".repeat(24)}";` });
    await t.run();
    expect(t.ai.diagnose.mock.calls[0][0].relevantCode[0].content).toBe('const stripe = "[REDACTED_STRIPE_KEY]";');
  });

  it("keeps the redacted log, so the failure can be replayed later", async () => {
    const t = setup({ log: "FAIL test.js" });
    await t.run();
    expect(t.db.build.diagnosis.logExcerpt).toBe("FAIL test.js");
  });

  it("finds a new fix from what the reviewer asked for", async () => {
    const t = setup({ diagnosis: { id: "d1", status: "diagnosing", logExcerpt: "ECONNREFUSED old log" } });
    await t.run({ revision: { note: "Keep the old API", diff: "OLD" } });
    expect(t.github.getWorkflowRunLogsUrl).not.toHaveBeenCalled();
    expect(t.ai.diagnose.mock.calls[0][0]).toMatchObject({
      logExcerpt: "ECONNREFUSED old log", reviewerNote: "Keep the old API", previousAttempts: [{ diff: "OLD" }],
    });
    expect(t.db.approvals).toHaveLength(1);
  });
});
