import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { ReposService } from "./repos.service";

jest.mock("../github/github.service", () => ({ GithubService: class {} }));

const me = { id: "u1", githubId: "77", login: "me" };
const input = { githubRepoId: "9", installationId: "5", autonomyLevel: "comment_only" as const };

function setup(existing: any = null) {
  const prisma = {
    repo: {
      findUnique: jest.fn().mockResolvedValue(existing), findMany: jest.fn(),
      create: jest.fn(({ data }: any) => data), update: jest.fn(({ data }: any) => data), delete: jest.fn(),
    },
    codeEmbedding: { deleteMany: jest.fn() },
    $transaction: jest.fn((all: any[]) => Promise.all(all)),
  };
  const github = { listRepositoriesFor: jest.fn().mockResolvedValue([{ id: 9, full_name: "me/app" }]) };
  return { prisma, github, service: new ReposService(prisma as any, github as any) };
}

describe("ReposService", () => {
  it("connects a repo under the name GitHub gives it", async () => {
    const t = setup();
    await expect(t.service.connect(me, input)).resolves.toMatchObject({ userId: "u1", name: "me/app", githubRepoId: "9" });
  });

  it("refuses a repo this person can't write to", async () => {
    const t = setup();
    t.github.listRepositoriesFor.mockResolvedValue([]);
    await expect(t.service.connect(me, input)).rejects.toThrow(ForbiddenException);
    expect(t.prisma.repo.create).not.toHaveBeenCalled();
  });

  it("disconnects without deleting the build history, but drops the indexed code", async () => {
    const t = setup({ id: "r1", userId: "u1" });
    await t.service.disconnect("r1", "u1");
    expect(t.prisma.repo.delete).not.toHaveBeenCalled();
    expect(t.prisma.repo.update.mock.calls[0][0].data.disconnectedAt).toBeInstanceOf(Date);
    expect(t.prisma.codeEmbedding.deleteMany).toHaveBeenCalledWith({ where: { repoId: "r1" } });
  });

  it("can connect a disconnected repo again", async () => {
    const t = setup({ id: "r1", userId: "u1", autonomyLevel: "comment_only", disconnectedAt: new Date() });
    await t.service.connect(me, input);
    expect(t.prisma.repo.update.mock.calls[0][0].data).toMatchObject({ disconnectedAt: null });
  });

  it("stays with whoever connected it, until they disconnect it", async () => {
    const taken = setup({ id: "r1", userId: "someone-else", disconnectedAt: null });
    await expect(taken.service.connect(me, input)).rejects.toThrow(/another/);
    const free = setup({ id: "r1", userId: "someone-else", disconnectedAt: new Date() });
    await expect(free.service.connect(me, input)).resolves.toMatchObject({ userId: "u1", disconnectedAt: null });
  });

  it("lists only connected repos, and answers 'not found' for other people's", async () => {
    const t = setup({ id: "r1", userId: "someone-else" });
    await t.service.listForUser("u1");
    expect(t.prisma.repo.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", disconnectedAt: null });
    await expect(t.service.disconnect("r1", "u1")).rejects.toThrow(NotFoundException);
    await expect(t.service.setAutonomy("r1", "u1", "comment_only")).rejects.toThrow(NotFoundException);
  });

  it("refuses an unknown autonomy level", async () => {
    await expect(setup({ id: "r1", userId: "u1" }).service.setAutonomy("r1", "u1", "auto_merge" as any)).rejects.toThrow(/autonomy/i);
  });
});
