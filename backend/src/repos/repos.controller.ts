import { Body, Controller, Delete, Get, Param, Patch, Post } from "@nestjs/common";
import { CurrentUser, IrisUser } from "../auth/current-user.decorator";
import { GithubService } from "../github/github.service";
import { AutonomyLevel, ReposService } from "./repos.service";

// Satisfies: FR-2
// Repository connection + autonomy configuration endpoints.
@Controller("repos")
export class ReposController {
  constructor(
    private readonly reposService: ReposService,
    private readonly githubService: GithubService,
  ) {}

  /** List all repos connected by the signed-in user. */
  @Get()
  list(@CurrentUser() user: IrisUser) {
    return this.reposService.listForUser(user.id);
  }

  /** The repositories of an installation that the signed-in user may connect. */
  @Get("installation/:installationId/repositories")
  getInstallationRepositories(@CurrentUser() user: IrisUser, @Param("installationId") installationId: string) {
    return this.githubService.listRepositoriesFor(installationId, user);
  }

  /** Connect a repository. */
  @Post()
  connect(
    @CurrentUser() user: IrisUser,
    @Body("githubRepoId") githubRepoId: string,
    @Body("installationId") installationId: string,
    @Body("autonomyLevel") autonomyLevel?: AutonomyLevel,
  ) {
    return this.reposService.connect(user, { githubRepoId, installationId, autonomyLevel });
  }

  /** Update what Iris may do in a connected repo (FR-2). */
  @Patch(":id/autonomy")
  setAutonomy(@Param("id") repoId: string, @CurrentUser() user: IrisUser, @Body("autonomyLevel") autonomyLevel: AutonomyLevel) {
    return this.reposService.setAutonomy(repoId, user.id, autonomyLevel);
  }

  /** Disconnect a repository from Iris. */
  @Delete(":id")
  disconnect(@Param("id") repoId: string, @CurrentUser() user: IrisUser) {
    return this.reposService.disconnect(repoId, user.id);
  }
}
