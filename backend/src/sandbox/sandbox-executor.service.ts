import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as zlib from "zlib";
import * as crypto from "crypto";
import * as tar from "tar-stream";
import { applyFix, PatchError } from "../common/unified-diff";
import { redactSecrets } from "../common/redact-secrets";
import { GithubService } from "../github/github.service";
import { getSandboxRuntimeConfig, SandboxRuntimeConfig } from "./sandbox-runtime.config";
import { MetricsService } from "../observability/metrics.service";

// Satisfies: FR-12, FR-14
// Applies the repo's code at a given commit inside an isolated, resource-
// limited Docker container and actually runs its test command -- no fix
// or diagnosis is ever trusted without having been executed here first.
//
// Isolation posture for this phase: hardened Docker, tests run with --network none
// (dependencies are installed first, networked but with scripts disabled),
// enforced CPU/memory/time limits, and kernel-level isolation via gVisor
// (--runtime=runsc) to prevent container escape exploits.

export interface SandboxResult {
  /** "unavailable": nothing was run, because the sandbox itself doesn't work. Never a pass. */
  result: "pass" | "fail" | "timeout" | "patch_failed" | "unavailable";
  testLog: string;
  durationMs: number;
}

// `docker run` exits with 125 when Docker itself failed (daemon down, gVisor not
// installed, image missing), as opposed to the command inside the container.
const DOCKER_FAILED = 125;

@Injectable()
export class SandboxExecutorService {
  private readonly logger = new Logger(SandboxExecutorService.name);

    constructor(
    private readonly config: ConfigService,
    private readonly github: GithubService,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * Fetches the repo at `commitSha`, extracts it to a disposable temp
   * directory, installs dependencies, then runs `npm test` in a container
   * with no network. With a `diff`, that fix is applied first.
   */
  async runTests(
    installationId: string,
    owner: string,
    repo: string,
    commitSha: string,
    diff?: string,
  ): Promise<SandboxResult> {
    const runtimeConfig = getSandboxRuntimeConfig(this.config);
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "iris-sandbox-"));
    const start = Date.now();

