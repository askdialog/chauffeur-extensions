// What the map does: it starts agents (a workspace each, with its ticket) and keeps pins. It never
// writes to Linear itself: `workspace.create` moves a started task to In Progress, as the user's
// settings say, and projects and tickets are created by agents through their skills.

import type { AgentKind, ImageInput, LinearGraphIssue, LinearProjectSummary, PermissionMode, WorkspaceInfo } from "@chauffeur/protocol";
import type { ModelChoice } from "@chauffeur/core/lib/models";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client, leaveLinearMapFor, toast, useApp } from "@chauffeur/core/state/app";
import { type Pin, withPin, withoutPin } from "../lib/pins";
import { newProjectPrompt, newTaskPrompt, projectAgentPrompt, slug, taskPrompt } from "../lib/prompts";
import { getMap, hideProject, isMineProject, setAutomation, setExploration, setMap, setPins, setProjectAgent, showHidden } from "./map";

const LIVE = new Set(["creating", "ready"]);

/** The project agent's workspace while it lives. */
export function projectAgentOf(project: string): WorkspaceInfo | null {
  const id = getMap().projectAgents[project];
  const workspace = id ? useApp.getState().workspaces[id] : undefined;
  return workspace && LIVE.has(workspace.state) ? workspace : null;
}

/** The project's agent, started first when it has none: its tasks' agents are its children. */
export async function ensureProjectAgent(project: Pick<LinearProjectSummary, "id" | "name" | "url">, first?: { text: string; images?: ImageInput[]; launch?: Launch }): Promise<WorkspaceInfo> {
  const existing = projectAgentOf(project.id);
  if (existing) return existing;
  const { workspace } = await client.call("workspace.create", {
    repos: [],
    no_repos: false,
    tickets: [],
    // Named by the project, never renamed; the suffix keeps two agents of one project apart.
    name: `${slug(project.name)}-agent-${Date.now().toString(36).slice(-4)}`,
    prompt: first?.text.trim() ? `${projectAgentPrompt(project)}\n\n${first.text.trim()}` : projectAgentPrompt(project),
    ...(first?.images?.length ? { images: first.images } : {}),
    ...launchFields(first?.launch),
    background: true,
    explore: false,
  });
  setProjectAgent(project.id, workspace.id);
  return workspace;
}

/** What the composer of an empty chat chose: the model and, for a working agent, its permission mode. */
export type Launch = { choice?: ModelChoice | null; mode?: PermissionMode | null };

/** `workspace.create`'s model and mode fields: the composer's choice, else the map's start model. */
function launchFields(launch: Launch | undefined) {
  const choice = launch?.choice;
  const model = choice
    ? { agent: choice.agent, ...(choice.model ? { model: choice.model } : {}), ...(choice.effort ? { effort: choice.effort } : {}), fast: choice.fast }
    : modelChoice(getMap().startModel);
  return { ...model, ...(launch?.mode ? { permission_mode: launch.mode } : {}) };
}

const AGENTS: readonly string[] = ["claude", "codex", "vibe"];

/** The agent and model of a choice kept as `agent:model`; none for the user's default. */
export function modelChoice(value: string | null | undefined): { agent?: AgentKind; model?: string } {
  if (!value) return {};
  const at = value.indexOf(":");
  const agent = at > 0 ? value.slice(0, at) : "";
  const model = at > 0 ? value.slice(at + 1) : value;
  return AGENTS.includes(agent) ? { agent: agent as AgentKind, ...(model ? { model } : {}) } : model ? { model } : {};
}

/** Starts a task's agent: a workspace with its ticket, under the project's agent when it has one. */
export async function startTask(issue: LinearGraphIssue, options: { parent?: string | null; template?: string; model?: string | null } = {}) {
  const { workspace } = await client.call("workspace.create", {
    repos: [],
    no_repos: false,
    tickets: [issue.identifier],
    ...(options.parent ? { parent: options.parent } : {}),
    ...modelChoice(options.model ?? getMap().startModel),
    prompt: taskPrompt(options.template ?? "", issue.identifier),
    background: true,
    explore: false,
  });
  return workspace;
}

