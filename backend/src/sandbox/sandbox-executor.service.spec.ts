import * as tar from "tar-stream";
import * as zlib from "zlib";
import { SandboxExecutorService } from "./sandbox-executor.service";

// The real module pulls in @octokit, which ships ESM that ts-jest does not transform.
jest.mock("../github/github.service", () => ({ GithubService: class {} }));

function tarball(): Promise<Buffer> {
  return new Promise((resolve) => {
    const pack = tar.pack();
    pack.entry({ name: "repo-sha/package.json" }, "{}");
    pack.finalize();
    const chunks: Buffer[] = [];
    pack.on("data", (c: Buffer) => chunks.push(c));
    pack.on("end", () => resolve(zlib.gzipSync(Buffer.concat(chunks))));
  });
}

async function run(results: Array<{ exitCode: number; timedOut?: boolean }>) {
  const github = { downloadRepoTarball: jest.fn().mockResolvedValue(await tarball()) };
  const metrics = { sandboxRuns: { inc: jest.fn() } };
  const service = new SandboxExecutorService({ get: () => undefined } as any, github as any, metrics as any);
  const docker = jest.spyOn(service as any, "runDockerProcess");
  results.forEach((r) => docker.mockResolvedValueOnce({ output: "log", timedOut: false, ...r }));
  const result = await service.runTests("1", "me", "app", "sha");
  const calls = docker.mock.calls.map(([args]) => {
    const a = args as string[];
    return { network: a[a.indexOf("--network") + 1], command: a[a.length - 1] };
  });
  return { result, calls };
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
});
