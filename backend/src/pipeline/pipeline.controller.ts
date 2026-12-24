import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CurrentUser, IrisUser } from "../auth/current-user.decorator";
import { ownRepo } from "../common/own-repo";
import { PrismaService } from "../database/prisma.service";
import { toPipelineStage } from "./pipeline-status";

// A worker that died mid-run leaves its build in "diagnosing" forever.
const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/** What Iris is doing right now, for the live view on the home page. */
@Controller("pipeline")
export class PipelineController {
  private readonly maxAttempts: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    // The worker makes one first attempt plus DIAGNOSIS_MAX_RETRIES retries.
    this.maxAttempts = parseInt(config.get<string>("DIAGNOSIS_MAX_RETRIES") ?? "3", 10) + 1;
  }

  @Get("current")
  async current(@CurrentUser() user: IrisUser) {
    const include = { repo: true, diagnosis: { include: { approvals: { orderBy: { createdAt: "desc" as const }, take: 1 } } } };
    const mine = { repo: ownRepo(user.id) };
    const fresh = new Date(Date.now() - STALE_AFTER_MS);

    // Whatever is running now comes first: a reviewer can send an older build back.
    const running = await this.prisma.build.findFirst({
      where: {
        ...mine,
        status: "diagnosing",
        OR: [{ diagnosis: { updatedAt: { gt: fresh } } }, { diagnosis: null, startedAt: { gt: fresh } }],
      },
      orderBy: { startedAt: "desc" },
      include,
    });
    // Pushes also create "queued" build rows that never enter the pipeline, so
    // look only at builds the worker has actually finished with.
    const build = running ?? (await this.prisma.build.findFirst({
      where: { ...mine, status: { not: "diagnosing" }, diagnosis: { isNot: null } },
      orderBy: { startedAt: "desc" },
      include,
    }));
    if (!build) return { stage: "idle" as const };

    const stage = toPipelineStage(build);

    return {
      stage,
      buildId: build.id,
      repo: build.repo.name,
      branch: build.branch,
      commitSha: build.commitSha,
      startedAt: build.startedAt,
      attempt: (build.diagnosis?.retryCount ?? 0) + 1,
      maxAttempts: this.maxAttempts,
      rootCause: build.diagnosis?.rootCause ?? null,
    };
  }
}
