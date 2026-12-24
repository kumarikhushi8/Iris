import { toPipelineStage } from "./pipeline-status";

const d = (status: string, extra: Partial<{ fixType: string; decision: string }> = {}) => ({
  status,
  fixType: extra.fixType ?? "test",
  approvals: extra.decision ? [{ decision: extra.decision }] : [],
});

describe("toPipelineStage", () => {
  it.each([
    ["queued", null, "idle"],
    ["diagnosing", null, "diagnosing"],
    ["diagnosing", d("diagnosing"), "diagnosing"],
    ["diagnosing", d("validating"), "testing"],
    ["failed", d("awaiting_approval", { decision: "pending" }), "waiting"],
    ["failed", d("awaiting_approval"), "no_fix"],
    ["failed", d("inconclusive", { fixType: "infra" }), "infra"],
    ["failed", d("inconclusive"), "inconclusive"],
    ["failed", d("awaiting_approval", { decision: "rejected" }), "decided"],
    ["failed", d("diagnosing"), "idle"],
    ["failed", d("no_fix"), "no_fix"],
    ["failed", d("untested"), "untested"],
    ["failed", d("error"), "error"],
    ["failed", d("approved", { decision: "approved" }), "decided"],
    // sent back by a reviewer: running again, and honest about how that ends
    ["diagnosing", d("diagnosing", { decision: "changes_requested" }), "diagnosing"],
    ["diagnosing", d("validating", { decision: "changes_requested" }), "testing"],
    ["failed", d("inconclusive", { decision: "changes_requested" }), "inconclusive"],
  ])("build %s with %j is %s", (status, diagnosis, expected) => {
    expect(toPipelineStage({ status, diagnosis })).toBe(expected);
  });
});
