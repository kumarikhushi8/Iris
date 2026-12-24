import * as path from "path";
import * as Diff from "diff";

// Satisfies: FR-12
// The one place a proposed diff is turned into file contents. The sandbox and
// the approval step both use it, so what is tested is exactly what is committed.

/** The diff itself is the problem. The AI can be told why and try again. */
export class PatchError extends Error {}

export interface FileChange {
  path: string;
  /** null means the file is deleted. */
  content: string | null;
}

const NOTHING = "/dev/null";

export async function applyFix(
  diffText: string,
  read: (path: string) => Promise<string | null>,
): Promise<FileChange[]> {
  const changes = new Map<string, string | null>();

  for (const patch of parse(diffText)) {
    const from = cleanName(patch.oldFileName);
    const to = cleanName(patch.newFileName);
    if (!from || !to) throw new PatchError('Every file in the diff needs a "---" and a "+++" header');
    const target = safePath(to === NOTHING ? from : to);
    if (from !== NOTHING && to !== NOTHING && from !== to) {
      throw new PatchError(`Renaming files is not supported (${from} to ${to})`);
    }
    // Hidden secrets reach the AI as [REDACTED...]; writing that back would break the code.
    if (patch.hunks.some((h) => h.lines.some((l) => l.startsWith("+") && l.includes("[REDACTED")))) {
      throw new PatchError(`The diff for ${target} contains a redacted placeholder`);
    }

    const current = changes.has(target) ? changes.get(target)! : await read(target);
    if (from === NOTHING && current !== null) throw new PatchError(`${target} already exists`);
    if (from !== NOTHING && current === null) throw new PatchError(`File ${target} not found in the repository`);

    const before = current ?? "";
    const after = Diff.applyPatch(before, patch);
    if (after === false) throw new PatchError(`The diff does not match the current content of ${target}`);
    if (to !== NOTHING && after === before) throw new PatchError(`The diff does not change ${target}`);
    changes.set(target, to === NOTHING ? null : after);
  }

  return [...changes].map(([p, content]) => ({ path: p, content }));
}

/** Paths come from AI output that untrusted repo text can influence. */
export function safePath(name: string): string {
  const normal = path.posix.normalize(name);
  const parts = normal.toLowerCase().split("/");
  if (/[\\\0]/.test(name) || path.posix.isAbsolute(normal) || parts[0] === ".." || normal === "." || parts.includes(".git")) {
    throw new PatchError(`${name} is outside the repository`);
  }
  return normal;
}

function parse(diffText: string): Diff.ParsedDiff[] {
  let patches: Diff.ParsedDiff[];
  try {
    patches = Diff.parsePatch(diffText.replace(/^```.*\r?\n?/gm, ""));
  } catch (err) {
    throw new PatchError(`Not a valid unified diff: ${(err as Error).message}`);
  }
  patches = patches.filter((p) => p.hunks.length > 0);
  if (patches.length === 0) throw new PatchError("Not a valid unified diff: it contains no changes");
  return patches;
}

function cleanName(name: string | undefined): string | undefined {
  const trimmed = name?.trim();
  return trimmed === NOTHING ? trimmed : trimmed?.replace(/^[ab]\//, "");
}
