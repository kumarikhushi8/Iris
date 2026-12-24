import { StructuralRetrievalService } from "./structural-retrieval.service";

const find = (log: string) => new StructuralRetrievalService().findReferencedFiles(log);

describe("StructuralRetrievalService", () => {
  it("finds files from absolute runner paths in a stack trace", () => {
    expect(
      find(`AssertionError [ERR_ASSERTION]: 2 !== 19
    at Object.<anonymous> (/home/runner/work/shop/shop/src/cart/total.js:14:8)
    at Module._compile (node:internal/modules/cjs/loader:1554:14)
    at run (/home/runner/work/shop/shop/node_modules/jest/index.js:1:1)
    at file:///home/runner/work/shop/shop/src/cart/index.mjs:3:1`),
    ).toEqual(["src/cart/total.js", "src/cart/index.mjs"]);
  });

  it("finds container-job and relative paths, and tsc's file(line,col)", () => {
    expect(find("/__w/shop/shop/lib/a.ts:3:1")).toEqual(["lib/a.ts"]);
    expect(find("src/b.ts(12,5): error TS2322")).toEqual(["src/b.ts"]);
    expect(find("FAIL ./src/c.test.tsx")).toEqual(["src/c.test.tsx"]);
  });

  it("does not read package.json as package.js, and skips lock files and system paths", () => {
    expect(find("npm error package.json is wrong, see package-lock.json and /usr/lib/x.js")).toEqual(["package.json"]);
  });
});