    try {
      this.logger.log(`Fetching snapshot of ${owner}/${repo}@${commitSha}`);
      const tarball = await this.withTimeout(
        this.github.downloadRepoTarball(installationId, owner, repo, commitSha),
        30000,
        "Repo tarball download",
      );
      await this.extractTarball(tarball, workDir);

      // Satisfies: FR-12 -- a fix is only ever validated by actually
      // applying it and running the result, never trusted as text alone.
      if (diff) {
        try {
          const files = await this.applyDiff(workDir, diff);
          this.logger.log(`Patch applied cleanly to ${files.join(", ")}`);
        } catch (err) {
          if (!(err instanceof PatchError)) throw err;
          this.logger.warn(`Patch did not apply: ${err.message}`);
          this.metrics.sandboxRuns.inc({ result: "patch_failed" });
          return {
            result: "patch_failed",
            testLog: `The patch could not be applied: ${redactSecrets(err.message)}`,
            durationMs: Date.now() - start,
          };
        }
      }

      // Two containers, because the two steps need opposite things. Installing
      // needs the registry but must not run repo code; testing runs repo code
      // but must not have a network. --ignore-scripts keeps install hooks out
      // of the networked step, and `npm rebuild` runs them in the sealed one.
      const install = await this.runContainer(
        workDir,
        runtimeConfig,
        "bridge",
        "if [ -f package-lock.json ]; then npm ci --ignore-scripts --no-audit --no-fund; else npm install --ignore-scripts --no-audit --no-fund; fi",
        runtimeConfig.maxRuntimeMs,
      );
      const remainingMs = Math.max(1000, runtimeConfig.maxRuntimeMs - (Date.now() - start));
      const run =
        install.timedOut || install.exitCode !== 0
          ? install
          : await this.runContainer(workDir, runtimeConfig, "none", "npm rebuild && npm test", remainingMs);

      const { exitCode, timedOut } = run;
      const output = run === install ? install.output : `${install.output}\n${run.output}`;
      const durationMs = Date.now() - start;

      const result: SandboxResult["result"] =
        exitCode === DOCKER_FAILED ? "unavailable" : timedOut ? "timeout" : exitCode === 0 ? "pass" : "fail";
      this.logger.log(`Sandbox result: ${result} (${durationMs}ms)`);
      this.metrics.sandboxRuns.inc({ result });

      return { result, testLog: redactSecrets(output).slice(-8000), durationMs };
    } finally {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch (err) {
        // Files made by a root container can be undeletable here. That must not lose the result.
        this.logger.error(`Could not delete sandbox folder ${workDir}: ${(err as Error).message}`);
      }
    }
  }

  private runContainer(
    workDir: string,
    limits: SandboxRuntimeConfig,
    network: "bridge" | "none",
    command: string,
    timeoutMs: number,
  ) {
    const containerName = `iris-sandbox-${crypto.randomUUID()}`;
    const args = [
      "run",
      "--rm",
      "--name", containerName,
      "--network", network,
      "--memory", `${limits.memoryLimitMb}m`,
      "--cpus", limits.cpuLimit,
      ...(process.platform === "linux" ? ["--runtime", "runsc"] : []),
      "-v", `${workDir}:/workspace`,
      "-w", "/workspace",
      limits.image,
      "sh", "-c", command,
    ];
    this.logger.log(
      `Running sandbox container ${containerName} (network: ${network}, ${limits.memoryLimitMb}MB, ${limits.cpuLimit} CPU, ${timeoutMs}ms max)`,
    );
    return this.runDockerProcess(args, timeoutMs, containerName);
  }

  private async applyDiff(workDir: string, diff: string): Promise<string[]> {
    const changes = await applyFix(diff, async (file) => {
      const target = path.join(workDir, file);
      return fs.existsSync(target) && fs.statSync(target).isFile() ? fs.readFileSync(target, "utf8") : null;
    });
    for (const { path: file, content } of changes) {
      const target = path.join(workDir, file);
      if (content === null) {
        fs.rmSync(target);
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
    }
    return changes.map((c) => c.path);
  }

  private extractTarball(buffer: Buffer, destDir: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const extract = tar.extract();

      extract.on("entry", (header, stream, next) => {
        // GitHub tarballs wrap everything in a single top-level folder
        // (e.g. "owner-repo-sha/"); strip it so paths are repo-relative.
        const relativePath = header.name.split("/").slice(1).join("/");
        if (!relativePath || header.type !== "file") {
          stream.resume();
          return next();
        }
        const filePath = path.join(destDir, relativePath);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const ws = fs.createWriteStream(filePath);
        stream.pipe(ws);
        ws.on("finish", next);
        ws.on("error", reject);
      });

      extract.on("finish", resolve);
      extract.on("error", reject);

      const gunzip = zlib.createGunzip();
      gunzip.on("error", reject);
      gunzip.pipe(extract);
      gunzip.end(buffer);
    });
  }

  private runDockerProcess(
    args: string[],
    timeoutMs: number,
    containerName: string,
  ): Promise<{ exitCode: number | null; output: string; timedOut: boolean }> {
    return new Promise((resolve) => {
      let output = "";
      let timedOut = false;

      const child = spawn("docker", args);

      const timer = setTimeout(() => {
        timedOut = true;
        // if docker isn't installed, this will fail silently which is fine
        spawn("docker", ["kill", containerName]).on("error", () => {});
      }, timeoutMs);

      child.stdout.on("data", (d) => (output += d.toString()));
      child.stderr.on("data", (d) => (output += d.toString()));

      child.on("error", (err: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        const reason = err.code === "ENOENT" ? "Docker is not installed on this machine" : err.message;
        resolve({ exitCode: DOCKER_FAILED, output: `The sandbox is not available, so nothing was run. ${reason}.`, timedOut: false });
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ exitCode: code, output, timedOut });
      });
    });
  }

  
  private async withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer!);
    }
  }
}