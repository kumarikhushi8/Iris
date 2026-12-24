import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Job } from "bullmq";
import { BUILD_FAILURE_QUEUE } from "../queue/queue.module";
import { BuildFailureJobPayload } from "../queue/build-failure.job";
import { PrismaService } from "../database/prisma.service";
import { GithubService } from "../github/github.service";
import { AI_PROVIDER } from "../ai/ai.module";
import type { AiProvider, DiagnosisResult, FixAttempt } from "../ai/ai-provider.interface";
import { LogNormalizationService } from "../retrieval/log-normalization.service";
import { DiagnosisContextService } from "../retrieval/diagnosis-context.service";
import { InfraClassifierService } from "../retrieval/infra-classifier.service";
import { SandboxExecutorService } from "../sandbox/sandbox-executor.service";
import { redactSecrets } from "../common/redact-secrets";
import { MetricsService } from "../observability/metrics.service";
import { NotificationService } from "../notification/notification.service";

// Satisfies: FR-8, FR-9, FR-10, FR-12, FR-13, FR-14
// Full Phase 3 pipeline: diagnose -> apply proposed fix in an isolated
// sandbox -> validate by actually running tests -> on failure, retry with
// the sandbox output as new context, bounded by DIAGNOSIS_MAX_RETRIES ->
// on exhaustion, mark inconclusive. No fix is ever posted as a pull
// request here (that requires human approval, Phase 4, FR-17) -- this
// worker only ever comments, regardless of outcome.
//
// A job can run more than once (the queue retries it, or a worker dies), so
// every step here is safe to repeat.
type Outcome = "validated" | "inconclusive" | "no_fix_proposed" | "untested";

const DIAGNOSIS_STATUS: Record<Outcome, string> = {
  validated: "awaiting_approval",
  inconclusive: "inconclusive",
  no_fix_proposed: "no_fix",
  untested: "untested",
};

@Processor(BUILD_FAILURE_QUEUE)
export class BuildFailureProcessor extends WorkerHost {
  private readonly logger = new Logger(BuildFailureProcessor.name);
  private readonly maxRetries: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly logNormalization: LogNormalizationService,
    private readonly infraClassifier: InfraClassifierService,
    private readonly context: DiagnosisContextService,
    private readonly sandbox: SandboxExecutorService,
    private readonly config: ConfigService,
    private readonly metrics: MetricsService,
    private readonly notification: NotificationService,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {
    super();
    this.maxRetries = parseInt(this.config.get<string>("DIAGNOSIS_MAX_RETRIES") ?? "3", 10);
  }

  async process(job: Job<BuildFailureJobPayload>): Promise<void> {
    try {
      await this.diagnose(job.data);
    } catch (err) {
      const attempts = job.opts?.attempts ?? 1;
      const left = attempts - (job.attemptsMade + 1);
      this.logger.error(`Diagnosis failed (${left} queue attempts left): ${(err as Error).message}`, (err as Error).stack);
      if (left <= 0) await this.giveUp(job.data, err as Error);
      throw err; // the queue schedules the next attempt
    }
  }