/** Starts every task given under the project's agent; says how many started and which failed. */
export async function startTasks(
  project: Pick<LinearProjectSummary, "id" | "name" | "url"> | null,
  issues: readonly LinearGraphIssue[],
  options: { template?: string; model?: string | null } = {},
): Promise<number> {
  let parent: string | null = null;
  if (project) {
    try {
      parent = (await ensureProjectAgent(project)).id;
    } catch (error) {
      toast(`Could not start the project's agent: ${errorMessage(error)}`, "error");
      return 0;
    }
  }
  const results = await Promise.allSettled(issues.map((issue) => startTask(issue, { ...options, parent })));
  const failed = results.flatMap((result, i) => (result.status === "rejected" ? [`${issues[i].identifier}: ${errorMessage(result.reason)}`] : []));
  const started = results.length - failed.length;
  if (failed.length) toast(`Could not start ${failed.join("; ")}`, "error");
  else toast(started === 1 ? `${issues[0].identifier} started` : `${started} agents started`);
  return started;
}

/** An agent that creates a ticket with the create-ticket skill; the user follows it in its workspace. */
export async function startNewTask(description: string, project: string | null) {
  const { workspace } = await client.call("workspace.create", {
    repos: [],
    no_repos: false,
    tickets: [],
    prompt: newTaskPrompt(description, project),
    background: true,
    explore: false,
  });
  leaveLinearMapFor(workspace.id);
}

/** An agent that grills the user on a project, then creates it and its first tickets in Linear. */
export async function startNewProject(idea: string) {
  const { workspace } = await client.call("workspace.create", {
    repos: [],
    no_repos: false,
    tickets: [],
    prompt: newProjectPrompt(idea),
    background: true,
    explore: false,
  });
  leaveLinearMapFor(workspace.id);
}

/**
 * Pins a project or task, or unpins it. Unpinning one of the user's own projects hides it too (it
 * would otherwise stay on Live as theirs); pinning a hidden one shows it again.
 */
export function togglePin(pin: Pin) {
  const s = getMap();
  const pinned = s.pins.some((one) => one.kind === pin.kind && one.id === pin.id);
  if (pinned && pin.kind === "project" && isMineProject(s, pin.id)) return hideProject(pin.id);
  if (!pinned && pin.kind === "project" && s.hidden.includes(pin.id)) showHidden(pin.id);
  setPins(pinned ? withoutPin(s.pins, pin.kind, pin.id) : withPin(s.pins, pin));
}

export function select(kind: "project" | "task", id: string) {
  const current = getMap().selection;
  if (current?.kind === kind && current.id === id) return;
  setMap({ selection: { kind, id } });
}

/** Starts a task the user asked to start when unblocked; says why it started. Never twice. */
export async function autoStart(project: Pick<LinearProjectSummary, "id" | "name" | "url"> | null, issue: LinearGraphIssue, text: string): Promise<boolean> {
  // Recorded first: a failure is said once, and a retry is the user's.
  setAutomation((a) => {
    const tasks = { ...a.tasks };
    delete tasks[issue.identifier];
    return { ...a, tasks, started: { ...a.started, [issue.identifier]: new Date().toISOString() } };
  });
  try {
    const parent = project ? (await ensureProjectAgent(project)).id : null;
    await startTask(issue, { parent });
    toast(text);
    return true;
  } catch (error) {
    toast(`Could not start ${issue.identifier} on its own: ${errorMessage(error)}`, "error");
    return false;
  }
}

/** "Start when unblocked" on a task. */
export function toggleAutoTask(identifier: string, project: string | null) {
  setAutomation((a) => {
    const tasks = { ...a.tasks };
    const started = { ...a.started };
    if (tasks[identifier]) delete tasks[identifier];
    else {
      tasks[identifier] = { project };
      delete started[identifier];
    }
    return { ...a, tasks, started };
  });
}

/** "Run milestone": each of its tasks starts as soon as it is ready. */
export function toggleRunMilestone(milestone: string, project: string) {
  setAutomation((a) => {
    const milestones = { ...a.milestones };
    if (milestones[milestone]) delete milestones[milestone];
    else milestones[milestone] = { project };
    return { ...a, milestones };
  });
}

/** "Project agent answers first" on a project. */
export function toggleAnswerFirst(project: string) {
  setAutomation((a) => {
    const answerFirst = { ...a.answerFirst };
    if (answerFirst[project]) delete answerFirst[project];
    else answerFirst[project] = true;
    return { ...a, answerFirst };
  });
}

/** Whether the map starts the task on its own: asked for it, or for its milestone. */
export function isAuto(issue: Pick<LinearGraphIssue, "identifier" | "milestone">): boolean {
  const { automation } = getMap();
  return automation.tasks[issue.identifier] !== undefined || (issue.milestone !== null && automation.milestones[issue.milestone] !== undefined);
}

