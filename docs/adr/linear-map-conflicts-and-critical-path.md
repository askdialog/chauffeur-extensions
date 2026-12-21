# The Linear Map shows conflicts between agents, rebases right after a merge, and the critical path

- **Date:** 2026-12-17
- **Status:** proposed (asked by Benjamin 2026-12-17; awaiting Justin)

Agents working in parallel on one project ([linear-map-automation](linear-map-automation.md)) edit
the same files without knowing it, and the user finds the conflict when merging. Nor does the map
say which tasks hold the milestone back. Benjamin asked for both, without new Linear writes.

- **Conflicts.** The map reads each unmerged task workspace's changed files (`diff.get`, file list
  only) and links two tasks that share files: a red dashed link between their blocks, the shared
  files on hover, a mark on the block or column when the other task is elsewhere. Lockfiles alone
  give an amber link. Knowing which files an agent will touch before it starts is not possible: the
  map shows overlaps as they appear; it does not prevent them.
- **Rebase right after a merge.** When a task's PR merges, every unmerged task sharing files with it
  is told, once, to rebase on the base branch now and resolve the conflicts while its agent has the
  context, rather than the user finding them at merge time. On by default, with a switch to turn it
  off. It sends a message to the agent's chat and nothing else; the agent does the rebase.
- **Critical path.** For each milestone, the longest chain of unfinished tasks along the blocking
  relations is highlighted on demand; in Tasks its ready tasks are marked critical and come first.

Making a task wait for another that touches the same files ("Wait for") was discussed and left out.
These behaviours run in the app while it is open, as the map's other automation does.
