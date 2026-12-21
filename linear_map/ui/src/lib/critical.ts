// The critical path: the longest chain of tasks still to do along the blocking relations, the one
// that sets when a milestone can end. Each task to do weighs one; a completed task weighs nothing
// but still links the tasks around it. Pure, and safe on Linear's cycles.

import type { LinearGraphIssue } from "@chauffeur/protocol";
import { isDone, priorityRank } from "./status";

type Best = { weight: number; path: string[] };

const byIdentifier = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** The longest chain of tasks to do among `issues`, blockers first; empty when none is left. */
export function criticalPath(issues: readonly LinearGraphIssue[]): string[] {
  const at = new Map(issues.map((issue) => [issue.identifier, issue]));
  const memo = new Map<string, Best>();
  const visiting = new Set<string>();
  // The better of two chains: heavier, then the one whose first task Linear ranks higher, then by
  // identifier, so that the same tree always draws the same path.
  const better = (a: Best, b: Best): boolean => {
    if (a.weight !== b.weight) return a.weight > b.weight;
    const [x, y] = [at.get(a.path[0] ?? ""), at.get(b.path[0] ?? "")];
    const rank = priorityRank(x?.priority ?? 0) - priorityRank(y?.priority ?? 0);
    if (rank !== 0) return rank < 0;
    return byIdentifier(a.path.join(">"), b.path.join(">")) < 0;
  };
  const from = (id: string): Best => {
    const known = memo.get(id);
    if (known) return known;
    const issue = at.get(id);
    if (!issue) return { weight: 0, path: [] };
    visiting.add(id);
    let next: Best = { weight: 0, path: [] };
    for (const target of [...issue.blocks].sort(byIdentifier)) {
      // A cycle: Linear allows one; the edge that closes it is not followed.
      if (!at.has(target) || visiting.has(target)) continue;
      const chain = from(target);
      if (chain.path.length > 0 && (next.path.length === 0 || better(chain, next))) next = chain;
    }
    visiting.delete(id);
    const best = { weight: (isDone(issue) ? 0 : 1) + next.weight, path: [id, ...next.path] };
    memo.set(id, best);
    return best;
  };
  let best: Best = { weight: 0, path: [] };
  for (const id of [...at.keys()].sort(byIdentifier)) {
    const chain = from(id);
    if (chain.weight > 0 && (best.weight === 0 || better(chain, best))) best = chain;
  }
  return trim(best.path, at);
}

/** Completed tasks at either end add nothing to the chain: only those in between link it. */
function trim(path: string[], at: ReadonlyMap<string, LinearGraphIssue>): string[] {
  let start = 0;
  let end = path.length;
  const done = (id: string | undefined) => !!id && isDone(at.get(id) ?? { state_type: null });
  while (start < end && done(path[start])) start += 1;
  while (end > start && done(path[end - 1])) end -= 1;
  return path.slice(start, end);
}

/**
 * A project's critical paths: one per milestone row (its key, null for the tasks without a
 * milestone), among its top-level tasks as the tree shows them (sub-issues stay inside their
 * parent).
 */
export function criticalPaths(issues: readonly LinearGraphIssue[]): Map<string | null, string[]> {
  const ids = new Set(issues.map((issue) => issue.identifier));
  const rows = new Map<string | null, LinearGraphIssue[]>();
  for (const issue of issues) {
    if (issue.parent && ids.has(issue.parent)) continue;
    const key = issue.milestone ?? null;
    rows.set(key, [...(rows.get(key) ?? []), issue]);
  }
  const paths = new Map<string | null, string[]>();
  for (const [key, row] of rows) {
    const path = criticalPath(row);
    if (path.length > 0) paths.set(key, path);
  }
  return paths;
}

/** Every task on one of a project's critical paths. */
export function criticalSet(issues: readonly LinearGraphIssue[]): Set<string> {
  return new Set([...criticalPaths(issues).values()].flat());
}

/** The tasks of a path still to do: the count its label shows. */
export function toDo(path: readonly string[], issues: ReadonlyMap<string, LinearGraphIssue>): number {
  return path.filter((id) => {
    const issue = issues.get(id);
    return !issue || !isDone(issue);
  }).length;
}