  private async diagnose(data: BuildFailureJobPayload): Promise<void> {
    const processingStart = Date.now();
    this.logger.log(`Diagnosing failed build ${data.owner}/${data.repo}@${data.commitSha}`);

    const build = await this.findBuild(data);
    if (!build) {
      this.logger.warn("No matching build row found; skipping");
      return;
    }
    if (build.diagnosis && !["diagnosing", "validating"].includes(build.diagnosis.status)) {
      this.logger.warn(`Build ${build.id} is already diagnosed (${build.diagnosis.status}); skipping`);
      return;
    }

    await this.prisma.build.update({ where: { id: build.id }, data: { status: "diagnosing" } });

    // --- Step 1: gather context (FR-8, FR-9) --------------------------------
    const logExcerpt = (data.revision && build.diagnosis?.logExcerpt) || (await this.readLog(data));
    const diagnosis = await this.prisma.diagnosis.upsert({
      where: { buildId: build.id },
      create: { buildId: build.id, status: "diagnosing", logExcerpt },
      update: { status: "diagnosing", logExcerpt, retryCount: 0 },
    });

    // FR-11: Pre-AI infra classifier — short-circuit if the log matches a
    // known infrastructure failure pattern (OOM, disk, DNS, runner issues).
    // No AI token is spent; we post a targeted comment and mark inconclusive.
    const infraCheck = this.infraClassifier.classify(logExcerpt);
    if (infraCheck.isInfra && !data.revision) {
      await this.prisma.diagnosis.update({
        where: { id: diagnosis.id },
        data: { status: "inconclusive", fixType: "infra", rootCause: infraCheck.reason, confidence: 1.0 },
      });
      await this.prisma.build.update({ where: { id: build.id }, data: { status: "failed" } });
      await this.comment(data, this.formatInfraComment(infraCheck.reason));
      this.finish("infra", processingStart);
      return;
    }

    const relevantCode = await this.context.findCode(data, logExcerpt);

    // --- Steps 2-3: diagnose, validate in sandbox, retry on failure ---------
    // (FR-10, FR-12, FR-13, FR-14)
    const previousAttempts: FixAttempt[] = data.revision
      ? [{ diff: data.revision.diff, failure: "The tests passed, but the reviewer asked for changes." }]
      : [];
    let result: DiagnosisResult | null = null;
    let outcome: Outcome = "inconclusive";
    let tried = 0;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      this.logger.log(`Attempt ${attempt + 1}/${this.maxRetries + 1}: calling AI provider "${this.ai.name}"...`);
      result = await this.ai.diagnose({
        errorSignature: "unknown",
        logExcerpt,
        relevantCode,
        previousAttempts: [...previousAttempts],
        reviewerNote: data.revision?.note ?? undefined,
      });
      this.logger.log(`AI provider responded (confidence: ${result.confidence})`);

      // FR-11: infra-classified or diff-less diagnoses are never sandboxed --
      // there is nothing to validate, only to report.
      const hasFix = !!result.proposedDiff && result.fixType !== "infra";
      await this.prisma.diagnosis.update({
        where: { id: diagnosis.id },
        data: {
          rootCause: result.rootCause,
          fixType: result.fixType,
          proposedDiff: result.proposedDiff,
          confidence: result.confidence,
          retryCount: attempt,
          ...(hasFix && { status: "validating" }),
        },
      });
      if (!hasFix) {
        outcome = "no_fix_proposed";
        break;
      }

      const sandboxResult = await this.sandbox.runTests(
        data.installationId, data.owner, data.repo, data.commitSha, result.proposedDiff!,
      );
      tried++;
      await this.prisma.sandboxRun.create({
        data: {
          diagnosisId: diagnosis.id,
          result: sandboxResult.result,
          testLog: sandboxResult.testLog,
          durationMs: sandboxResult.durationMs,
        },
      });

      if (sandboxResult.result === "pass") {
        outcome = "validated";
        break;
      }
      if (sandboxResult.result === "unavailable") {
        // Another fix would not get tested either.
        this.logger.error(`Sandbox unavailable: ${sandboxResult.testLog}`);
        outcome = "untested";
        break;
      }

      this.logger.log(`Sandbox validation ${sandboxResult.result} on attempt ${attempt + 1}/${this.maxRetries + 1}`);
      previousAttempts.push({ diff: result.proposedDiff!, failure: sandboxResult.testLog });
      // Back to thinking: lets GET /pipeline/current show the retry as it happens.
      await this.prisma.diagnosis.update({
        where: { id: diagnosis.id },
        data: { status: "diagnosing", retryCount: Math.min(attempt + 1, this.maxRetries) },
      });
    }

    const saveStatus = this.prisma.diagnosis.update({
      where: { id: diagnosis.id },
      data: { status: DIAGNOSIS_STATUS[outcome] },
    });
    if (outcome === "validated") {
      // Satisfies: FR-15 -- every validated fix gets a pending Approval record,
      // together with the status, so a repeated job can never add a second one.
      await this.prisma.$transaction([
        saveStatus,
        this.prisma.approval.create({ data: { diagnosisId: diagnosis.id, decision: "pending" } }),
      ]);
    } else {
      await saveStatus;
    }
    await this.prisma.build.update({ where: { id: build.id }, data: { status: "failed" } });

    if (outcome === "validated") {
      // FR-19: Notify human reviewers based on confidence threshold
      await this.notification.notifyReviewers({
        diagnosisId: diagnosis.id,
        repoName: data.repo,
        pullRequestNumber: data.pullRequestNumber ?? undefined,
        branch: data.branch,
        confidence: result!.confidence,
      });
    }

