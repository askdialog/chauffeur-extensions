// Two agents working in parallel on the same files: the map shows each pair, and once one of them
// merged, tells the other to rebase right away, while it still has the whole context. Pure: the
// watcher feeds it each task's changed files (`diff.get`, stat only) and Core's PRs.

import type { PrInfo } from "@chauffeur/protocol";

/** Files every package manager rewrites: they count, but alone they make no real conflict. */
const LOCKFILES = new Set([
  "bun.lock",
  "bun.lockb",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "Cargo.lock",
  "poetry.lock",
  "uv.lock",
  "Gemfile.lock",
  "go.sum",
]);

/** A changed file, named by its repo: `repo/path`. */
export function fileKey(repo: string, path: string): string {
  return `${repo}/${path}`;
}

export function isLockfile(key: string): boolean {
  return LOCKFILES.has(key.slice(key.lastIndexOf("/") + 1));
}

/** Real files first, alphabetically, the lockfiles last. */
export function sortFiles(files: Iterable<string>): string[] {
  return [...files].sort((a, b) => Number(isLockfile(a)) - Number(isLockfile(b)) || a.localeCompare(b));
}

/** Two tasks whose agents changed the same files. `lockfileOnly`: only lockfiles in common. */
export type Overlap = { a: string; b: string; files: string[]; lockfileOnly: boolean };

/** Every pair of tasks sharing at least one changed file, each pair once (`a` before `b`). */
export function overlaps(files: ReadonlyMap<string, readonly string[]>): Overlap[] {
  const ids = [...files.keys()].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  const sets = new Map(ids.map((id) => [id, new Set(files.get(id))]));
  const found: Overlap[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    const mine = sets.get(ids[i]) ?? new Set<string>();
    if (mine.size === 0) continue;
    for (let j = i + 1; j < ids.length; j += 1) {
      const shared = [...(sets.get(ids[j]) ?? [])].filter((file) => mine.has(file));
      if (shared.length === 0) continue;
      found.push({ a: ids[i], b: ids[j], files: sortFiles(shared), lockfileOnly: shared.every(isLockfile) });
    }
  }
  return found;
}

/** A task's overlaps, each seen from it: the other task and the files they share. */
export type Shared = { other: string; files: string[]; lockfileOnly: boolean };

export function sharedBy(all: readonly Overlap[]): Map<string, Shared[]> {
  const by = new Map<string, Shared[]>();
  const add = (id: string, other: string, overlap: Overlap) =>
    by.set(id, [...(by.get(id) ?? []), { other, files: overlap.files, lockfileOnly: overlap.lockfileOnly }]);
  for (const overlap of all) {
    add(overlap.a, overlap.b, overlap);
    add(overlap.b, overlap.a, overlap);
  }
  // A real conflict before a lockfile-only one.
  for (const list of by.values()) list.sort((x, y) => Number(x.lockfileOnly) - Number(y.lockfileOnly) || y.files.length - x.files.length);
  return by;
}

/** The mark a task carries: "Shares 3 files with ENG-12", and "+1" more tasks. */
export function sharedText(list: readonly Shared[]): string {
  const first = list[0];
  if (!first) return "";
  const count = first.files.length;
  const more = list.length > 1 ? ` +${list.length - 1}` : "";
  return `Shares ${count} file${count === 1 ? "" : "s"} with ${first.other}${more}`;
}

/** Its PRs (those GitHub knows) are all merged. */
export function allMerged(prs: readonly PrInfo[] | undefined): boolean {
  const own = (prs ?? []).filter((pr) => pr.number !== null);
  return own.length > 0 && own.every((pr) => pr.state === "MERGED");
}

/**
 * The workspaces whose PRs all merged since the last reading. A workspace the last reading did
 * not know is not a transition: the map does not tell agents of merges it did not see happen.
 */
export function newlyMerged(before: Readonly<Record<string, readonly PrInfo[]>>, after: Readonly<Record<string, readonly PrInfo[]>>): string[] {
  return Object.keys(after).filter((workspace) => workspace in before && !allMerged(before[workspace]) && allMerged(after[workspace]));
}

/** What the engine keeps (`conflicts`): the switch, and who was told of which merge. */
export type ConflictSettings = {
  /** Tell an agent to rebase as soon as a task sharing its files merged. On by default. */
  rebase_after_merge: boolean;
  /** For each merged task, the tasks already told to rebase: never twice. */
  notified: Record<string, string[]>;
};

export const DEFAULT_CONFLICTS: ConflictSettings = { rebase_after_merge: true, notified: {} };

export function readConflicts(value: unknown): ConflictSettings {
  if (!value || typeof value !== "object") return DEFAULT_CONFLICTS;
  const v = value as Partial<Record<keyof ConflictSettings, unknown>>;
  const notified = v.notified && typeof v.notified === "object" && !Array.isArray(v.notified) ? (v.notified as Record<string, string[]>) : {};
  return { rebase_after_merge: v.rebase_after_merge !== false, notified };
}

/** A task to tell to rebase after `merged`'s merge, with the real files they share. */
export type RebaseTarget = { identifier: string; files: string[] };

/**
 * The tasks to tell to rebase now that `merged` merged: still unmerged, sharing at least one file
 * with it that is not a lockfile, and not already told for this merge.
 */
export function rebaseTargets(context: {
  merged: string;
  /** The merged task's changed files, as last read before its merge. */
  mergedFiles: readonly string[];
  /** The other tasks with work not merged yet, and their changed files. */
  open: ReadonlyMap<string, readonly string[]>;
  notified: readonly string[];
}): RebaseTarget[] {
  const theirs = new Set(context.mergedFiles.filter((file) => !isLockfile(file)));
  const targets: RebaseTarget[] = [];
  for (const [identifier, files] of context.open) {
    if (identifier === context.merged || context.notified.includes(identifier)) continue;
    const shared = files.filter((file) => theirs.has(file));
    if (shared.length > 0) targets.push({ identifier, files: sortFiles(shared) });
  }
  return targets.sort((a, b) => a.identifier.localeCompare(b.identifier, undefined, { numeric: true }));
}

/** What the agent is told: what merged, where, which files, and to rebase now. */
export function rebaseMessage(merged: string, base: string, files: readonly string[]): string {
  const shown = files.slice(0, 5).join(", ");
  const more = files.length > 5 ? ", …" : "";
  return `${merged} was just merged into ${base} and touched the same files as you (${shown}${more}). Fetch, rebase your branch on origin/${base} now and resolve the conflicts, then run the tests.`;
}
