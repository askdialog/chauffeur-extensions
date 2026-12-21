// Conflicts between the agents of a map: each task's changed files read from its workspace's diff,
// the pairs sharing files, and once a task merged, the agents sharing its files told to rebase at
// once. Driven by the watcher (state/watcher.ts), while the app is open.

import type { LinearGraphIssue, PrInfo } from "@chauffeur/protocol";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client, toast, useApp } from "@chauffeur/core/state/app";
import { allMerged, fileKey, newlyMerged, type Overlap, overlaps, rebaseMessage, rebaseTargets, type Shared, sharedBy } from "../lib/conflicts";
import { agentChats, isDone, workspaceOf } from "../lib/status";
import { getMap, loadPrs, setChangedFiles, setConflicts, useMap } from "./map";

/** A workspace's diff is read again at most this often. */
const EVERY = 30_000;
/** Diffs read at once. */
const AT_ONCE = 4;

/** The tasks whose files the map follows: those of the projects Live shows and the tasks pinned alone. */
export function followed(): LinearGraphIssue[] {
  const { graphs, live, tasks } = getMap();
  const issues = new Map<string, LinearGraphIssue>();
  for (const pin of live) {
    if (pin.kind === "project") for (const issue of graphs[pin.id]?.data.issues ?? []) issues.set(issue.identifier, issue);
    else if (tasks[pin.id]) issues.set(pin.id, tasks[pin.id]);
  }
  return [...issues.values()];
}

const reading = new Set<string>();

/**
 * Reads the changed files of the followed tasks whose diff is older than `EVERY` (only those of
 * `workspaces` when given). A task whose PRs all merged keeps its last files, marked merged.
 */
export async function refreshFiles(workspaces?: ReadonlySet<string>): Promise<void> {
  const all = Object.values(useApp.getState().workspaces);
  const { prs, files } = getMap();
  const due: Array<{ identifier: string; workspace: string }> = [];
  for (const issue of followed()) {
    if (isDone(issue)) continue;
    const workspace = workspaceOf(issue.identifier, all);
    if (!workspace || (workspaces && !workspaces.has(workspace.id))) continue;
    const known = files[issue.identifier];
    if (allMerged(prs[workspace.id])) {
      if (known && !known.merged) setChangedFiles(issue.identifier, { ...known, merged: true });
      continue;
    }
    if (known && known.workspace === workspace.id && Date.now() - known.readAt < EVERY) continue;
    if (reading.has(workspace.id)) continue;
    due.push({ identifier: issue.identifier, workspace: workspace.id });
  }
  for (let i = 0; i < due.length; i += AT_ONCE) {
    await Promise.all(
      due.slice(i, i + AT_ONCE).map(async ({ identifier, workspace }) => {
        reading.add(workspace);
        try {
          const diff = await client.call("diff.get", { workspace, stat_only: true });
          const changed = diff.repos.flatMap((repo) => repo.files.map((file) => fileKey(repo.repo, file.path)));
          setChangedFiles(identifier, { workspace, files: changed, readAt: Date.now(), merged: false });
        } catch {
          /* A workspace being created or archived has no diff yet: the next reading tries again. */
        } finally {
          reading.delete(workspace);
        }
      }),
    );
  }
}

/** The PRs as the last tick saw them: a merge is noticed as their change. */
let lastPrs: Record<string, PrInfo[]> | null = null;

/** Reads the PRs, and tells the agents sharing files with a task that just merged to rebase. */
export async function rebaseAfterMerge(): Promise<void> {
  await loadPrs();
  const { prs, files, conflicts } = getMap();
  const before = lastPrs;
  lastPrs = prs;
  if (!before) return;
  const merged = newlyMerged(before, prs);
  if (merged.length === 0) return;
  const chats = Object.values(useApp.getState().chats);
  for (const workspace of merged) {
    for (const [identifier, entry] of Object.entries(files)) {
      if (entry.workspace !== workspace) continue;
      setChangedFiles(identifier, { ...entry, merged: true });
      if (!conflicts.rebase_after_merge) continue;
      const open = new Map(
        Object.entries(getMap().files).flatMap(([id, other]) => (other.merged || other.workspace === workspace || allMerged(prs[other.workspace]) ? [] : [[id, other.files] as const])),
      );
      const targets = rebaseTargets({ merged: identifier, mergedFiles: entry.files, open, notified: getMap().conflicts.notified[identifier] ?? [] });
      const base = prs[workspace]?.find((pr) => pr.state === "MERGED")?.base_branch ?? "main";
      for (const target of targets) {
        const chat = agentChats(getMap().files[target.identifier].workspace, chats).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
        if (!chat) continue;
        // Recorded before it is sent: an agent is never told twice of the same merge.
        setConflicts((previous) => ({
          ...previous,
          notified: { ...previous.notified, [identifier]: [...(previous.notified[identifier] ?? []), target.identifier] },
        }));
        try {
          await client.call("chat.send", { chat: chat.id, text: rebaseMessage(identifier, base, target.files) });
          toast(`${target.identifier} asked to rebase after ${identifier}'s merge`);
        } catch (error) {
          toast(`Could not ask ${target.identifier} to rebase: ${errorMessage(error)}`, "error");
        }
      }
    }
  }
}

/** The overlaps among the tasks with work not merged yet. */
export function currentOverlaps(files: ReturnType<typeof getMap>["files"]): Overlap[] {
  return overlaps(new Map(Object.entries(files).flatMap(([id, entry]) => (entry.merged ? [] : [[id, entry.files] as const]))));
}

export type Conflicts = { pairs: Overlap[]; byTask: Map<string, Shared[]> };

let cache: { files: ReturnType<typeof getMap>["files"]; value: Conflicts } | null = null;

/** Computed once per reading of the files, however many blocks ask. */
export function conflictsOf(files: ReturnType<typeof getMap>["files"]): Conflicts {
  if (cache?.files !== files) {
    const pairs = currentOverlaps(files);
    cache = { files, value: { pairs, byTask: sharedBy(pairs) } };
  }
  return cache.value;
}

/** The pairs of tasks sharing files, and each task's, kept as the files are read again. */
export function useConflicts(): Conflicts {
  return conflictsOf(useMap((s) => s.files));
}
