import { Controller, Get } from "@nestjs/common";
import { CurrentUser, IrisUser } from "../auth/current-user.decorator";
import { ownRepo } from "../common/own-repo";
import { PrismaService } from "../database/prisma.service";

@Controller("dashboard")
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("stats")
  async getDashboardStats(@CurrentUser() user: IrisUser) {
    const ownBuilds = { repo: ownRepo(user.id) };

    // Basic operational metrics for the frontend dashboard (FR-20)
    
    // 1. Build volume by status
    const buildCounts = await this.prisma.build.groupBy({
      by: ["status"],
      where: ownBuilds,
      _count: true,
    });

    const statusMap = buildCounts.reduce((acc, curr) => {
      acc[curr.status] = curr._count;
      return acc;
    }, {} as Record<string, number>);

    // 2. Diagnoses completed
    const diagnoses = await this.prisma.diagnosis.count({ where: { build: ownBuilds } });
    const validated = await this.prisma.diagnosis.count({
      where: {
        build: ownBuilds,
        approvals: { some: {} }, // only a fix that passed its test gets an approval
      },
    });

    // 3. Evaluation accuracy (FR-21), as measured each time it was run
    const runs = await this.prisma.evaluationRun.findMany({ where: { userId: user.id }, orderBy: { ranAt: "desc" }, take: 30 });
    const labelled = await this.prisma.evaluationSet.count({ where: { build: ownBuilds } });

    return {
      builds: {
        success: statusMap["passed"] || 0,
        failed: statusMap["failed"] || 0,
        total: (statusMap["passed"] || 0) + (statusMap["failed"] || 0),
      },
      diagnoses: {
        total: diagnoses,
        validated: validated,
      },
      // Failures with a known cause, and how many of them the latest score is based on (0 = not measured yet).
      labelledCount: labelled,
      evaluatedCount: runs[0]?.total ?? 0,
      evaluationTrend: runs.reverse().map((r) => ({ runAt: r.ranAt.toISOString(), accuracyScore: r.matched / r.total })),
    };
  }
}
