import { EvaluationRunnerService } from "./evaluation-runner.service";

jest.mock("../github/github.service", () => ({ GithubService: class {} }));

const entry = (id: string, expectedRootCause: string, logExcerpt: string | null = "log " + id) => ({
  id, expectedRootCause,
  build: { commitSha: "c", repo: { id: "r1", name: "me/app", installationId: "1" }, diagnosis: { logExcerpt, rootCause: expectedRootCause } },
});

function setup(entries: any[], answers: Array<string | Error>) {
  const prisma = {
    evaluationSet: { findMany: jest.fn().mockResolvedValue(entries), update: jest.fn() },
    evaluationRun: { create: jest.fn() },
  };
  const ai = { name: "fake", diagnose: jest.fn() };
  answers.forEach((a) => (a instanceof Error ? ai.diagnose.mockRejectedValueOnce(a) : ai.diagnose.mockResolvedValueOnce({ rootCause: a })));
  const context = { findCode: jest.fn().mockResolvedValue([]) };
  return { prisma, ai, service: new EvaluationRunnerService(prisma as any, context as any, ai as any) };
}

describe("EvaluationRunnerService", () => {
  it("scores what the pipeline says now, not the diagnosis saved back then", async () => {
    const t = setup([entry("1", "cart total missing discount"), entry("2", "date parser ignores timezone")],
      ["The cart total is missing the discount", "Something unrelated entirely"]);
    await expect(t.service.run("u1")).resolves.toEqual({ total: 2, matched: 1, accuracy: 0.5, skipped: 0 });
    expect(t.ai.diagnose.mock.calls[0][0].logExcerpt).toBe("log 1");
    expect(t.prisma.evaluationRun.create).toHaveBeenCalledWith({ data: { userId: "u1", total: 2, matched: 1 } });
  });

  it("leaves out what it couldn't check, instead of counting it as wrong", async () => {
    const t = setup([entry("1", "cart total", null), entry("2", "cart total"), entry("3", "cart total")], [new Error("429"), "cart total"]);
    await expect(t.service.run("u1")).resolves.toEqual({ total: 1, matched: 1, accuracy: 1, skipped: 2 });
  });

  it("records nothing when there was nothing to measure", async () => {
    const t = setup([], []);
    await t.service.run("u1");
    expect(t.prisma.evaluationRun.create).not.toHaveBeenCalled();
    expect(t.prisma.evaluationSet.findMany.mock.calls[0][0].where).toEqual({ build: { repo: { userId: "u1", disconnectedAt: null } } });
  });
});
