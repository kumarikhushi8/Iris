import { Injectable, Logger, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { GithubService } from "../github/github.service";
import { applyFix, FileChange, PatchError } from "../common/unified-diff";
import { ownRepo } from "../common/own-repo";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { BUILD_FAILURE_QUEUE } from "../queue/queue.module";
import { BuildFailureJobPayload, DIAGNOSIS_JOB_OPTIONS } from "../queue/build-failure.job";
import { MetricsService } from "../observability/metrics.service";

// Satisfies: FR-15, FR-16, FR-17, FR-18
// This is the ONLY module permitted to call GithubService.openDraftPullRequest.
// Every path that reaches it is preconditioned on an Approval record with
// decision="approved" -- there is no other route to a pull request in
// this codebase.
@Injectable()
export class ApprovalService {
  private readonly logger = new Logger(ApprovalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly metrics: MetricsService,
    @InjectQueue(BUILD_FAILURE_QUEUE) private readonly queue: Queue<BuildFailureJobPayload>,
  ) {}

  async listPending(userId: string) {
    return this.prisma.approval.findMany({
      where: { decision: "pending", diagnosis: { build: { repo: ownRepo(userId) } } },
      include: {
        diagnosis: {
          include: {
            build: { include: { repo: true } },
            sandboxRuns: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
      },
      orderBy: { id: "desc" },
    });
  }

  async getOne(approvalId: string, userId: string) {
    // Scoped in the query, so another user's approval is simply "not found".
    const approval = await this.prisma.approval.findFirst({
      where: { id: approvalId, diagnosis: { build: { repo: ownRepo(userId) } } },
      include: {
        diagnosis: {
          include: {
            build: { include: { repo: true } },
            sandboxRuns: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
      },
    });
    if (!approval) throw new NotFoundException("Approval not found");
    return approval;
  }

  async reject(approvalId: string, reviewerId: string) {
    const approval = await this.getOne(approvalId, reviewerId);
    if (approval.decision !== "pending") {
      throw new BadRequestException(`Approval already has decision: ${approval.decision}`);
    }
    // FR-18: rejection is recorded, no PR path is ever reached.
    this.metrics.approvalsTotal.inc({ decision: "rejected" });
    const [updated] = await this.prisma.$transaction([
      this.prisma.approval.update({
        where: { id: approvalId },
        data: { decision: "rejected", reviewerId, reviewedAt: new Date(), decidedDiff: approval.diagnosis.proposedDiff },
      }),
      this.prisma.diagnosis.update({ where: { id: approval.diagnosisId }, data: { status: "rejected" } }),
    ]);
    return updated;
  }

  /**
   * Sends the build back to the worker for a different fix. This decision stays
   * on record; if the next fix passes, it arrives as a new Approval.
   */
  async requestChanges(approvalId: string, reviewerId: string, note?: string) {
    const approval = await this.getOne(approvalId, reviewerId);
    const { diagnosis } = approval;
    const { build } = diagnosis;
    if (!build.githubRunId) {
      throw new BadRequestException("This build is older than Iris's support for changes. Reject it instead, and re-run the CI job.");
    }

    // Only the first of two clicks gets past this.
    const text = note?.trim() || null;
    const { count } = await this.prisma.approval.updateMany({
      where: { id: approvalId, decision: "pending" },
      data: { decision: "changes_requested", reviewerId, reviewedAt: new Date(), note: text, decidedDiff: diagnosis.proposedDiff },
    });
    if (count === 0) throw new BadRequestException("This fix already has a decision");

    const [owner, repo] = build.repo.name.split("/");
    try {
      await this.prisma.diagnosis.update({ where: { id: diagnosis.id }, data: { status: "diagnosing", retryCount: 0 } });
      await this.queue.add("diagnose", {
        buildId: build.id,
        installationId: build.repo.installationId,
        owner,
        repo,
        repoDbId: build.repoId,
        runId: Number(build.githubRunId),
        commitSha: build.commitSha,
        branch: build.branch,
        pullRequestNumber: build.pullRequestNumber,
        revision: { note: text, diff: diagnosis.proposedDiff ?? "" },
      }, { ...DIAGNOSIS_JOB_OPTIONS, jobId: `revise-${approvalId}` });
    } catch (err) {
      await this.prisma.approval.update({
        where: { id: approvalId },
        data: { decision: "pending", reviewerId: null, reviewedAt: null, note: null, decidedDiff: null },
      });
      await this.prisma.diagnosis.update({ where: { id: diagnosis.id }, data: { status: "awaiting_approval" } });
      throw err;
    }
    this.metrics.approvalsTotal.inc({ decision: "changes_requested" });
    return { decision: "changes_requested" };
  }

  /**
   * The only code path in the entire system that can result in a pull
   * request, and only for draft_pr_eligible repos. The decision is recorded
   * after the PR exists. If anything before that fails, the fix stays in the
   * queue and approving again picks up the same branch and PR.
   */
  async approve(approvalId: string, reviewerId: string): Promise<{ prUrl: string | null }> {
    const approval = await this.getOne(approvalId, reviewerId);
    if (approval.decision !== "pending") {
      throw new BadRequestException(`Approval already has decision: ${approval.decision}`);
    }

    // FR-2: a comment_only repo never receives code from Iris. The reviewer's
    // decision is still recorded (it feeds accuracy), but no branch or pull
    // request is created. Anything other than an explicit draft_pr_eligible
    // is treated as comment_only, so an unexpected value fails safe.
    const { diagnosis } = approval;
    const opensPr = diagnosis.build.repo.autonomyLevel === "draft_pr_eligible";
    const prUrl = opensPr ? await this.openPullRequest(diagnosis) : null;

    await this.prisma.$transaction([
      this.prisma.approval.update({
        where: { id: approvalId },
        data: { decision: "approved", reviewerId, reviewedAt: new Date(), prUrl, decidedDiff: diagnosis.proposedDiff },
      }),
      this.prisma.diagnosis.update({ where: { id: approval.diagnosisId }, data: { status: "approved" } }),
      // FR-21: a cause a person agreed with is a known answer to score later versions against.
      ...(diagnosis.rootCause
        ? [this.prisma.evaluationSet.upsert({
            where: { buildId: diagnosis.build.id },
            create: { buildId: diagnosis.build.id, expectedRootCause: diagnosis.rootCause },
            update: {},
          })]
        : []),
    ]);
    this.metrics.approvalsTotal.inc({ decision: "approved" });
    this.logger.log(`Approval ${approvalId} recorded, ${prUrl ? `draft PR: ${prUrl}` : "repo is comment_only so no PR was opened"}`);
    return { prUrl };
  }

  private async openPullRequest(diagnosis: Awaited<ReturnType<ApprovalService["getOne"]>>["diagnosis"]): Promise<string> {
    if (!diagnosis.proposedDiff) {
      throw new BadRequestException("Diagnosis has no proposed diff to apply");
    }
    const { build } = diagnosis;
    const { installationId } = build.repo;
    const [owner, repo] = build.repo.name.split("/");

    // Apply the diff the sandbox tested to the same commit, never re-derive it.
    let changes: FileChange[];
    try {
      changes = await applyFix(diagnosis.proposedDiff, (path) =>
        this.github.getFileContent(installationId, owner, repo, path, build.commitSha));
    } catch (err) {
      if (err instanceof PatchError) throw new BadRequestException(`The fix can't be applied: ${err.message}`);
      throw err;
    }

    const files = changes.map((c) => c.path);
    const title = `Iris: fix for ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ""}`;
    const branch = `iris-fix-${diagnosis.id.slice(0, 8)}`;
    await this.github.commitFix(installationId, owner, repo, build.commitSha, branch, title, changes);
    return this.github.openDraftPullRequest(installationId, owner, repo, {
      title,
      body: `Automated fix, approved by a human reviewer.\n\n**Root cause:** ${diagnosis.rootCause}\n**Confidence:** ${((diagnosis.confidence ?? 0) * 100).toFixed(0)}%`,
      head: branch,
      base: build.branch,
    });
  }
}
