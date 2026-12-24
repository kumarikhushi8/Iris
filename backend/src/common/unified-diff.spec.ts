import { applyFix, PatchError } from "./unified-diff";

const change = (path: string, from: string, to: string) => `--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
const repo = (files: Record<string, string>) => async (path: string) => files[path] ?? null;

describe("applyFix", () => {
  it("applies a fix that spans several files", async () => {
    const diff = change("src/a.js", "1", "2") + change("src/b.js", "x", "y");
    await expect(applyFix(diff, repo({ "src/a.js": "1\n", "src/b.js": "x\n" }))).resolves.toEqual([
      { path: "src/a.js", content: "2\n" },
      { path: "src/b.js", content: "y\n" },
    ]);
  });

  it("can create and delete files", async () => {
    const diff = "--- /dev/null\n+++ b/new.js\n@@ -0,0 +1 @@\n+hi\n--- a/old.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\n";
    await expect(applyFix(diff, repo({ "old.js": "bye\n" }))).resolves.toEqual([
      { path: "new.js", content: "hi\n" },
      { path: "old.js", content: null },
    ]);
  });

  it("ignores git headers and markdown fences around the diff", async () => {
    const diff = "```diff\ndiff --git a/a.js b/a.js\nindex 1..2 100644\n" + change("a.js", "1", "2") + "```\n";
    await expect(applyFix(diff, repo({ "a.js": "1\n" }))).resolves.toEqual([{ path: "a.js", content: "2\n" }]);
  });

  it("tolerates the wrong line counts models often write", async () => {
    const diff = "--- a/a.js\n+++ b/a.js\n@@ -1,9 +1,9 @@\n-1\n+2\n";
    await expect(applyFix(diff, repo({ "a.js": "1\n" }))).resolves.toEqual([{ path: "a.js", content: "2\n" }]);
  });

  it.each(["../host.txt", "src/../../host.txt", "/etc/passwd", ".git/hooks/pre-commit", "a/.GIT/config", "..\\host.txt"])(
    "refuses to touch %s, and never reads it", async (path) => {
      const read = jest.fn().mockResolvedValue("1\n");
      await expect(applyFix(change(path, "1", "2"), read)).rejects.toThrow(PatchError);
      expect(read).not.toHaveBeenCalled();
    });

  it.each([
    ["no file headers", "@@ -1 +1 @@\n-1\n+2\n"],
    ["context that doesn't match", change("a.js", "nope", "2")],
    ["a missing file", change("gone.js", "1", "2")],
    ["no change", change("a.js", "1", "1")],
    ["not a diff", "just change the 1 to a 2"],
    ["a hidden secret written into code", change("a.js", "1", "key = [REDACTED]")],
  ])("reports %s as a patch problem the AI can retry", async (_name, diff) => {
    await expect(applyFix(diff, repo({ "a.js": "1\n" }))).rejects.toThrow(PatchError);
  });
});
