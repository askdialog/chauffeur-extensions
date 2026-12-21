import { describe, expect, test } from "bun:test";
import type { LinearProjectGraph } from "@chauffeur/protocol";
import { issue } from "./fixtures";
import { BLOCK_WIDTH, COLUMN_GAP, columns, conflictLinkPath, layoutProject, pointAt } from "./layout";

function graph(issues: ReturnType<typeof issue>[], milestones = [{ id: "m1", name: "First", target_date: null }]): LinearProjectGraph {
  return {
    project: { id: "p", name: "Project", url: "", status: null, status_type: null, progress: 0, target_date: null, lead: null, lead_id: null, lead_avatar_url: null },
    milestones,
    issues,
    truncated: false,
  };
}

describe("columns", () => {
  test("a task sits one column past the deepest task that blocks it", () => {
    const depth = columns([issue("A", { blocks: ["B", "C"] }), issue("B", { blocks: ["C"] }), issue("C"), issue("D")]);
    expect(Object.fromEntries(depth)).toEqual({ A: 0, B: 1, C: 2, D: 0 });
  });

  test("a cycle does not loop forever", () => {
    const depth = columns([issue("A", { blocks: ["B"] }), issue("B", { blocks: ["A"] })]);
    expect(depth.size).toBe(2);
  });
});

describe("layoutProject", () => {
  test("milestones are rows, tasks without one come last, sub-issues go inside their parent", () => {
    const layout = layoutProject(
      graph([
        issue("A", { milestone: "m1", blocks: ["B"] }),
        issue("B", { milestone: "m1" }),
        issue("C"),
        issue("S", { parent: "A", milestone: "m1" }),
        issue("D", { milestone: "m1", state_type: "completed" }),
      ]),
      { hasWord: () => false },
    );
    expect(layout.rows.map((row) => row.label)).toEqual(["First", "No milestone"]);
    expect(layout.blocks.map((block) => block.issue.identifier).sort()).toEqual(["A", "B", "C", "D"]);
    const a = layout.blocks.find((block) => block.issue.identifier === "A")!;
    const b = layout.blocks.find((block) => block.issue.identifier === "B")!;
    expect(a.subs.map((sub) => sub.identifier)).toEqual(["S"]);
    expect(b.x - a.x).toBe(BLOCK_WIDTH + COLUMN_GAP);
    expect(layout.wires).toHaveLength(1);
    expect(layout.done).toBe(1);
    expect(layout.total).toBe(4);
    // Every first-column task hangs from the project's card.
    expect(layout.rootLinks).toHaveLength(3);
  });

  test("a wire's point is its ends at 0 and 1", () => {
    const layout = layoutProject(graph([issue("A", { milestone: "m1", blocks: ["B"] }), issue("B", { milestone: "m1" })]), { hasWord: () => true });
    const wire = layout.wires[0];
    expect(pointAt(wire, 0)).toEqual(wire.points[0]);
    expect(pointAt(wire, 1)).toEqual(wire.points[3]);
  });
});

describe("wires across rows", () => {
  test("a blocker in another row, or right of what it holds back, is wired around the blocks, never over them", () => {
    // ENG-9 (third row, third column) holds ENG-1 back (first row, first column): a straight curve
    // between them would cross the whole tree.
    const layout = layoutProject(
      graph(
        [
          issue("ENG-1", { milestone: "m1", blocks: ["ENG-2"] }),
          issue("ENG-2", { milestone: "m1" }),
          issue("ENG-5", { milestone: "m2", blocks: ["ENG-6"] }),
          issue("ENG-6", { milestone: "m2", blocks: ["ENG-7"] }),
          issue("ENG-7", { milestone: "m2" }),
          issue("ENG-8", { milestone: "m3", blocks: ["ENG-10"] }),
          issue("ENG-10", { milestone: "m3", blocks: ["ENG-9"] }),
          issue("ENG-9", { milestone: "m3", blocks: ["ENG-1", "ENG-5"] }),
        ],
        [
          { id: "m1", name: "Data model", target_date: null },
          { id: "m2", name: "Cards", target_date: null },
          { id: "m3", name: "Rollout", target_date: null },
        ],
      ),
      { hasWord: () => true },
    );
    const cross = layout.wires.filter((wire) => wire.from === "ENG-9");
    expect(cross).toHaveLength(2);
    for (const wire of cross) {
      expect(wire.elbow).toBeDefined();
      const elbow = wire.elbow ?? [];
      // Orthogonal: each segment is horizontal or vertical.
      for (let i = 1; i < elbow.length; i++) expect(elbow[i][0] === elbow[i - 1][0] || elbow[i][1] === elbow[i - 1][1]).toBe(true);
      // No segment enters a block it does not start or end at.
      for (const block of layout.blocks) {
        if (block.issue.identifier === wire.from || block.issue.identifier === wire.to) continue;
        for (let i = 1; i < elbow.length; i++) {
          const [a, b] = [elbow[i - 1], elbow[i]];
          const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
          const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
          const hits = x0 < block.x + block.width && x1 > block.x && y0 < block.y + block.height && y1 > block.y;
          expect(hits ? `${wire.from}→${wire.to} crosses ${block.issue.identifier}` : "clear").toBe("clear");
        }
      }
      expect(pointAt(wire, 0)).toEqual(elbow[0]);
      expect(pointAt(wire, 1)).toEqual(elbow[elbow.length - 1]);
    }
    // Neighbours in a row: straight across the gutter between them.
    expect(layout.wires.find((wire) => wire.from === "ENG-1")?.elbow).toHaveLength(4);
  });
});

