import * as crypto from "crypto";
import { WebhookController } from "./webhook.controller";

jest.mock("../github/github.service", () => ({ GithubService: class {} }));

const SECRET = "s3cret";
const event = (over = {}) => ({
  action: "completed",
  installation: { id: 5 },
  repository: { id: 9, name: "app", owner: { login: "me" } },
  workflow_run: {
    id: 100, run_attempt: 1, conclusion: "failure", head_sha: "sha", head_branch: "main",
    run_started_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:02:00Z", ...over,
  },
});

function setup() {
  let n = 0;
  const prisma = {
    repo: { findFirst: jest.fn().mockResolvedValue({ id: "r1" }) },
    build: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(async () => ({ id: `b${++n}` })), update: jest.fn() },
  };
  const github = { findOpenPullRequestForBranch: jest.fn().mockResolvedValue(7) };
  const queue = { add: jest.fn() };
  const controller = new WebhookController(
    { get: () => SECRET } as any, prisma as any, github as any, { webhooksReceived: { inc: jest.fn() } } as any, {} as any, queue as any);
  const res: any = { status: jest.fn().mockReturnThis(), send: jest.fn() };
  const send = (body: any, signature?: string) => {
    const rawBody = Buffer.from(JSON.stringify(body));
    const good = "sha256=" + crypto.createHmac("sha256", SECRET).update(rawBody).digest("hex");
    return controller.handle({ rawBody, body } as any, res, signature ?? good, "workflow_run");
  };
  return { prisma, github, queue, res, send };
}

describe("WebhookController", () => {
  it("records a passing build", async () => {
    const t = setup();
    await t.send(event({ conclusion: "success" }));
    expect(t.prisma.build.create.mock.calls[0][0].data).toMatchObject({ repoId: "r1", status: "passed", durationMs: 120_000 });
    expect(t.queue.add).not.toHaveBeenCalled();
  });

  it("queues every failed workflow on a commit, each with its own build", async () => {
    const t = setup();
    await t.send(event({ id: 100 }));
    await t.send(event({ id: 101 }));
    await t.send(event({ id: 100, run_attempt: 2 }));
    expect(t.queue.add.mock.calls.map((c) => c[1].buildId)).toEqual(["b1", "b2", "b3"]);
    expect(new Set(t.queue.add.mock.calls.map((c) => c[2].jobId)).size).toBe(3);
  });

  it("counts a delivery GitHub sends twice once", async () => {
    const t = setup();
    t.prisma.build.findFirst.mockResolvedValue({ id: "seen" });
    await t.send(event({ conclusion: "success" }));
    await t.send(event());
    expect(t.prisma.build.create).not.toHaveBeenCalled();
    expect(t.prisma.build.update).not.toHaveBeenCalled();
    expect(t.queue.add.mock.calls[0][1].buildId).toBe("seen"); // the worker skips it if it is already diagnosed
  });

  it("asks the queue to retry failures", async () => {
    const t = setup();
    await t.send(event());
    expect(t.queue.add.mock.calls[0][2]).toMatchObject({ attempts: 3, backoff: { type: "exponential" } });
  });

  it("still diagnoses when the PR lookup fails", async () => {
    const t = setup();
    t.github.findOpenPullRequestForBranch.mockRejectedValue(new Error("502"));
    await t.send(event());
    expect(t.queue.add.mock.calls[0][1].pullRequestNumber).toBeNull();
  });

  it("ignores cancelled runs, Iris's own branches and disconnected repos", async () => {
    const t = setup();
    await t.send(event({ conclusion: "cancelled" }));
    await t.send(event({ head_branch: "iris-fix-1" }));
    expect(t.prisma.build.create).not.toHaveBeenCalled();
    await t.send(event());
    expect(t.prisma.repo.findFirst.mock.calls[0][0].where).toEqual({ githubRepoId: "9", disconnectedAt: null });
  });

  it.each(["bad", "sha256=" + "0".repeat(64)])("answers 401 to the signature %s", async (signature) => {
    const t = setup();
    await t.send(event(), signature);
    expect(t.res.status).toHaveBeenCalledWith(401);
    expect(t.queue.add).not.toHaveBeenCalled();
  });
});
