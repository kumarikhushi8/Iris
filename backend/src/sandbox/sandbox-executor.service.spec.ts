import { EventEmitter } from "events";
import * as childProcess from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as tar from "tar-stream";
import * as zlib from "zlib";
import { SandboxExecutorService } from "./sandbox-executor.service";

// The real module pulls in @octokit, which ships ESM that ts-jest does not transform.
jest.mock("child_process", () => ({ ...jest.requireActual("child_process"), spawn: jest.fn() }));
jest.mock("../github/github.service", () => ({ GithubService: class {} }));

function tarball(): Promise<Buffer> {
  return new Promise((resolve) => {
    const pack = tar.pack();
    pack.entry({ name: "repo-sha/package.json" }, "{}");
    pack.entry({ name: "repo-sha/src/a.js" }, "1\n");
    pack.entry({ name: "repo-sha/src/b.js" }, "1\n");
    pack.finalize();
    const chunks: Buffer[] = [];
    pack.on("data", (c: Buffer) => chunks.push(c));
    pack.on("end", () => resolve(zlib.gzipSync(Buffer.concat(chunks))));
  });
}

async function run(results: Array<{ exitCode: number; timedOut?: boolean; output?: string }>, diff?: string) {
  const github = { downloadRepoTarball: jest.fn().mockResolvedValue(await tarball()) };
  const metrics = { sandboxRuns: { inc: jest.fn() } };
  const service = new SandboxExecutorService({ get: () => undefined } as any, github as any, metrics as any);
  const docker = jest.spyOn(service as any, "runDockerProcess");
  results.forEach((r) => docker.mockResolvedValueOnce({ output: "log", timedOut: false, ...r }));
  const seen: Record<string, string> = {};
  const original = (service as any).runContainer.bind(service);
  jest.spyOn(service as any, "runContainer").mockImplementation((...args: any[]) => {
    for (const f of ["src/a.js", "src/b.js"]) seen[f] = fs.readFileSync(path.join(args[0], f), "utf8");
    return original(...args);
  });
  const result = await service.runTests("1", "me", "app", "sha", diff);
  const calls = docker.mock.calls.map(([args]) => {
    const a = args as string[];
    return { network: a[a.indexOf("--network") + 1], command: a[a.length - 1] };
  });
  return { result, calls, seen };
}

describe("SandboxExecutorService", () => {
  it("installs with a network but no scripts, then tests with no network", async () => {
    const { result, calls } = await run([{ exitCode: 0 }, { exitCode: 0 }]);
    expect(result.result).toBe("pass");
    expect(calls[0].network).toBe("bridge");
    expect(calls[0].command).toContain("--ignore-scripts");
    expect(calls[0].command).not.toContain("npm test");
    expect(calls[1]).toEqual({ network: "none", command: "npm rebuild && npm test" });
  });

  it("fails without running tests when the install fails", async () => {
    const { result, calls } = await run([{ exitCode: 1 }]);
    expect(result.result).toBe("fail");
    expect(calls).toHaveLength(1);
  });

  it("reports a failing test run as a failure", async () => {
    const { result } = await run([{ exitCode: 0 }, { exitCode: 1 }]);
    expect(result.result).toBe("fail");
  });

  const change = (file: string) => `--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-1\n+2\n`;

  it("tests a fix that spans several files", async () => {
    const { result, seen } = await run([{ exitCode: 0 }, { exitCode: 0 }], change("src/a.js") + change("src/b.js"));
    expect(result.result).toBe("pass");
    expect(seen).toEqual({ "src/a.js": "2\n", "src/b.js": "2\n" });
  });

  it("reports a bad or escaping diff without running anything", async () => {
    for (const diff of ["not a diff", change("../host.txt")]) {
      const { result, calls } = await run([], diff);
      expect(result.result).toBe("patch_failed");
      expect(calls).toHaveLength(0);
    }
  });

  it("hides secrets printed by the tests", async () => {
    const { result } = await run([{ exitCode: 0 }, { exitCode: 1, output: "env: ghp_" + "b".repeat(36) }]);
    expect(result.testLog).toContain("[REDACTED_GITHUB_TOKEN]");
    expect(result.testLog).not.toContain("ghp_");
  });

  describe("when nothing could be run", () => {
    const spawn = childProcess.spawn as unknown as jest.Mock;
    async function withDocker(emit: (child: any) => void) {
      spawn.mockImplementation(() => {
        const child: any = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        setImmediate(() => emit(child));
        return child;
      });
      const github = { downloadRepoTarball: jest.fn().mockResolvedValue(await tarball()) };
      const metrics = { sandboxRuns: { inc: jest.fn() } };
      return new SandboxExecutorService({ get: () => undefined } as any, github as any, metrics as any).runTests("1", "me", "app", "sha");
    }

    it("never calls a missing Docker a pass", async () => {
      const result = await withDocker((c) => c.emit("error", Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" })));
      expect(result.result).toBe("unavailable");
      expect(result.testLog).not.toMatch(/pass/i);
    });

    it("tells a broken Docker or gVisor setup (exit 125) apart from a failing test", async () => {
      const result = await withDocker((c) => { c.stderr.emit("data", "docker: unknown runtime runsc"); c.emit("close", 125); });
      expect(result.result).toBe("unavailable");
      expect(result.testLog).toContain("runsc");
    });
  });
});
