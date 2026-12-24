import { toPipelineStage } from "./pipeline-status";

const d = (status: string, extra: Partial<{ fixType: string; decision: string }> = {}) => ({
  status,
  fixType: extra.fixType ?? "test",
  approval: extra.decision ? { decision: extra.decision } : null,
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
  ])("build %s with %j is %s", (status, diagnosis, expected) => {
    expect(toPipelineStage({ status, diagnosis })).toBe(expected);
  });
});