describe("conflictLinkPath", () => {
  test("under both blocks when they share a band, top to bottom otherwise", () => {
    const a = { x: 0, y: 0, width: 200, height: 40 };
    const beside = conflictLinkPath(a, { x: 300, y: 0, width: 200, height: 40 });
    expect(beside.startsWith("M70 40 C70 ")).toBe(true);
    expect(beside.endsWith("370 40")).toBe(true);
    const below = conflictLinkPath({ x: 300, y: 200, width: 200, height: 40 }, a);
    expect(below.startsWith("M70 40 ")).toBe(true);
    expect(below.endsWith("370 200")).toBe(true);
  });
});

/** A mostly done project as real ones look: three rows, long rows, blockers columns away, across rows. */
function merchandising() {
  const ms = [
    { id: "m1", name: "Search index", target_date: null },
    { id: "m2", name: "Ranking rules", target_date: null },
    { id: "m3", name: "Explain the ranking", target_date: null },
  ];
  const done = { state_type: "completed" as const };
  const issues = [
    issue("R-1", { milestone: "m1", blocks: ["R-3"], ...done }),
    issue("R-2", { milestone: "m1", blocks: ["R-3", "R-4"], ...done }),
    issue("R-3", { milestone: "m1", blocks: ["R-5"], ...done }),
    issue("R-4", { milestone: "m1", blocks: ["R-5"], ...done }),
    issue("R-5", { milestone: "m1", ...done }),
    issue("R-6", { milestone: "m1" }),
    // Row 2: ten done tasks in the first column, blocking tasks one to three columns away.
    ...Array.from({ length: 10 }, (_, i) => issue(`P-${i + 1}`, { milestone: "m2", blocks: i < 4 ? ["P-11"] : i < 7 ? ["P-13"] : ["P-15", "P-16"], ...done })),
    issue("P-11", { milestone: "m2", blocks: ["P-13", "P-14"], state_type: "started" }),
    issue("P-12", { milestone: "m2", blocks: ["P-14"], state_type: "started" }),
    issue("P-13", { milestone: "m2", blocks: ["P-15"], ...done }),
    issue("P-14", { milestone: "m2", blocks: ["P-15", "R-6"], ...done }),
    issue("P-15", { milestone: "m2", blocks: ["P-16"], ...done }),
    issue("P-16", { milestone: "m2", ...done }),
    // A task of row 2, first column, holding back one of row 1 three columns in.
    issue("P-17", { milestone: "m2", blocks: ["R-5", "E-2"], ...done }),
    issue("E-1", { milestone: "m3", blocks: ["E-2"], ...done }),
    issue("E-2", { milestone: "m3", blocks: ["E-3"], ...done }),
    issue("E-3", { milestone: "m3" }),
    issue("E-4", { milestone: "m3", blocks: ["P-12"] }),
  ];
  return layoutProject(graph(issues, ms), { hasWord: (one) => one.state_type === "started" });
}

describe("wires on a mostly done project", () => {
  const layout = merchandising();

  test("no wire runs over a block", () => {
    const problems: string[] = [];
    for (const wire of layout.wires) {
      const points = wire.elbow;
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
        const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
        const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
        for (const block of layout.blocks) {
          // Its ends touch their own blocks' edges, never their inside.
          const own = block.issue.identifier === wire.from || block.issue.identifier === wire.to;
          const inset = own ? 1 : 0;
          if (x0 < block.x + block.width - inset && x1 > block.x + inset && y0 < block.y + block.height - inset && y1 > block.y + inset)
            problems.push(`${wire.from}→${wire.to} segment ${i} crosses ${block.issue.identifier}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test("a wire between two done tasks is marked done (hidden until hovered), a done blocker of an open task unblocked", () => {
    const kind = (from: string, to: string) => layout.wires.find((wire) => wire.from === from && wire.to === to)?.kind;
    expect(kind("R-1", "R-3")).toBe("done");
    expect(kind("P-1", "P-11")).toBe("unblocked");
    expect(kind("P-11", "P-13")).toBe("open");
    expect(kind("P-14", "R-6")).toBe("unblocked");
    expect(kind("E-4", "P-12")).toBe("open");
  });

  test("wires sharing a gutter or a gap take lanes of their own", () => {
    // The ten first-column blockers leave by the same gutter: their vertical runs are not one line.
    const xs = new Set(layout.wires.filter((wire) => wire.from.startsWith("P-") && Number(wire.from.slice(2)) <= 10).map((wire) => wire.elbow[1][0]));
    expect(xs.size).toBeGreaterThan(3);
  });
});

describe("wires between milestone rows", () => {
  test("a wire changing row is marked cross and keeps a short arrow into its target; a wire within a row is not", () => {
    const layout = layoutProject(
      graph([
        issue("A", { milestone: "m1", blocks: ["B", "C"] }),
        issue("B", { milestone: "m1" }),
        issue("C", { milestone: "m2" }),
      ]),
      { hasWord: () => true },
    );
    const wire = (to: string) => layout.wires.find((one) => one.from === "A" && one.to === to)!;
    expect(wire("B").cross).toBe(false);
    expect(wire("C").cross).toBe(true);
    const target = layout.blocks.find((block) => block.issue.identifier === "C")!;
    expect(wire("C").stub).toMatch(new RegExp(`H${target.x - 3}$`));
  });
});
