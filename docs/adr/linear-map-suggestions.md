# The Linear Map suggests what to do with the selected task or project, by its state

- **Date:** 2026-12-18
- **Status:** proposed (asked by Benjamin 2026-12-18; awaiting Justin)

Selecting a task or a project in the Linear Map opens its chat, or says it has no agent. Benjamin
asked, after trying the map on his Linear, for the map to suggest what to do next, whatever the
work's state, including work finished earlier or done by someone else.

- **By state**, worded "task" or "project" after the selection:
  - not started: "Start the task" (a project: "Start the tasks", the Start ready dialog) and
    "Explain this task";
  - started: "Continue the task" and "What's the current state?";
  - done: "What's the current state?" and "Explain this task".
  A colleague's task gets only the two questions, never Start or Continue.
- **Where they go.** With an agent already on it (the task's workspace, the project's agent), the
  question goes into its chat. Without one, the two questions open an exploration (Core's
  read-only mode: no branch, no Linear change) that reads the ticket, the code and its PRs to
  answer, and a second click reopens the same exploration. "Continue" without an agent starts a
  workspace on the task's existing branch, under the project's agent, as Start does; for a
  project, it starts the project's agent to take stock.
- The suggestions show above the selection's chat and at the top of the task's menu.
- The only Linear write stays the move to In Progress when a task starts or continues in a new
  workspace.
