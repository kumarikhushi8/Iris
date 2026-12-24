import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import * as fs from "fs";
import type { FileChange } from "../common/unified-diff";

// Wraps all interaction with the GitHub API behind one service.
// Satisfies: FR-1, FR-3 (see folder-structure.md cross-reference table)
@Injectable()
export class GithubService {
  private readonly logger = new Logger(GithubService.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * Returns an installation-scoped Octokit client. Each repository install
   * gets its own short-lived installation token rather than a single
   * long-lived personal access token.
   */
  private async getInstallationClient(installationId: string): Promise<Octokit> {
    const appId = this.config.get<string>("GITHUB_APP_ID");
    const privateKeyPath = this.config.get<string>("GITHUB_APP_PRIVATE_KEY_PATH");
    const privateKeyEnv = this.config.get<string>("GITHUB_APP_PRIVATE_KEY");

    if (!appId || (!privateKeyPath && !privateKeyEnv)) {
      throw new Error("GITHUB_APP_ID and either GITHUB_APP_PRIVATE_KEY or GITHUB_APP_PRIVATE_KEY_PATH must be configured");
    }

    let privateKey = privateKeyEnv;
    if (!privateKey && privateKeyPath) {
      privateKey = fs.readFileSync(privateKeyPath, "utf8");
    }

    // When passing multi-line strings in some CI/CD envs, literal \n might be escaped
    if (privateKey) {
      privateKey = privateKey.replace(/\\n/g, '\n');
    }

    const auth = createAppAuth({ appId, privateKey: privateKey as string });
    const installationAuth = await auth({
      type: "installation",
      installationId: Number(installationId),
    });

    return new Octokit({ auth: installationAuth.token });
  }

  /**
   * Fetches the raw log archive URL for a failed workflow run. GitHub
   * returns a redirect URL to a zip archive; extraction is left to the
   * caller (Phase 2 retrieval work -- see retrieval/log-normalization.service.ts)
   */
  async getWorkflowRunLogsUrl(
    installationId: string,
    owner: string,
    repo: string,
    runId: number,
  ): Promise<string> {
    const octokit = await this.getInstallationClient(installationId);
    const response = await octokit.rest.actions.downloadWorkflowRunLogs({
      owner,
      repo,
      run_id: runId,
    });
    return (response as any).url;
  }

  async getFileContent(
    installationId: string,
    owner: string,
    repo: string,
    path: string,
    ref: string,
  ): Promise<string | null> {
    const octokit = await this.getInstallationClient(installationId);
    try {
      const { data } = await octokit.rest.repos.getContent({ owner, repo, path, ref });
      if ("content" in data && typeof data.content === "string") {
        return Buffer.from(data.content, "base64").toString("utf8");
      }
      return null;
    } catch (err) {
      this.logger.warn(`Could not fetch ${path}@${ref}: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * The installation's repositories that this person owns or can push to.
   * Installation ids are easy to guess, so knowing one proves nothing: without
   * this check anyone could list, and connect, someone else's private repos.
   */
  async listRepositoriesFor(
    installationId: string,
    person: { githubId: string; login: string },
  ): Promise<Array<{ id: number; full_name: string }>> {
    const octokit = await this.getInstallationClient(installationId);
    const all = await octokit.paginate(octokit.rest.apps.listReposAccessibleToInstallation, { per_page: 100 });

    const canWrite = async (repo: (typeof all)[number]): Promise<boolean> => {
      if (String(repo.owner.id) === person.githubId) return true;
      try {
        const { data } = await octokit.rest.repos.getCollaboratorPermissionLevel({
          owner: repo.owner.login, repo: repo.name, username: person.login,
        });
        return data.permission === "admin" || data.permission === "write";
      } catch {
        return false; // not a collaborator, or GitHub won't say
      }
    };

    const allowed: Array<{ id: number; full_name: string }> = [];
    for (let i = 0; i < all.length; i += 20) {
      const batch = all.slice(i, i + 20);
      const answers = await Promise.all(batch.map(canWrite));
      batch.forEach((r, j) => answers[j] && allowed.push({ id: r.id, full_name: r.full_name }));
    }
    return allowed;
  }

  /**
   * Downloads a tarball snapshot of the repo at a specific commit --
   * used by the sandbox executor to get an exact, isolated copy of the
   * code to validate a fix against (Phase 3, FR-12).
   */
  async downloadRepoTarball(
    installationId: string,
    owner: string,
    repo: string,
    ref: string,
  ): Promise<Buffer> {
    const octokit = await this.getInstallationClient(installationId);
    const response = await octokit.rest.repos.downloadTarballArchive({ owner, repo, ref });
    return Buffer.from(response.data as ArrayBuffer);
  }

  /**
   * Finds the open PR (if any) for a given branch. More reliable than
   * workflow_run.pull_requests, which is frequently empty or delayed.
   */
  async findOpenPullRequestForBranch(
    installationId: string,
    owner: string,
    repo: string,
    branch: string,
  ): Promise<number | null> {
    const octokit = await this.getInstallationClient(installationId);
    const { data } = await octokit.rest.pulls.list({
      owner,
      repo,
      head: `${owner}:${branch}`,
      state: "open",
    });
    return data[0]?.number ?? null;
  }

  /** Posts a diagnosis as a PR comment. Used in "comment_only" autonomy mode. */
  async postComment(
    installationId: string,
    owner: string,
    repo: string,
    issueNumber: number,
    body: string,
  ): Promise<void> {
    const octokit = await this.getInstallationClient(installationId);
    await octokit.rest.issues.createComment({ owner, repo, issue_number: issueNumber, body });
  }

  /**
   * Puts a fix on a branch as one commit on top of `baseSha`. This is the only
   * way a fix's content ever reaches a real branch -- and per FR-17, this
   * method (and openDraftPullRequest below) must only ever be called from
   * approval/, for a decision a person made.
   *
   * Safe to repeat: the branch belongs to Iris alone, so one left behind by an
   * earlier try that failed half way is simply pointed at the new commit.
   */
  async commitFix(
    installationId: string,
    owner: string,
    repo: string,
    baseSha: string,
    branch: string,
    message: string,
    changes: FileChange[],
  ): Promise<void> {
    const octokit = await this.getInstallationClient(installationId);
    const { git } = octokit.rest;
    const { data: base } = await git.getCommit({ owner, repo, commit_sha: baseSha });
    const { data: files } = await git.getTree({ owner, repo, tree_sha: base.tree.sha, recursive: "true" });
    const modes = new Map(files.tree.map((f) => [f.path, f.mode]));

    const { data: tree } = await git.createTree({
      owner,
      repo,
      base_tree: base.tree.sha,
      tree: changes.map(({ path, content }) => ({
        path,
        mode: (modes.get(path) ?? "100644") as "100644" | "100755",
        type: "blob" as const,
        ...(content === null ? { sha: null } : { content }),
      })),
    });
    const { data: commit } = await git.createCommit({ owner, repo, message, tree: tree.sha, parents: [baseSha] });

    try {
      await git.createRef({ owner, repo, ref: `refs/heads/${branch}`, sha: commit.sha });
    } catch (err) {
      if ((err as { status?: number }).status !== 422) throw err;
      await git.updateRef({ owner, repo, ref: `heads/${branch}`, sha: commit.sha, force: true });
    }
  }

  /**
   * Opens a draft pull request containing a validated, human-approved fix.
   * IMPORTANT: per FR-17, this must only ever be called from approval/
   * (Phase 4), for a decision a person made.
   * Returns the PR that is already open for the branch, if there is one.
   */
  async openDraftPullRequest(
    installationId: string,
    owner: string,
    repo: string,
    params: { title: string; body: string; head: string; base: string },
  ): Promise<string> {
    const octokit = await this.getInstallationClient(installationId);
    const { data: open } = await octokit.rest.pulls.list({ owner, repo, head: `${owner}:${params.head}`, state: "open" });
    if (open[0]) return open[0].html_url;
    const { data } = await octokit.rest.pulls.create({
      owner,
      repo,
      title: params.title,
      body: params.body,
      head: params.head,
      base: params.base,
      draft: true,
    });
    return data.html_url;
  }
}
