import { Inject, Injectable, Logger } from "@nestjs/common";
import type { AiProvider } from "../ai/ai-provider.interface";
import { AI_PROVIDER } from "../ai/ai.module";
import { ownRepo } from "../common/own-repo";
import { DiagnosisContextService } from "../retrieval/diagnosis-context.service";
import { PrismaService } from "../database/prisma.service";

// One request does this work, so keep it to what fits in one.
const MOST_ENTRIES = 20;

// Satisfies: FR-21, FR-22
// Replays past failures with a known cause through the CURRENT prompt, model
// and retrieval, and scores the answers. Scoring the diagnosis saved back then
// would give the same number forever, whatever changed since.
//
// The comparison is a deliberately simple keyword-overlap check for now -- not
// semantic similarity via embeddings, which is a documented future
// upgrade (see implementation-plan.md Phase 5 notes). The goal here is a
// tracked accuracy signal over time, not a perfect grader.
@Injectable()
export class EvaluationRunnerService {
  private readonly logger = new Logger(EvaluationRunnerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DiagnosisContextService,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {}

  async run(userId: string): Promise<{ total: number; matched: number; accuracy: number; skipped: number }> {
    const entries = await this.prisma.evaluationSet.findMany({
      where: { build: { repo: ownRepo(userId) } },
      include: { build: { include: { repo: true, diagnosis: true } } },
      orderBy: { build: { startedAt: "desc" } },
      take: MOST_ENTRIES,
    });

    let total = 0;
    let matched = 0;
    for (const { id, expectedRootCause, build } of entries) {
      const logExcerpt = build.diagnosis?.logExcerpt;
      if (!logExcerpt) continue; // diagnosed before logs were kept
      try {
        const [owner, repo] = build.repo.name.split("/");
        const relevantCode = await this.context.findCode(
          { installationId: build.repo.installationId, owner, repo, repoDbId: build.repo.id, commitSha: build.commitSha },
          logExcerpt,
        );
        const { rootCause } = await this.ai.diagnose({ errorSignature: "unknown", logExcerpt, relevantCode });
        const match = this.isSemanticOverlap(rootCause, expectedRootCause);
        await this.prisma.evaluationSet.update({ where: { id }, data: { match } });
        total++;
        if (match) matched++;
      } catch (err) {
        // Not answering is not the same as answering wrong.
        this.logger.warn(`Evaluation entry ${id} could not be checked: ${(err as Error).message}`);
      }
    }

    if (total > 0) await this.prisma.evaluationRun.create({ data: { userId, total, matched } });
    const accuracy = total > 0 ? matched / total : 0;
    this.logger.log(`Evaluation run complete: ${matched}/${total} (${(accuracy * 100).toFixed(1)}%)`);
    return { total, matched, accuracy, skipped: entries.length - total };
  }

  /**
   * Deliberately simple: normalizes both strings and checks for meaningful
   * word overlap above a threshold. Real root-cause text varies in phrasing
   * even when correct, so exact string match would under-count true
   * positives -- but this is still a rough heuristic, not a claim of
   * semantic understanding.
   */
  private isSemanticOverlap(actual: string, expected: string): boolean {
    const normalize = (s: string) =>
      new Set(
        s
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, "")
          .split(/\s+/)
          .filter((w) => w.length > 3), // drop short/common words
      );

    const actualWords = normalize(actual);
    const expectedWords = normalize(expected);
    if (expectedWords.size === 0) return false;

    let overlap = 0;
    for (const word of expectedWords) {
      if (actualWords.has(word)) overlap++;
    }

    return overlap / expectedWords.size >= 0.4; // at least 40% of key expected words present
  }
}
