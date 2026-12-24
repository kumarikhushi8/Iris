import { NotFoundException } from "@nestjs/common";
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
      proposedDiff: DIFF,
      rootCause: "wrong assertion",
      confidence: 0.9,
      build: { branch: "main", commitSha: "abc", repo: { name: "me/app", installationId: "1", autonomyLevel } },
    },
  };
  const prisma = {
    approval: { findFirst: jest.fn().mockResolvedValue(approval), findMany: jest.fn(), update: jest.fn() },
  };
  const github = {
    getFileContent: jest.fn().mockResolvedValue("assert(1 + 1 === 3);\n"),
    commitFixToNewBranch: jest.fn().mockResolvedValue("iris-fix-12345678"),
    openDraftPullRequest: jest.fn().mockResolvedValue("https://github.com/me/app/pull/1"),
  };
  const metrics = { approvalsTotal: { inc: jest.fn() } };
  return { service: new ApprovalService(prisma as any, github as any, metrics as any), prisma, github };
}

describe("ApprovalService", () => {
  it.each(["comment_only", "something_unexpected"])("never touches GitHub for a %s repo", async (level) => {
    const { service, prisma, github } = setup(level);
    await expect(service.approve("a1", "u1")).resolves.toEqual({ prUrl: null });
    expect(github.commitFixToNewBranch).not.toHaveBeenCalled();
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
    const own = { build: { repo: { userId: "u1" } } };
    await service.listPending("u1");
    expect(prisma.approval.findMany.mock.calls[0][0].where).toEqual({ decision: "pending", diagnosis: own });
    prisma.approval.findFirst.mockResolvedValue(null);
    await expect(service.approve("a1", "u1")).rejects.toThrow(NotFoundException);
    expect(prisma.approval.findFirst.mock.calls[0][0].where).toEqual({ id: "a1", diagnosis: own });
  });
});
