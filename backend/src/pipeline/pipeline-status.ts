export type PipelineStage =
  | "idle"
  | "diagnosing" // reading the log, finding the cause, or rethinking after a failed test
  | "testing" // the fix is running in the sandbox
  | "waiting" // tested, needs a human decision
  | "infra" // not a code problem, so no fix is attempted
  | "no_fix" // diagnosed, but no safe fix could be proposed
  | "inconclusive" // every attempt failed its test
  | "untested" // a fix was found, but the sandbox could not run
  | "error" // Iris itself failed, e.g. the AI provider was down
  | "decided";

export interface PipelineBuild {
  status: string;
  diagnosis: {
    status: string;
    fixType: string | null;
    /** Newest first. */
    approvals: { decision: string }[];
  } | null;
}

/** Turns the build + diagnosis rows into the one stage the UI shows. */
export function toPipelineStage(build: PipelineBuild): PipelineStage {
  const d = build.diagnosis;
  if (!d) return build.status === "diagnosing" ? "diagnosing" : "idle";
  if (d.status === "validating") return "testing";
  if (d.status === "diagnosing") return build.status === "diagnosing" ? "diagnosing" : "idle";
  if (d.fixType === "infra") return "infra";
  if (d.status === "inconclusive" || d.status === "no_fix" || d.status === "untested" || d.status === "error") return d.status;
  if (d.status === "awaiting_approval") {
    // Older rows also say awaiting_approval when nothing was proposed; only a
    // real Approval row means there is something to review.
    const decision = d.approvals[0]?.decision;
    return !decision ? "no_fix" : decision === "pending" ? "waiting" : "decided";
  }
  return "decided";
}
