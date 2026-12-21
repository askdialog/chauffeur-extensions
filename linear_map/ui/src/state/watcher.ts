// What the map does while the app is open, whether its view shows or not: it starts the tasks the
// user asked to start once unblocked, hands the task agents' questions to their project's agent
// when asked to, reads a project's tree again as soon as one of its tasks changes in Core, follows
// the files each agent changes and tells the agents sharing a merged task's files to rebase, sends
// failing CI and requested changes back to the agent, and times each agent's work.
// Started once, from the extension's registration; it stops with the app.

import type { ChatInfo, EventEnvelope, LinearGraphIssue, Question, WorkspaceInfo } from "@chauffeur/protocol";
import { errorMessage, type Subscription } from "@chauffeur/core/lib/rpc";
import { client, toast, useApp } from "@chauffeur/core/state/app";
import { candidates, startedText } from "../lib/automation";
import { decide, forwardMessage, parseVerdicts } from "../lib/answers";
import { changedKeys, debounceKeys, signature } from "../lib/live";
import { agentChats, blockedBy, workspaceOf } from "../lib/status";
import { autoStart, projectAgentOf } from "./actions";
import { followupTick, updateTiming } from "./agents";
import { rebaseAfterMerge, refreshFiles } from "./conflicts";
import { getMap, loadGraph, loadPrs, refreshLive, setEscalation, startMap } from "./map";

const TICK = 30_000;
/** A tree older than this is read again before deciding what to start. */
const FRESH = 60_000;
/** Starts at most this many agents per tick. */
const STARTS_PER_TICK = 3;

let running = false;

export function startWatcher() {
  if (running) return;
  running = true;
  void startMap().then(() => {
    setTimeout(() => void tick(), 3000);
    setInterval(() => void tick(), TICK);
  });
  useApp.subscribe(onApp);
  window.addEventListener("focus", () => {
    if (!getMap().ready) return;
    void refreshLive();
    void loadPrs();
  });
}

// ——— A project's tree read again when its tasks change in Core ———

let lastWorkspaces: unknown = null;
let lastChats: unknown = null;
let signatures = new Map<string, string>();

const readAgain = debounceKeys((projects) => {
  for (const project of projects) void loadGraph(project);
  void loadPrs();
}, 2000);

const answerSoon = debounceKeys(() => void answerTick(), 1000);

const filesSoon = debounceKeys(() => void refreshFiles(), 3000);

function onApp(state: ReturnType<typeof useApp.getState>) {
  if (state.workspaces === lastWorkspaces && state.chats === lastChats) return;
  lastWorkspaces = state.workspaces;
  lastChats = state.chats;
  if (!getMap().ready) return;
  const workspaces = Object.values(state.workspaces);
  const chats = Object.values(state.chats);
  updateTiming(workspaces, chats);
  const { graphs, prs } = getMap();
  const next = new Map<string, string>();
  for (const [project, cached] of Object.entries(graphs)) {
    const parts: string[] = [];
    for (const issue of cached.data.issues) {
      const workspace = workspaceOf(issue.identifier, workspaces);
      if (workspace) parts.push(`${issue.identifier}=${signature(workspace, chats, prs[workspace.id])}`);
    }
    next.set(project, parts.join(";"));
  }
  const changed = changedKeys(signatures, next).filter((project) => signatures.has(project) && next.has(project));
  signatures = next;
  if (changed.length > 0) {
    readAgain(changed);
    filesSoon(["files"]);
  }
  answerSoon(["answers"]);
}

// ——— Starting what was waiting ———

async function tick() {
  const map = getMap();
  if (!map.ready) return;
  await startUnblocked();
  await answerTick();
  await rebaseAfterMerge();
  await followupTick();
  await refreshFiles();
}

let starting = false;

