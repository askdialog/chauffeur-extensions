# The Linear Map sends failing CI and requested changes back to the agent, and flags stuck agents

- **Date:** 2026-12-17
- **Status:** proposed (asked by Benjamin 2026-12-17; awaiting Justin)

Once a task's agent has opened its PR ([linear-map-automation](linear-map-automation.md)), the user
still watches its CI and reviews and tells the agent what to fix; and an agent that loops or runs
out of context goes unnoticed until the user opens its chat. Benjamin asked for both to come to the
map, without new Linear writes. An automatic review agent before merging was discussed and left out
(it slows every task down), as was a summary of what happened while the user was away.

- **Failing CI and requested changes go back to the agent.** When a task's PR checks turn
  `FAILURE`, or its review turns `CHANGES_REQUESTED`, the map tells the task's agent once, in its
  chat: read the failing checks (or the review comments) with `gh` and fix them. A new failure after
  a new push is a new message; the same one is never sent twice. On by default, with a switch to turn
  it off. It only sends a message; the agent does the work.
- **Stuck agents.** A task is marked "Stuck", with why, when its agent has worked a long time without
  its Board moving, runs the same failing command again and again, or has nearly filled its context.
  The mark offers "Nudge" (a message asking the agent to step back, say what blocks it and change
  approach) and "Ask the project agent" (the same question handed to the project's agent). Nothing is
  sent without the user's click.

The thresholds are the map's, shown on the mark, and can be tuned later. These behaviours run in the
app while it is open, as the map's other automation does.
