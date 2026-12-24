import type { JobsOptions } from "bullmq";

export interface BuildFailureJobPayload {
  /** The build row this job is for. Two workflows can fail on one commit. */
  buildId: string;
  installationId: string;
  owner: string;
  repo: string;
  repoDbId: string;
  runId: number;
  commitSha: string;
  branch: string;
  pullRequestNumber: number | null;
  /** Set when a reviewer sent the last fix back: find a different one. */
  revision?: { note: string | null; diff: string };
}

/** Retries cover an AI provider or GitHub being briefly unavailable: after 1 minute, then 2. */
export const DIAGNOSIS_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 60_000 },
  removeOnComplete: true,
  removeOnFail: true,
};