    // --- Step 4: surface the result (comment-only, always) -----------------
    // Human approval (Phase 4, FR-15-18) is required before any fix can be
    // proposed as a pull request. This worker never opens one.
    await this.comment(data, this.formatComment(outcome, result!, tried));
    this.finish(outcome, processingStart);
    this.logger.log(`Diagnosis ${diagnosis.id} completed with outcome "${outcome}" for build ${build.id}`);
  }

  private findBuild(data: BuildFailureJobPayload) {
    const include = { diagnosis: true };
    if (data.buildId) return this.prisma.build.findUnique({ where: { id: data.buildId }, include });
    // Jobs queued by a version that did not send buildId yet.
    return this.prisma.build.findFirst({
      where: { repoId: data.repoDbId, commitSha: data.commitSha },
      orderBy: { startedAt: "desc" },
      include,
    });
  }

  private async readLog(data: BuildFailureJobPayload): Promise<string> {
    try {
      const url = await this.github.getWorkflowRunLogsUrl(data.installationId, data.owner, data.repo, data.runId);
      return await this.logNormalization.fetchAndNormalize(url);
    } catch (err) {
      this.logger.warn(`Log retrieval failed, falling back to minimal context: ${(err as Error).message}`);
      return redactSecrets(
        `Workflow run ${data.runId} failed on branch ${data.branch}. Log retrieval failed: ${(err as Error).message}`,
      );
    }
  }

  /** Out of retries: close the build with the reason, rather than leaving it "diagnosing" forever. */
  private async giveUp(data: BuildFailureJobPayload, cause: Error): Promise<void> {
    try {
      const build = await this.findBuild(data);
      if (!build) return;
      const closed = { status: "error", rootCause: `Iris could not finish this one: ${redactSecrets(cause.message).slice(0, 500)}` };
      await this.prisma.diagnosis.upsert({
        where: { buildId: build.id },
        create: { buildId: build.id, ...closed },
        update: closed,
      });
      await this.prisma.build.update({ where: { id: build.id }, data: { status: "failed" } });
      this.metrics.diagnosesTotal.inc({ outcome: "error" });
    } catch (err) {
      this.logger.error(`Could not record the failed diagnosis: ${(err as Error).message}`);
    }
  }

  /** The result is already saved, so a comment that can't be posted must not undo it. */
  private async comment(data: BuildFailureJobPayload, body: string): Promise<void> {
    if (!data.pullRequestNumber) return;
    try {
      await this.github.postComment(data.installationId, data.owner, data.repo, data.pullRequestNumber, body);
    } catch (err) {
      this.logger.warn(`Could not comment on PR #${data.pullRequestNumber}: ${(err as Error).message}`);
    }
  }

  private finish(outcome: string, startedAt: number): void {
    this.metrics.diagnosesTotal.inc({ outcome });
    this.metrics.diagnosisLatency.observe((Date.now() - startedAt) / 1000);
  }

  private formatComment(outcome: Outcome, diagnosisResult: DiagnosisResult, tried: number): string {
    const site = this.config.get<string>("FRONTEND_URL")?.replace(/\/+$/, "");
    const queue = site ? `[Iris approval queue](${site}/approvals)` : "Iris approval queue";
    const status: Record<Outcome, string> = {
      validated: `✅ A fix was applied in an isolated sandbox and your tests passed. Review it in the ${queue}.`,
      inconclusive: `⚠️ Iris tried ${tried} ${tried === 1 ? "fix" : "fixes"} in the sandbox and none passed your tests. This one needs a person.`,
      no_fix_proposed: "ℹ️ Iris has no safe fix to suggest for this failure.",
      untested: "⚠️ Iris found a possible fix, but it could not be tested because the sandbox is not available, so it is not being suggested.",
    };
    return [
      "**🤖 Iris diagnosis**",
      "",
      `**Likely cause:** ${diagnosisResult.rootCause}`,
      `**Category:** ${diagnosisResult.fixType}`,
      `**Confidence:** ${(diagnosisResult.confidence * 100).toFixed(0)}%`,
      `**Fix status:** ${status[outcome]}`,
    ].join("\n");
  }

  private formatInfraComment(reason: string): string {
    return [
      "**🤖 Iris diagnosis — infrastructure failure**",
      "",
      `**Likely cause:** ${reason}`,
      "**Category:** infra",
      "",
      "This failure matches a known infrastructure pattern (not a code bug). " +
        "No fix can be automatically proposed — re-running the job is the recommended next step.",
    ].join("\n");
  }
}
