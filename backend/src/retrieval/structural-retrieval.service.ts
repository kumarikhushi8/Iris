import { Injectable, Logger } from "@nestjs/common";

// Satisfies: FR-9 (partial -- exact file retrieval from log-referenced
// paths; full AST/dependency-graph traversal is a larger future increment,
// tracked separately in implementation-plan.md)
//
// Scans a normalized log excerpt for file paths the failure actually
// references (e.g. "at test.js:5:8"), so the diagnosis agent gets the
// real code instead of guessing from the log text alone.

// Relative ("src/cart.ts:4"), absolute ("/home/runner/work/app/app/src/cart.ts")
// and file:// paths. The lookahead keeps "package.json" from matching as "package.js".
const FILE_PATH_PATTERN =
  /(?:^|[\s"'`(=])((?:file:\/\/)?\/?(?:[\w.@\-[\]]+\/)*[\w.\-[\]]+\.(?:[cm]?[jt]s|[jt]sx|vue|svelte|json|py|go|java|kt|rb|rs|php|cs))(?!\w)/gm;

const NOISE_PATTERNS = [
  /^node:/,
  /node_modules/,
  /^internal\//,
  /^node\.js$/i, // the platform name, not a file
  /(^|\/)(package-lock|npm-shrinkwrap)\.json$/, // far too large to be useful context
  /^module\._/i, // Node's internal module loader (e.g. Module._extensions..js)
];

// GitHub Actions runners check out the repo under a path like
// /home/runner/work/<repo>/<repo>/... -- strip that prefix so what's left
// is a path relative to the repo root, which is what the Contents API needs.
const RUNNER_PATH_PREFIX = /^(?:\/home\/runner\/work|\/Users\/runner\/work|\/__w)\/[^/]+\/[^/]+\//;

@Injectable()
export class StructuralRetrievalService {
  private readonly logger = new Logger(StructuralRetrievalService.name);

  findReferencedFiles(logExcerpt: string, maxFiles = 5): string[] {
    const counts = new Map<string, number>();

    for (const match of logExcerpt.matchAll(FILE_PATH_PATTERN)) {
      let path = match[1];
      path = path.replace(/^file:\/\//, "").replace(RUNNER_PATH_PREFIX, "").replace(/^\.\//, "");
      if (path.startsWith("/")) continue; // outside the checkout, e.g. /usr/lib/...

      if (NOISE_PATTERNS.some((p) => p.test(path))) continue;
      if (!path.includes(".") || path.startsWith(".")) continue;

      counts.set(path, (counts.get(path) ?? 0) + 1);
    }

    const ranked = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxFiles)
      .map(([path]) => path);

    this.logger.log(`Found ${ranked.length} referenced file(s) in log: ${ranked.join(", ") || "(none)"}`);
    return ranked;
  }
}