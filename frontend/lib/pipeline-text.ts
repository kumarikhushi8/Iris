import type { Pipeline } from "./api";

export type Tone = "idle" | "work" | "good" | "calm" | "stuck";

const firstSentence = (text: string) => {
  const s = text.trim().split(/(?<=[.!?])\s/)[0];
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
};

/** One plain sentence for what Iris is doing, the tone of it, and the lit step on the path. */
export function describe(p: Pipeline): { text: string; tone: Tone; step: number } {
  const attempt = p.attempt ?? 1;
  switch (p.stage) {
    case "diagnosing":
      return attempt > 1
        ? { text: "Test failed. Rethinking with the new error.", tone: "work", step: 2 }
        : { text: "CI failed. Reading the log, with secrets hidden.", tone: "work", step: 2 };
    case "testing":
      return {
        text: `Running npm test on the fix in the sandbox, try ${attempt} of ${p.maxAttempts ?? 4}.`,
        tone: "work",
        step: 3,
      };
    case "waiting":
      return { text: "Fix ready. It goes nowhere until you approve it.", tone: "good", step: 4 };
    case "infra":
      return {
        text: `${p.rootCause ? `${firstSentence(p.rootCause).replace(/[.!?]$/, "")}. ` : ""}Not your code, so Iris leaves it alone. Re-run the job.`,
        tone: "calm",
        step: 2,
      };
    case "no_fix":
      return { text: "Cause found, but no safe fix to suggest. This one needs you.", tone: "stuck", step: 2 };
    case "inconclusive":
      return {
        text: `${p.maxAttempts ?? 4} tries, none passed. Marked inconclusive, so no fix is suggested.`,
        tone: "stuck",
        step: 3,
      };
    case "untested":
      return { text: "Fix found, but the sandbox isn’t running, so it couldn’t be tested. Iris won’t suggest it.", tone: "stuck", step: 3 };
    case "error":
      return { text: p.rootCause ? firstSentence(p.rootCause) : "Iris hit a problem and couldn’t finish this one.", tone: "stuck", step: 2 };
    default:
      return { text: "Watching for the next failed build.", tone: "idle", step: 0 };
  }
}
