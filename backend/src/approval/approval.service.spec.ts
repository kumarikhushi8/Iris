import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ApprovalService } from "./approval.service";

// The real module pulls in @octokit, which ships ESM that ts-jest does not transform.
jest.mock("../github/github.service", () => ({ GithubService: class {} }));

const DIFF = "--- a/test.js\n+++ b/test.js\n@@ -1 +1 @@\n-assert(1 + 1 === 3);\n+assert(1 + 1 === 2);\n";

function setup(autonomyLevel: string) {
  const approval = {
    id: "a1",
    decision: "pending",
    diagnosisId: "12345678-aaaa",
    diagnosis: {
      id: "12345678-aaaa",
      proposedDiff: DIFF,
      rootCause: "wrong assertion",
      confidence: 0.9,
      build: { id: "b1", githubRunId: "100", pullRequestNumber: 7, branch: "main", commitSha: "abc", repoId: "r1", repo: { name: "me/app", installationId: "1", autonomyLevel } },
    },
  };
  const prisma = {
    approval: { findFirst: jest.fn().mockResolvedValue(approval), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    diagnosis: { update: jest.fn() },
    evaluationSet: { upsert: jest.fn() },
    $transaction: jest.fn((all: any[]) => Promise.all(all)),
  };
  const queue = { add: jest.fn() };
  const github = {
    getFileContent: jest.fn().mockResolvedValue("assert(1 + 1 === 3);\n"),
    commitFix: jest.fn(),
    openDraftPullRequest: jest.fn().mockResolvedValue("https://github.com/me/app/pull/1"),
  };
  const metrics = { approvalsTotal: { inc: jest.fn() } };
  return { service: new ApprovalService(prisma as any, github as any, metrics as any, queue as any), approval, prisma, github, queue };
}

describe("ApprovalService", () => {
  it.each(["comment_only", "something_unexpected"])("never touches GitHub for a %s repo", async (level) => {
    const { service, prisma, github } = setup(level);
    await expect(service.approve("a1", "u1")).resolves.toEqual({ prUrl: null });
    expect(github.commitFix).not.toHaveBeenCalled();
    expect(github.openDraftPullRequest).not.toHaveBeenCalled();
    expect(prisma.approval.update.mock.calls[0][0].data).toMatchObject({ decision: "approved", reviewerId: "u1" });
  });

  it("opens a draft PR for a draft_pr_eligible repo", async () => {
    const { service, github } = setup("draft_pr_eligible");
    await expect(service.approve("a1", "u1")).resolves.toEqual({ prUrl: "https://github.com/me/app/pull/1" });
    expect(github.openDraftPullRequest).toHaveBeenCalledTimes(1);
  });

  it("only lists and finds approvals for the caller's own repos", async () => {
    const { service, prisma } = setup("draft_pr_eligible");
    const own = { build: { repo: { userId: "u1", disconnectedAt: null } } };
    await service.listPending("u1");
    expect(prisma.approval.findMany.mock.calls[0][0].where).toEqual({ decision: "pending", diagnosis: own });
    prisma.approval.findFirst.mockResolvedValue(null);
    await expect(service.approve("a1", "u1")).rejects.toThrow(NotFoundException);
    expect(prisma.approval.findFirst.mock.calls[0][0].where).toEqual({ id: "a1", diagnosis: own });
  });

  it("commits exactly the files the fix changes, on a branch of its own", async () => {
    const { service, github } = setup("draft_pr_eligible");
    await service.approve("a1", "u1");
    expect(github.commitFix.mock.calls[0].slice(3)).toEqual([
      "abc", "iris-fix-12345678", expect.any(String), [{ path: "test.js", content: "assert(1 + 1 === 2);\n" }],
    ]);
  });

  it("can be approved again after GitHub fails half way", async () => {
    const { service, prisma, github } = setup("draft_pr_eligible");
    github.openDraftPullRequest.mockRejectedValueOnce(new Error("502"));
    await expect(service.approve("a1", "u1")).rejects.toThrow("502");
    expect(prisma.approval.update).not.toHaveBeenCalled();
    await expect(service.approve("a1", "u1")).resolves.toEqual({ prUrl: "https://github.com/me/app/pull/1" });
  });

  it("explains when the diff no longer fits", async () => {
    const { service, github } = setup("draft_pr_eligible");
    github.getFileContent.mockResolvedValue("something else\n");
    await expect(service.approve("a1", "u1")).rejects.toThrow(BadRequestException);
    expect(github.commitFix).not.toHaveBeenCalled();
  });

  it.each(["comment_only", "draft_pr_eligible"])("uses an approved cause in a %s repo as a known answer for accuracy", async (level) => {
    const { service, prisma } = setup(level);
    await service.approve("a1", "u1");
    expect(prisma.evaluationSet.upsert.mock.calls[0][0]).toMatchObject({ where: { buildId: "b1" }, create: { buildId: "b1", expectedRootCause: "wrong assertion" } });
  });

  describe("requestChanges", () => {
    it("sends the build back with the reviewer's note and the old fix", async () => {
      const { service, prisma, queue } = setup("comment_only");
      await service.requestChanges("a1", "u1", "  Keep the old API ");
      expect(prisma.approval.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: "a1", decision: "pending" },
        data: { decision: "changes_requested", reviewerId: "u1", note: "Keep the old API", decidedDiff: DIFF },
      });
      expect(queue.add.mock.calls[0][1]).toMatchObject({
        buildId: "b1", runId: 100, owner: "me", repo: "app", pullRequestNumber: 7, revision: { note: "Keep the old API", diff: DIFF },
      });
    });

    it("puts the fix back in the queue when it can't be sent", async () => {
      const { service, prisma, queue } = setup("comment_only");
      queue.add.mockRejectedValue(new Error("Redis is down"));
      await expect(service.requestChanges("a1", "u1")).rejects.toThrow("Redis is down");
      expect(prisma.approval.update.mock.calls[0][0].data).toMatchObject({ decision: "pending", reviewerId: null });
      expect(prisma.diagnosis.update.mock.calls.at(-1)[0].data).toEqual({ status: "awaiting_approval" });
    });

    it("only starts one new diagnosis when clicked twice", async () => {
      const { service, prisma, queue } = setup("comment_only");
      prisma.approval.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.requestChanges("a1", "u1")).rejects.toThrow(BadRequestException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("says so when a build is too old to diagnose again", async () => {
      const { service, approval, prisma } = setup("comment_only");
      approval.diagnosis.build.githubRunId = null as any;
      await expect(service.requestChanges("a1", "u1")).rejects.toThrow(/older/);
      expect(prisma.approval.updateMany).not.toHaveBeenCalled();
    });
  });
});
