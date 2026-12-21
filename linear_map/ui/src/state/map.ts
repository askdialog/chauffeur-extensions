// The Linear Map's state: what the engine keeps (pins, project agents, display, the tickets last
// read) and what is read from Linear and Core while the map is open. One store for the views, read
// with `useMap(selector)`; Core's own store (`useApp`) keeps the workspaces and chats.

import type { Board, JsonValue, LinearGraphIssue, LinearProjectGraph, LinearProjectSummary, PrInfo } from "@chauffeur/protocol";
import { useSyncExternalStore } from "react";
import type { ExtensionHost } from "@chauffeur/core/extensions/sdk";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client } from "@chauffeur/core/state/app";
import { type Automation, NO_AUTOMATION, readAutomation } from "../lib/automation";
import { readWindow, type TimeWindow, type Viewer } from "../lib/bubbles";
import { type ConflictSettings, DEFAULT_CONFLICTS, readConflicts } from "../lib/conflicts";
import { DEFAULT_FOLLOWUPS, type FollowupSettings, readFollowups } from "../lib/followups";
import { type LinearFailure, linearFailure } from "../lib/linearErrors";
import { livePins, readHidden, withHidden, withoutHidden } from "../lib/mine";
import { type Pin, readPins, withoutPin } from "../lib/pins";
import type { Timing } from "../lib/stuck";

export type Selection = { kind: "project" | "task"; id: string } | null;
export type Mode = "overview" | "multitasks" | "bubbles";
export type Tab = "live" | "tasks";

export type Cached<T> = { data: T; readAt: string };

export type MapState = {
  ready: boolean;
  tab: Tab;
  mode: Mode;
  preview: boolean;
  zoom: number;
  pins: Pin[];
  /** The user's own projects (`linear.projects {mine}`), as last read. */
  mine: Cached<LinearProjectSummary[]> | null;
  /** The user's projects hidden from Live. */
  hidden: string[];
  /** What Live shows: the pins, then the user's projects neither pinned nor hidden. */
  live: Pin[];
  /** The read-only exploration answering questions on a task or a project (`task:ID`, `project:id`), by workspace id. */
  explorations: Record<string, string>;
  /** The task whose menu is open, where. */
  menu: { identifier: string; x: number; y: number } | null;
  /** The workspace of each project's agent, by project id. */
  projectAgents: Record<string, string>;
  selection: Selection;
  /** The project columns enlarged in Multitasks. */
  enlarged: string | null;
  projects: Cached<LinearProjectSummary[]> | null;
  graphs: Record<string, Cached<LinearProjectGraph>>;
  loading: Record<string, boolean>;
  /** Pinned tasks without a project, by identifier. */
  tasks: Record<string, LinearGraphIssue>;
  /** The user's open issues without a project, for Tasks. */
  lone: LinearGraphIssue[];
  /** Linear's last failure; null once a read succeeded again. */
  failure: LinearFailure | null;
  prs: Record<string, PrInfo[]>;
  boards: Record<string, Board>;
  /** What the map does on its own: auto-starts, the project agents answering first. */
  automation: Automation;
  /** Why a project agent left a task's question to the user, by task. */
  escalations: Record<string, string>;
  /** The agent and model the map starts agents with (`agent:model`); null: the user's default. */
  startModel: string | null;
  /**
   * Each task's changed files (`repo/path`), by identifier, as its workspace's diff last said;
   * kept once its PRs merged, for the agents sharing them to rebase.
   */
  files: Record<string, ChangedFiles>;
  /** Rebasing after a merge, and who was told already. */
  conflicts: ConflictSettings;
  /** Overview highlights each milestone's critical path. */
  critical: boolean;
  /** Failing CI and requested changes sent to the agent, and which were told. */
  followups: FollowupSettings;
  /** When each workspace's agent started working and its Board last moved, as the map saw it. */
  timing: Record<string, Timing>;
  /** Why a working task's session says it is stuck, and its agent's last reply, by task. */
  sessionStuck: Record<string, SessionStuck>;
  /** Bubbles: the time window shown, and the person picked (their key), if any. */
  window: TimeWindow;
  person: string | null;
  /** The "need you" queue is open: Bubbles fades everything but the waiting tasks. */
  needsOpen: boolean;
  /** The Linear user shown as "You"; null until known. */
  viewer: Viewer | null;
  /** The issues of the user's teams in no project (`linear.lone_issues`). */
  teamLone: LinearGraphIssue[];
  /** Where the user put bubbles, by node id: their offset from what they rest on. */
  bubblesLayout: Record<string, { x: number; y: number }>;
  /** Workspaces started from a repo's "New task" menu that have no ticket yet. */
  newTasks: NewTask[];
};

