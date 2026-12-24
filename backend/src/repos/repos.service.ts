import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from "@nestjs/common";
import { IrisUser } from "../auth/current-user.decorator";
import { ownRepo } from "../common/own-repo";
import { PrismaService } from "../database/prisma.service";
import { GithubService } from "../github/github.service";

export const AUTONOMY_LEVELS = ["comment_only", "draft_pr_eligible"] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

// Satisfies: FR-2
// Handles repository connection and per-repository autonomy configuration.
@Injectable()
export class ReposService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
  ) {}

  /** The repositories a user has connected. */
  async listForUser(userId: string) {
    return this.prisma.repo.findMany({ where: ownRepo(userId), orderBy: { createdAt: "asc" } });
  }

  /**
   * Connect a repository, or reconnect one that was disconnected. GitHub, not
   * the request, decides what it is called and whether this person may use it.
   */
  async connect(user: IrisUser, params: { githubRepoId: string; installationId: string; autonomyLevel?: AutonomyLevel }) {
    if (params.autonomyLevel) checkLevel(params.autonomyLevel);
    const allowed = await this.github.listRepositoriesFor(params.installationId, user);
    const repo = allowed.find((r) => String(r.id) === String(params.githubRepoId));
    if (!repo) throw new ForbiddenException("You need write access to this repository on GitHub, and the Iris app installed on it");

    const githubRepoId = String(repo.id);
    const existing = await this.prisma.repo.findUnique({ where: { githubRepoId } });
    if (existing && !existing.disconnectedAt && existing.userId !== user.id) {
      throw new ConflictException(`${repo.full_name} is already connected by another user`);
    }

    const data = { userId: user.id, name: repo.full_name, installationId: params.installationId };
    if (existing) {
      return this.prisma.repo.update({
        where: { id: existing.id },
        data: { ...data, disconnectedAt: null, autonomyLevel: params.autonomyLevel ?? existing.autonomyLevel },
      });
    }
    return this.prisma.repo.create({
      data: { ...data, githubRepoId, autonomyLevel: params.autonomyLevel ?? "comment_only" },
    });
  }

  /** Update what Iris may do in a repository (FR-2). */
  async setAutonomy(repoId: string, userId: string, autonomyLevel: AutonomyLevel) {
    checkLevel(autonomyLevel);
    await this.findOwn(repoId, userId);
    return this.prisma.repo.update({ where: { id: repoId }, data: { autonomyLevel } });
  }

  /**
   * Stop watching a repository. Its builds, diagnoses and decisions stay as the
   * audit trail; the indexed source code is deleted.
   */
  async disconnect(repoId: string, userId: string) {
    await this.findOwn(repoId, userId);
    const [repo] = await this.prisma.$transaction([
      this.prisma.repo.update({ where: { id: repoId }, data: { disconnectedAt: new Date() } }),
      this.prisma.codeEmbedding.deleteMany({ where: { repoId } }),
    ]);
    return repo;
  }

  private async findOwn(repoId: string, userId: string) {
    const repo = await this.prisma.repo.findUnique({ where: { id: repoId } });
    if (!repo || repo.userId !== userId) throw new NotFoundException("Repository not found");
    return repo;
  }
}

function checkLevel(level: string): void {
  if (!(AUTONOMY_LEVELS as readonly string[]).includes(level)) throw new BadRequestException(`Unknown autonomy level: ${level}`);
}
