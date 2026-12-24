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
  | "untested"
  | "error"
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
  /** Past failures with a known cause. */
  labelledCount?: number;
  /** How many of them the latest score is based on. */
  evaluatedCount?: number;
  evaluationTrend: { runAt: string; accuracyScore: number }[];
}

export type Decision = "approve" | "reject" | "request-changes";

let token: { value: string; until: number } | null = null;
let asking: Promise<string> | null = null;

/** Proof of who is signed in, renewed a minute before it runs out. */
function getToken(): Promise<string> {
  if (token && Date.now() < token.until) return Promise.resolve(token.value);
  asking ??= fetch("/api/iris-token", { cache: "no-store" })
    .then(async (res) => {
      const body = (await res.json()) as { token?: string; expiresIn?: number; message?: string };
      if (!body.token) throw new Error(body.message ?? "Please sign in again.");
      token = { value: body.token, until: Date.now() + ((body.expiresIn ?? 120) - 60) * 1000 };
      return body.token;
    })
    .finally(() => { asking = null; });
  return asking;
}

/** Calls the Iris API as the signed-in person. Throws with the server's own message when there is one. */
export async function api<T>(path: string, { method = "GET", body }: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${await getToken()}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) token = null; // ask for a new one next time
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `The server answered with an error (${res.status}).`);
  }
  return (await res.json()) as T;
}

/**
 * Fixes queued before the sandbox learned to say "unavailable" were stored as a
 * pass when Docker was missing and nothing was run. Never show those as tested.
 */
export function wasReallyTested(run: SandboxRun | undefined): boolean {
  return run?.result === "pass" && !/simulated pass|validation bypassed/i.test(run.testLog ?? "");
}