export type NewTask = { workspace: string; project: string | null; repo: string };

export type SessionStuck = { reasons: string[]; lastReply: string | null };

export type ChangedFiles = { workspace: string; files: string[]; readAt: number; merged: boolean };

let state: MapState = {
  ready: false,
  tab: "live",
  mode: "overview",
  preview: true,
  zoom: 1,
  pins: [],
  mine: null,
  hidden: [],
  live: [],
  explorations: {},
  menu: null,
  projectAgents: {},
  selection: null,
  enlarged: null,
  projects: null,
  graphs: {},
  loading: {},
  tasks: {},
  lone: [],
  failure: null,
  prs: {},
  boards: {},
  automation: NO_AUTOMATION,
  escalations: {},
  startModel: null,
  files: {},
  conflicts: DEFAULT_CONFLICTS,
  critical: false,
  followups: DEFAULT_FOLLOWUPS,
  timing: {},
  sessionStuck: {},
  window: "cycle",
  person: null,
  needsOpen: false,
  viewer: null,
  teamLone: [],
  bubblesLayout: {},
  newTasks: [],
};

const listeners = new Set<() => void>();

export function getMap(): MapState {
  return state;
}

export function setMap(change: Partial<MapState> | ((previous: MapState) => Partial<MapState>)) {
  const next = typeof change === "function" ? change(state) : change;
  state = { ...state, ...next };
  if ("pins" in next || "mine" in next || "hidden" in next) state = { ...state, live: livePins(state.pins, state.mine?.data ?? null, state.hidden) };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMap<T>(selector: (state: MapState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

// ——— The engine: what the map keeps between sessions ———

let host: ExtensionHost | null = null;

export function setHost(value: ExtensionHost) {
  host = value;
}

async function engineGet(key: string): Promise<unknown> {
  if (!host) return null;
  try {
    return await host.call("linear_map.get", { key });
  } catch {
    return null;
  }
}

function engineSet(key: string, value: unknown) {
  if (!host) return;
  host.call("linear_map.set", { key, value: (value ?? null) as JsonValue }).catch(() => {
    /* Kept in memory for this session; the engine says why it refused in its log. */
  });
}

let started: Promise<void> | null = null;

/** Reads what the engine keeps, once per app session. */
export function startMap(): Promise<void> {
  started ??= (async () => {
    const [pins, agents, display, projects, automation, startModel, conflicts, followups, viewer, layout, newTasks, mine, hidden, explorations] = await Promise.all([
      engineGet("pins"),
      engineGet("project_agents"),
      engineGet("display"),
      engineGet("cache:projects"),
      engineGet("automation"),
      engineGet("start_model"),
      engineGet("conflicts"),
      engineGet("followups"),
      engineGet("viewer"),
      engineGet("bubbles_layout"),
      engineGet("bubbles_new"),
      engineGet("cache:mine"),
      engineGet("hidden"),
      engineGet("explorations"),
    ]);
    const shown = (display ?? {}) as { preview?: unknown; mode?: unknown; critical?: unknown; window?: unknown };
    const pinList = readPins(pins);
    const mineList = (mine as Cached<LinearProjectSummary[]> | null)?.data ? (mine as Cached<LinearProjectSummary[]>) : null;
    const hiddenList = readHidden(hidden);
    const graphs: Record<string, Cached<LinearProjectGraph>> = {};
    await Promise.all(
      livePins(pinList, mineList?.data ?? null, hiddenList)
        .filter((pin) => pin.kind === "project")
        .map(async (pin) => {
          const cached = (await engineGet(`cache:project:${pin.id}`)) as Cached<LinearProjectGraph> | null;
          if (cached?.data?.project) graphs[pin.id] = cached;
        }),
    );
    setMap({
      ready: true,
      pins: pinList,
      mine: mineList,
      hidden: hiddenList,
      explorations: explorations && typeof explorations === "object" ? (explorations as Record<string, string>) : {},
      projectAgents: agents && typeof agents === "object" ? (agents as Record<string, string>) : {},
      preview: shown.preview !== false,
      mode: shown.mode === "multitasks" || shown.mode === "bubbles" ? shown.mode : "overview",
      window: readWindow(shown.window),
      viewer: readViewer(viewer),
      bubblesLayout: layout && typeof layout === "object" ? (layout as Record<string, { x: number; y: number }>) : {},
      newTasks: Array.isArray(newTasks) ? (newTasks as NewTask[]).filter((one) => one && typeof one.workspace === "string") : [],
      projects: (projects as Cached<LinearProjectSummary[]> | null)?.data ? (projects as Cached<LinearProjectSummary[]>) : null,
      graphs,
      automation: readAutomation(automation),
      startModel: typeof startModel === "string" && startModel ? startModel : null,
      conflicts: readConflicts(conflicts),
      followups: readFollowups(followups),
      critical: shown.critical === true,
    });
  })();
  return started;
}

export function setPins(pins: Pin[]) {
  setMap({ pins });
  engineSet("pins", pins);
}

/** Hides one of the user's projects from Live (unpinning it if pinned). */
export function hideProject(id: string) {
  const hidden = withHidden(state.hidden, id);
  const pins = withoutPin(state.pins, "project", id);
  setMap({ hidden, pins });
  engineSet("hidden", hidden);
  engineSet("pins", pins);
}

/** Shows a hidden project again; without an id, every hidden one. */
export function showHidden(id?: string) {
  const hidden = id ? withoutHidden(state.hidden, id) : [];
  setMap({ hidden });
  engineSet("hidden", hidden.length > 0 ? hidden : null);
}

/** Whether a project is one of the user's own (shown without a pin). */
export function isMineProject(s: MapState, id: string): boolean {
  return !!s.mine?.data.some((project) => project.id === id);
}

/** Remembers the exploration answering a task's or a project's questions (null forgets it). */
export function setExploration(key: string, workspace: string | null) {
  const explorations = { ...state.explorations };
  if (workspace) explorations[key] = workspace;
  else delete explorations[key];
  setMap({ explorations });
  engineSet("explorations", Object.keys(explorations).length > 0 ? explorations : null);
}

export function openTaskMenu(identifier: string, x: number, y: number) {
  setMap({ menu: { identifier, x, y } });
}

export function closeTaskMenu() {
  if (state.menu) setMap({ menu: null });
}

export function setProjectAgent(project: string, workspace: string) {
  const projectAgents = { ...state.projectAgents, [project]: workspace };
  setMap({ projectAgents });
  engineSet("project_agents", projectAgents);
}

export function setAutomation(change: (previous: Automation) => Automation) {
  const automation = change(state.automation);
  setMap({ automation });
  engineSet("automation", automation);
}

export function setStartModel(value: string | null) {
  setMap({ startModel: value });
  engineSet("start_model", value);
}

export function setEscalation(identifier: string, why: string | null) {
  setMap((s) => {
    const escalations = { ...s.escalations };
    if (why) escalations[identifier] = why;
    else delete escalations[identifier];
    return { escalations };
  });
}

export function setDisplay(change: { mode?: Mode; preview?: boolean; critical?: boolean; window?: TimeWindow }) {
  setMap(change);
  engineSet("display", { mode: state.mode, preview: state.preview, critical: state.critical, window: state.window });
}

function readViewer(value: unknown): Viewer | null {
  const v = value as Viewer | null;
  return v && typeof v.name === "string" ? { id: typeof v.id === "string" ? v.id : null, name: v.name, avatar: typeof v.avatar === "string" ? v.avatar : null } : null;
}

/** Keeps where the user put bubbles; null forgets them all (Tidy). */
export function setBubblesLayout(layout: Record<string, { x: number; y: number }> | null) {
  setMap({ bubblesLayout: layout ?? {} });
  engineSet("bubbles_layout", layout && Object.keys(layout).length > 0 ? layout : null);
}

export function setNewTasks(newTasks: NewTask[]) {
  setMap({ newTasks });
  engineSet("bubbles_new", newTasks.length > 0 ? newTasks : null);
}

/** Who "You" is in Linear: the user whose key Chauffeur uses (`linear.viewer`), kept by the engine. */
export async function loadViewer(): Promise<void> {
  try {
    const user = await client.call("linear.viewer", {});
    const viewer: Viewer = { id: user.id, name: user.name, avatar: user.avatar_url };
    setMap({ viewer });
    engineSet("viewer", viewer);
  } catch {
    /* "You" stays unknown until Linear answers: the map then says what it can. */
  }
}

/** The team's tasks in no project, open or completed this week: Bubbles hangs them from people. */
export async function loadTeamLone(): Promise<void> {
  try {
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const { issues } = await client.call("linear.lone_issues", { completed_since: since });
    setMap({ teamLone: issues, failure: null });
  } catch (error) {
    failed(error);
  }
}

export function setConflicts(change: (previous: ConflictSettings) => ConflictSettings) {
  const conflicts = change(state.conflicts);
  setMap({ conflicts });
  engineSet("conflicts", conflicts);
}

export function setFollowups(change: (previous: FollowupSettings) => FollowupSettings) {
  const followups = change(state.followups);
  setMap({ followups });
  engineSet("followups", followups);
}

export function setSessionStuck(identifier: string, value: SessionStuck | null) {
  const known = state.sessionStuck[identifier];
  if (!value && !known) return;
  if (value && known && known.lastReply === value.lastReply && known.reasons.join("|") === value.reasons.join("|")) return;
  setMap((s) => {
    const sessionStuck = { ...s.sessionStuck };
    if (value) sessionStuck[identifier] = value;
    else delete sessionStuck[identifier];
    return { sessionStuck };
  });
}

export function setChangedFiles(identifier: string, files: ChangedFiles) {
  setMap((s) => ({ files: { ...s.files, [identifier]: files } }));
}

// ——— Linear ———

function failed(error: unknown) {
  setMap({ failure: linearFailure(errorMessage(error)) });
}

function now(): string {
  return new Date().toISOString();
}

export async function loadProjects(query?: string): Promise<void> {
  setMap((s) => ({ loading: { ...s.loading, projects: true } }));
  try {
    const { projects } = await client.call("linear.projects", query ? { query } : {});
    const cached = { data: projects, readAt: now() };
    setMap({ projects: cached, failure: null });
    if (!query) engineSet("cache:projects", cached);
  } catch (error) {
    failed(error);
  } finally {
    setMap((s) => ({ loading: { ...s.loading, projects: false } }));
  }
}

/** The user's own projects: those they lead, belong to, or have an issue assigned in. */
export async function loadMine(): Promise<void> {
  try {
    const { projects } = await client.call("linear.projects", { mine: true });
    const cached = { data: projects, readAt: now() };
    setMap({ mine: cached, failure: null });
    engineSet("cache:mine", cached);
  } catch (error) {
    failed(error);
  }
}

export async function loadGraph(project: string): Promise<void> {
  if (state.loading[project]) return;
  setMap((s) => ({ loading: { ...s.loading, [project]: true } }));
  try {
    const graph = await client.call("linear.project", { project });
    const cached = { data: graph, readAt: now() };
    setMap((s) => ({ graphs: { ...s.graphs, [project]: cached }, failure: null }));
    if (state.live.some((pin) => pin.kind === "project" && pin.id === project)) engineSet(`cache:project:${project}`, cached);
  } catch (error) {
    failed(error);
  } finally {
    setMap((s) => ({ loading: { ...s.loading, [project]: false } }));
  }
}

export async function loadPinnedTasks(): Promise<void> {
  const identifiers = state.pins.filter((pin) => pin.kind === "task").map((pin) => pin.id);
  if (identifiers.length === 0) return;
  try {
    const { issues } = await client.call("linear.issues", { identifiers: identifiers.slice(0, 50) });
    setMap({ tasks: Object.fromEntries(issues.map((issue) => [issue.identifier, issue])), failure: null });
  } catch (error) {
    failed(error);
  }
}

/** The user's open issues that belong to no project: each can be pinned on its own. */
export async function loadLoneTasks(): Promise<void> {
  try {
    const { issues } = await client.call("linear.search", { mine: true, limit: 50 });
    const identifiers = issues.map((issue) => issue.identifier);
    if (identifiers.length === 0) return setMap({ lone: [] });
    const graph = await client.call("linear.issues", { identifiers });
    setMap({ lone: graph.issues.filter((issue) => !issue.project), failure: null });
  } catch (error) {
    failed(error);
  }
}

/** Every Linear read the Live view needs: the trees of the projects it shows and the pinned tasks. */
export async function refreshLive(): Promise<void> {
  await Promise.all([
    ...state.live.filter((pin) => pin.kind === "project").map((pin) => loadGraph(pin.id)),
    loadPinnedTasks(),
  ]);
}

// ——— Core: PRs and Boards ———

export async function loadPrs(): Promise<void> {
  try {
    const { workspaces } = await client.call("pr.overview", {});
    setMap({ prs: Object.fromEntries(workspaces.map((w) => [w.workspace, w.prs])) });
  } catch {
    /* The tasks show without their PR until the next read. */
  }
}

export async function loadBoard(workspace: string): Promise<void> {
  try {
    const board = await client.call("board.get", { workspace });
    setMap((s) => ({ boards: { ...s.boards, [workspace]: board } }));
  } catch {
    /* A Board that cannot be read shows as none. */
  }
}

/** The issue of any graph or pinned task, by identifier. */
export function issueOf(s: MapState, identifier: string): LinearGraphIssue | undefined {
  if (s.tasks[identifier]) return s.tasks[identifier];
  for (const cached of Object.values(s.graphs)) {
    const issue = cached.data.issues.find((one) => one.identifier === identifier);
    if (issue) return issue;
  }
  return undefined;
}
