# The Linear Map starts unblocked tasks, lets the project agent answer first, and merges in order

- **Date:** 2026-12-17
- **Status:** proposed (asked by Benjamin 2026-12-17; awaiting Justin)

The Linear Map ([linear-map-extension](https://github.com/askdialog/chauffeur-core/blob/main/docs/adr/linear-map-extension.md), in Core) shows a
project's tasks and their agents, but the user still starts each task, answers each question and
merges each PR by hand. Benjamin asked for the map to carry a milestone further on its own, each
behaviour opt-in, without new Linear writes.

- **Start when unblocked.** A toggle on a waiting task, or "Run milestone" on a milestone, starts
  each of its tasks as soon as every task blocking it is completed in Linear or has its PR merged,
  as the Start button does: a workspace and an agent under the project's agent, its ticket moved to
  In Progress under the user's setting. At most three start at once; one is never started twice.
- **The project agent answers first.** Per project, opt-in: when a task agent asks a question, the
  project agent is asked first, with the project's context. It answers only what that context
  settles, on a line the map reads, and the map gives the answer to the task agent; anything else,
  or anything it cannot read, stays with the user, with the project agent's reason. Only questions:
  never a permission, a tool approval or an MCP confirmation.
- **Ticket changed in Linear.** A task whose ticket changed since its agent read it (Core's
  `TicketRef.updated_at`, ADR `linear-ticket-changes`) says so; "Brief the agent" refreshes the
  briefing and tells the agent to read it again.
- **Merge in dependency order.** "Ready to merge" lists the tasks whose PRs are green, mergeable and
  approved (or need no review), blockers first; one click merges them in that order, stopping at the
  first failure. Nothing merges without that click.
- Also: the map re-reads a project as soon as one of its tasks changes, and on focus; "Thinking…"
  shows while an agent reasons; "Start ready" and automatic starts use the model the user picked.

These behaviours run in the app while it is open: the extension's engine only stores what the user
turned on and what was started; it neither reads Linear nor starts agents. Writing to Linear (comments,
In Review, Done) and a milestone's forecast are left for later decisions.
