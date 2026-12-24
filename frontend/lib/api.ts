export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export type AutonomyLevel = "comment_only" | "draft_pr_eligible";

export interface Repo {
  id: string;
  name: string;
  githubRepoId: string;
  installationId: string;
  autonomyLevel: AutonomyLevel;
}

export interface SandboxRun {
  result: string;
  testLog: string | null;
}

export interface Approval {
  id: string;
  decision: string;
  diagnosis: {
    rootCause: string | null;
    fixType: string | null;
    confidence: number | null;
    proposedDiff: string | null;
    sandboxRuns: SandboxRun[];
    build: { branch: string; commitSha: string; repo: Pick<Repo, "name" | "autonomyLevel"> };
  };
}

export type PipelineStage =
  | "idle"
  | "diagnosing"
  | "testing"
  | "waiting"
  | "infra"
  | "no_fix"
  | "inconclusive"
  | "decided";

export interface Pipeline {
  stage: PipelineStage;
  buildId?: string;
  repo?: string;
  branch?: string;
  commitSha?: string;
  attempt?: number;
  maxAttempts?: number;
  rootCause?: string | null;
}

export interface DashboardStats {
  builds: { success: number; failed: number; total: number };
  diagnoses: { total: number; validated: number };
  evaluatedCount?: number;
  evaluationTrend: { runAt: string; accuracyScore: number }[];
}

export type Decision = "approve" | "reject" | "request-changes";

/** Calls the Iris API as `userId`. Throws with the server's own message when there is one. */
export async function api<T>(
  path: string,
  { userId, method = "GET", body }: { userId?: string | null; method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (userId) headers["x-user-id"] = userId;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `The server answered with an error (${res.status}).`);
  }
  return (await res.json()) as T;
}

/**
 * The backend reports a "pass" when Docker is missing and nothing was run
 * (see runDockerProcess in sandbox-executor.service.ts). Never show that as
 * a tested fix.
 */
export function wasReallyTested(run: SandboxRun | undefined): boolean {
  return run?.result === "pass" && !/simulated pass|validation bypassed/i.test(run.testLog ?? "");
}
