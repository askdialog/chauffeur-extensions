import { describe, expect, test } from "bun:test";
import {
  allMerged,
  fileKey,
  isLockfile,
  newlyMerged,
  overlaps,
  readConflicts,
  rebaseMessage,
  rebaseTargets,
  sharedBy,
  sharedText,
  sortFiles,
} from "./conflicts";
import { pr } from "./fixtures";

describe("files", () => {
  test("a file is named by its repo; lockfiles are known whatever their folder", () => {
    expect(fileKey("shop", "src/cart.ts")).toBe("shop/src/cart.ts");
    expect(isLockfile("shop/bun.lock")).toBe(true);
    expect(isLockfile("api/crates/x/Cargo.lock")).toBe(true);
    expect(isLockfile("shop/src/lock.ts")).toBe(false);
    expect(sortFiles(["shop/yarn.lock", "shop/b.ts", "shop/a.ts"])).toEqual(["shop/a.ts", "shop/b.ts", "shop/yarn.lock"]);
  });
});

describe("overlaps", () => {
  test("each pair sharing a file once, real files before lockfiles", () => {
    const found = overlaps(
      new Map([
        ["ENG-2", ["shop/src/cart.ts", "shop/bun.lock"]],
        ["ENG-1", ["shop/bun.lock", "shop/src/cart.ts", "shop/src/a.ts"]],
        ["ENG-3", ["api/x.rs"]],
      ]),
    );
    expect(found).toEqual([{ a: "ENG-1", b: "ENG-2", files: ["shop/src/cart.ts", "shop/bun.lock"], lockfileOnly: false }]);
  });

  test("only lockfiles in common: amber, not red", () => {
    const [only] = overlaps(new Map([["ENG-1", ["shop/bun.lock"]], ["ENG-2", ["shop/bun.lock", "shop/x.ts"]]]));
    expect(only.lockfileOnly).toBe(true);
  });

  test("each task sees its overlaps, a real conflict first", () => {
    const all = overlaps(
      new Map([
        ["ENG-1", ["shop/bun.lock", "shop/a.ts"]],
        ["ENG-2", ["shop/bun.lock"]],
        ["ENG-3", ["shop/a.ts"]],
      ]),
    );
    const by = sharedBy(all);
    expect(by.get("ENG-1")?.map((s) => s.other)).toEqual(["ENG-3", "ENG-2"]);
    expect(sharedText(by.get("ENG-1") ?? [])).toBe("Shares 1 file with ENG-3 +1");
    expect(by.get("ENG-2")?.[0].lockfileOnly).toBe(true);
  });
});

describe("merges", () => {
  test("all of its PRs merged, a PR without a number does not count", () => {
    expect(allMerged([pr({ state: "MERGED" }), pr({ number: null, state: null })])).toBe(true);
    expect(allMerged([pr({ state: "MERGED" }), pr({ state: "OPEN" })])).toBe(false);
    expect(allMerged([])).toBe(false);
  });

  test("a transition only for a workspace the last reading knew unmerged", () => {
    const before = { a: [pr()], b: [pr({ state: "MERGED" })] };
    const after = { a: [pr({ state: "MERGED" })], b: [pr({ state: "MERGED" })], c: [pr({ state: "MERGED" })] };
    expect(newlyMerged(before, after)).toEqual(["a"]);
  });
});

describe("rebaseTargets", () => {
  const open = new Map([
    ["ENG-2", ["shop/src/cart.ts", "shop/bun.lock"]],
    ["ENG-3", ["shop/bun.lock"]],
    ["ENG-4", ["api/x.rs"]],
  ]);

  test("the unmerged tasks sharing a real file with the merged one", () => {
    expect(rebaseTargets({ merged: "ENG-1", mergedFiles: ["shop/src/cart.ts", "shop/bun.lock"], open, notified: [] })).toEqual([
      { identifier: "ENG-2", files: ["shop/src/cart.ts"] },
    ]);
  });

  test("never twice for the same merge, never the merged task itself", () => {
    expect(rebaseTargets({ merged: "ENG-1", mergedFiles: ["shop/src/cart.ts"], open, notified: ["ENG-2"] })).toEqual([]);
    expect(rebaseTargets({ merged: "ENG-2", mergedFiles: ["shop/src/cart.ts"], open, notified: [] })).toEqual([]);
  });

  test("the message names the base branch and at most five files", () => {
    const files = ["a", "b", "c", "d", "e", "f"].map((name) => `shop/${name}.ts`);
    const text = rebaseMessage("ENG-1", "main", files);
    expect(text).toContain("ENG-1 was just merged into main");
    expect(text).toContain("shop/e.ts, …");
    expect(text).not.toContain("shop/f.ts");
    expect(text).toContain("rebase your branch on origin/main");
  });

  test("the engine's value: on by default, whatever it holds", () => {
    expect(readConflicts(null)).toEqual({ rebase_after_merge: true, notified: {} });
    expect(readConflicts({ rebase_after_merge: false, notified: { "ENG-1": ["ENG-2"] } })).toEqual({ rebase_after_merge: false, notified: { "ENG-1": ["ENG-2"] } });
  });
});
