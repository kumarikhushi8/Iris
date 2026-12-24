export type PipelineStage =
  | "idle"
  | "diagnosing" // reading the log, finding the cause, or rethinking after a failed test
  | "testing" // the fix is running in the sandbox
  | "waiting" // tested, needs a human decision
  | "infra" // not a code problem, so no fix is attempted
  | "no_fix" // diagnosed, but no safe fix could be proposed
  | "inconclusive" // every attempt failed its test
  | "decided";

export interface PipelineBuild {
  status: string;
  diagnosis: {
    status: string;
    fixType: string | null;
    approval: { decision: string } | null;
  } | null;
}

/** Turns the build + diagnosis rows into the one stage the UI shows. */
export function toPipelineStage(build: PipelineBuild): PipelineStage {
  const d = build.diagnosis;
  if (!d) return build.status === "diagnosing" ? "diagnosing" : "idle";
  if (d.approval && d.approval.decision !== "pending") return "decided";
  if (d.status === "validating") return "testing";
  if (d.fixType === "infra" && d.status !== "diagnosing") return "infra";
  if (d.status === "inconclusive") return "inconclusive";
  // The worker also uses awaiting_approval when nothing was proposed; only a
  // real Approval row means there is something to review.
  if (d.status === "awaiting_approval") return d.approval ? "waiting" : "no_fix";
  if (d.status === "diagnosing") return build.status === "diagnosing" ? "diagnosing" : "idle";
  return "decided";
}