async function startUnblocked() {
  const { automation } = getMap();
  const projects = new Set<string>();
  for (const entry of Object.values(automation.tasks)) if (entry.project) projects.add(entry.project);
  for (const entry of Object.values(automation.milestones)) projects.add(entry.project);
  const lone = Object.entries(automation.tasks).flatMap(([identifier, entry]) => (entry.project ? [] : [identifier]));
  if ((projects.size === 0 && lone.length === 0) || starting) return;
  starting = true;
  try {
    const now = Date.now();
    await Promise.all([
      ...[...projects].map((project) => {
        const cached = getMap().graphs[project];
        return !cached || now - Date.parse(cached.readAt) > FRESH ? loadGraph(project) : Promise.resolve();
      }),
      loadPrs(),
    ]);
    const issues = new Map<string, LinearGraphIssue>();
    for (const project of projects) for (const issue of getMap().graphs[project]?.data.issues ?? []) issues.set(issue.identifier, issue);
    if (lone.length > 0) {
      try {
        const read = await client.call("linear.issues", { identifiers: lone.slice(0, 50) });
        for (const issue of read.issues) issues.set(issue.identifier, issue);
      } catch {
        /* Linear does not answer: the next tick tries again. */
      }
    }
    const workspaces = Object.values(useApp.getState().workspaces);
    const found = candidates({
      automation: getMap().automation,
      issues,
      blockers: blockedBy([...issues.values()]),
      workspaceOf: (identifier) => workspaceOf(identifier, workspaces),
      prs: getMap().prs,
    });
    for (const candidate of found.slice(0, STARTS_PER_TICK)) {
      const project = candidate.project ? (getMap().graphs[candidate.project]?.data.project ?? null) : null;
      await autoStart(project, candidate.issue, startedText(candidate));
    }
  } finally {
    starting = false;
  }
}

// ——— The project agent answers first ———

type Pending = { chat: string; questions: Question[] };

/** A workspace's events, for its questions still open and its chats' replies and turns. */
class Follower {
  readonly pending = new Map<string, Pending>();
  /** The last top-level reply of each chat, with its seq. */
  readonly replies = new Map<string, { text: string; seq: number }>();
  /** The seq of each chat's last finished turn. */
  readonly turns = new Map<string, number>();
  replayed = false;
  lastSeq = 0;
  private subscription: Subscription;

  constructor(readonly workspace: string) {
    this.subscription = client.subscribe(
      { all: false, registry: false, workspaces: [workspace], chats: [], ephemeral: false, after_seq: 0, replay: { part: "tail", per_chat: 80 } },
      (envelope) => this.on(envelope),
    );
  }

  private on(envelope: EventEnvelope) {
    if (envelope.seq !== null) this.lastSeq = Math.max(this.lastSeq, envelope.seq);
    const event = envelope.event;
    if (event.scope === "workspace" && event.event.type === "replayed") {
      this.replayed = true;
      answerSoon(["answers"]);
      return;
    }
    if (event.scope !== "chat") return;
    const chat = event.chat_id;
    const inner = event.event;
    if (inner.type === "question") this.pending.set(inner.request_id, { chat, questions: inner.questions });
    else if (inner.type === "request_resolved") this.pending.delete(inner.request_id);
    else if (inner.type === "assistant_text" && inner.parent_tool_use_id === null && envelope.seq !== null)
      this.replies.set(chat, { text: inner.text, seq: envelope.seq });
    else if (inner.type === "turn_ended" && envelope.seq !== null) {
      this.turns.set(chat, envelope.seq);
      if (this.replayed) answerSoon(["answers"]);
    }
  }

  close() {
    this.subscription.close();
  }
}

const followers = new Map<string, Follower>();

function follow(workspace: string): Follower {
  let follower = followers.get(workspace);
  if (!follower) {
    follower = new Follower(workspace);
    followers.set(workspace, follower);
  }
  return follower;
}

/** A question handed to a project's agent, waiting for its verdict. */
type Asked = { request: string; identifier: string; taskWorkspace: string; taskChat: string; questions: Question[]; agentChat: string; after: number };

/** One question at a time per project agent, by its workspace. */
const asked = new Map<string, Asked>();
/** Requests handed over or decided: never twice. */
const handled = new Set<string>();

let answering = false;