/**
 * Reads the workspace's tickets from Linear again (tickets.md rewritten, each ticket stamped) and
 * tells its agent which ones changed.
 */
export async function briefAgent(workspace: WorkspaceInfo, changed: readonly string[]): Promise<boolean> {
  try {
    await client.call("workspace.set_tickets", { workspace: workspace.id, tickets: workspace.tickets.map((ticket) => ticket.identifier) });
    const chats = Object.values(useApp.getState().chats)
      .filter((chat) => chat.workspace_id === workspace.id && !chat.closed && chat.kind !== "design")
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const chat = chats[0];
    const names = changed.join(", ");
    if (chat) {
      await client.call("chat.send", {
        chat: chat.id,
        text: `${names} changed in Linear since you read ${changed.length === 1 ? "it" : "them"}: read .chauffeur/tickets.md again and adjust your work.`,
      });
      toast(`The agent was told: ${names} changed in Linear`);
    } else toast(`tickets.md now has ${names} as Linear says; no chat to tell`);
    return true;
  } catch (error) {
    toast(`Could not brief the agent: ${errorMessage(error)}`, "error");
    return false;
  }
}

/** A live exploration answering a task's or a project's questions (`task:ID`, `project:id`). */
export function explorationOf(key: string): WorkspaceInfo | null {
  const id = getMap().explorations[key];
  const workspace = id ? useApp.getState().workspaces[id] : undefined;
  return workspace && LIVE.has(workspace.state) ? workspace : null;
}

/** The chat an agent talks in: the workspace's oldest open coding chat. */
function mainChatOf(workspace: string) {
  return (
    Object.values(useApp.getState().chats)
      .filter((chat) => chat.workspace_id === workspace && !chat.closed && chat.kind !== "design")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null
  );
}

/** Sends a message into the agent's chat of a workspace already there. */
export async function sendTo(workspace: WorkspaceInfo, text: string, images: ImageInput[] = []): Promise<boolean> {
  const chat = mainChatOf(workspace.id);
  if (!chat) {
    toast("Its agent has no chat yet: try again once it started", "error");
    return false;
  }
  try {
    await client.call("chat.send", { chat: chat.id, text, ...(images.length ? { images } : {}) });
    return true;
  } catch (error) {
    toast(`Could not send: ${errorMessage(error)}`, "error");
    return false;
  }
}

/**
 * A read-only exploration (Core's: each repo at its base branch, no branch, no Linear change)
 * whose first message is `text`, with the task's ticket in its briefing; remembered for `key` so
 * that the next question goes to it.
 */
export async function openExploration(key: string, name: string, text: string, options: { tickets?: string[]; images?: ImageInput[]; launch?: Launch } = {}): Promise<WorkspaceInfo | null> {
  try {
    const { workspace } = await client.call("workspace.create", {
      repos: [],
      no_repos: false,
      tickets: options.tickets ?? [],
      name: `explore-${slug(name)}-${Date.now().toString(36).slice(-4)}`,
      prompt: text,
      ...(options.images?.length ? { images: options.images } : {}),
      // An exploration only reads: no permission mode to give.
      ...launchFields({ choice: options.launch?.choice }),
      background: true,
      explore: true,
    });
    setExploration(key, workspace.id);
    return workspace;
  } catch (error) {
    toast(`Could not open the exploration: ${errorMessage(error)}`, "error");
    return null;
  }
}

/**
 * A working workspace for a task whose first message is `text`, under the project's agent as Start
 * does. Continuing a task Linear says is started takes its Linear branch: the daemon resumes a branch
 * that exists here or on origin as it is, and creates it from the base branch otherwise.
 */
export async function startTaskWith(
  issue: LinearGraphIssue,
  project: Pick<LinearProjectSummary, "id" | "name" | "url"> | null,
  text: string,
  options: { resume?: boolean; images?: ImageInput[]; launch?: Launch } = {},
): Promise<WorkspaceInfo | null> {
  try {
    const parent = project ? (await ensureProjectAgent(project)).id : null;
    const { workspace } = await client.call("workspace.create", {
      repos: [],
      no_repos: false,
      tickets: [issue.identifier],
      ...(parent ? { parent } : {}),
      ...(options.resume && issue.branch_name ? { branch: issue.branch_name } : {}),
      ...launchFields(options.launch),
      prompt: text,
      ...(options.images?.length ? { images: options.images } : {}),
      background: true,
      explore: false,
    });
    return workspace;
  } catch (error) {
    toast(`Could not start ${issue.identifier}: ${errorMessage(error)}`, "error");
    return null;
  }
}
