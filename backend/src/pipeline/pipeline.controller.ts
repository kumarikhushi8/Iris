import { Controller, Get, Headers } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { requireUserId } from "../common/require-user-id";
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
  async current(@Headers("x-user-id") userId: string) {
    requireUserId(userId);

    // Pushes also create "queued" build rows that never enter the pipeline, so
    // look only at builds the worker has actually picked up.
    const build = await this.prisma.build.findFirst({
      where: { repo: { userId }, OR: [{ status: "diagnosing" }, { diagnosis: { isNot: null } }] },
      orderBy: { startedAt: "desc" },
      include: { repo: true, diagnosis: { include: { approval: true } } },
    });
    if (!build) return { stage: "idle" as const };

    const stage = toPipelineStage(build);
    const running = stage === "diagnosing" || stage === "testing";
    if (running && Date.now() - build.startedAt.getTime() > STALE_AFTER_MS) {
      return { stage: "idle" as const };
    }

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