async function answerTick() {
  if (answering || !getMap().ready) return;
  answering = true;
  try {
    const { automation, graphs } = getMap();
    const { workspaces, chats } = useApp.getState();
    const allChats = Object.values(chats);
    const needed = new Set<string>();
    for (const project of Object.keys(automation.answerFirst)) {
      const agent = projectAgentOf(project);
      if (!agent) continue;
      const agentChat = mainChat(agent.id, allChats);
      if (!agentChat) continue;
      needed.add(agent.id);
      const agentFollower = follow(agent.id);
      const children = Object.values(workspaces).filter((w) => w.parent_id === agent.id && w.state === "ready");
      for (const child of children) if (agentChats(child.id, allChats).some((c) => c.status === "needs_input")) needed.add(child.id);
      for (const child of children) if (needed.has(child.id)) follow(child.id);

      const waiting = asked.get(agent.id);
      if (waiting) {
        await settle(agent.id, waiting, agentFollower, agentChat);
        continue;
      }
      if (!agentFollower.replayed || agentChat.status !== "idle") continue;
      const next = nextQuestion(children, graphs[project]?.data.issues ?? []);
      if (!next) continue;
      handled.add(next.request);
      try {
        await client.call("chat.send", { chat: agentChat.id, text: forwardMessage({ identifier: next.identifier, title: next.title }, next.questions) });
        asked.set(agent.id, { ...next, agentChat: agentChat.id, after: agentFollower.lastSeq });
      } catch (error) {
        setEscalation(next.identifier, `could not reach the project agent: ${errorMessage(error)}`);
      }
    }
    for (const [workspace, follower] of followers) {
      if (needed.has(workspace) || [...asked.values()].some((a) => a.taskWorkspace === workspace)) continue;
      follower.close();
      followers.delete(workspace);
    }
  } finally {
    answering = false;
  }
}

/** The workspace's oldest open coding chat: the one its agent talks in. */
function mainChat(workspace: string, chats: readonly ChatInfo[]): ChatInfo | null {
  return agentChats(workspace, chats).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
}

function nextQuestion(children: readonly WorkspaceInfo[], issues: readonly LinearGraphIssue[]) {
  for (const child of children) {
    const follower = followers.get(child.id);
    if (!follower?.replayed) continue;
    for (const [request, pending] of follower.pending) {
      if (handled.has(request)) continue;
      const identifier = child.tickets[0]?.identifier ?? child.slug;
      const title = issues.find((issue) => issue.identifier === identifier)?.title ?? child.tickets[0]?.title ?? child.title ?? child.slug;
      return { request, identifier, title, taskWorkspace: child.id, taskChat: pending.chat, questions: pending.questions };
    }
  }
  return null;
}

/** Once the project agent's turn after the question ended: answers the task, or leaves it to the user. */
async function settle(agentWorkspace: string, waiting: Asked, agent: Follower, agentChat: ChatInfo) {
  const turn = agent.turns.get(waiting.agentChat) ?? 0;
  if (turn <= waiting.after || agentChat.status === "working" || agentChat.status === "starting") return;
  asked.delete(agentWorkspace);
  const reply = agent.replies.get(waiting.agentChat);
  const text = reply && reply.seq > waiting.after ? reply.text : "";
  const verdict = decide(waiting.identifier, waiting.questions, parseVerdicts(text));
  const task = followers.get(waiting.taskWorkspace);
  // The user answered meanwhile: nothing to do.
  if (!task?.pending.has(waiting.request)) return setEscalation(waiting.identifier, null);
  if ("escalate" in verdict) return setEscalation(waiting.identifier, verdict.escalate);
  try {
    await client.call("chat.respond", { chat: waiting.taskChat, request_id: waiting.request, response: { type: "answer", answers: verdict.answers } });
    setEscalation(waiting.identifier, null);
    toast(`The project agent answered ${waiting.identifier}`);
  } catch (error) {
    setEscalation(waiting.identifier, `its answer could not be given: ${errorMessage(error)}`);
  }
}
