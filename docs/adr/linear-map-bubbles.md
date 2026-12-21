# The Linear Map's Live tab gets a third mode, Bubbles: each project a tree of bubbles

- **Date:** 2026-12-17
- **Status:** proposed (asked by Benjamin 2026-12-17; awaiting Justin)

Overview and Multitasks show the user's pinned projects as trees and columns. Benjamin asked, after
a design exploration (canvas page "Bubbles — third mode of Live, to build"), for a view of the whole
team's work at a glance: who works on what, where agents wait, how projects advance. A first layout,
each project a large bubble holding its tasks, did not hold with many tasks (bubbles overlapped, or
the whole view had to shrink to 21 %); it was replaced by trees.

- **Bubbles** sits beside Overview and Multitasks, in the same frame: the top bar unchanged, the
  selection's chat on the right; a filter by person and a time window (Now, This cycle by default,
  Last 7 days).
- **Each project is a tree.** Its root is the project (name, progress on the contour, its lead,
  "N needs you"). Its first ring holds the tasks nothing blocks; a blocked task hangs one ring further
  from its latest blocker, each branch taking a share of the circle in proportion to its tasks. Every
  task is drawn: done, ready, waiting, or alive with its agent's state and Board ring; a colleague's
  task shows only what Linear says. Only tasks in progress carry their identifier and how many tasks
  wait on them; labels never cover a bubble or another label. Milestones do not show in the tree.
- **People** are bubbles linked to the roots of their projects (the lead's link solid and tinted,
  others dotted), their tasks without a project hanging from them. Tasks changing the same files are
  linked in red.
- **Spacing is fixed**, as designed, and never shrinks to fit: a large project may run past the
  screen, and the user drags, pans and zooms to it. No project is folded. Moving a bubble changes
  nothing but the screen.
- A "+" at a project's root offers "New task here" and "New task, grilled first", both opening Core's
  "New workspace" unchanged with the project's repo chosen (Core's `prefillCreate` with repos, ADR
  `linear-map-people-and-cycles`), the latter with `/grill-project` in its prompt. Filtering on a
  repo and tinting branches by milestone were discussed and left out.
- The only Linear write stays the move to In Progress when a task starts.
