// A stuck agent: working a long time without its Board moving, running the same failing command
// again and again, or with its context nearly full. The map only says so, with why; nothing is sent
// without the user's click. Pure: the watcher and the sessions of working tasks feed it.

/** Working this long without a Board step done: stuck. */
export const STUCK_WORKING_MINUTES = 20;
/** The same command failing this many times in a row: stuck. */
export const STUCK_REPEATED_FAILURES = 3;
/** The context window this full, in percent: stuck. */
export const STUCK_CONTEXT_PERCENT = 90;

const MINUTE = 60_000;

/** When a workspace's agent started working, and when its Board last moved, as the map saw it. */
export type Timing = { workingSince: number | null; progressAt: number; progress: string };

/** The workspace's timing after a new reading: working since when, Board moved when. */
export function nextTiming(previous: Timing | undefined, working: boolean, progress: string, now: number): Timing {
  return {
    workingSince: working ? (previous?.workingSince ?? now) : null,
    progressAt: !previous || previous.progress !== progress ? now : previous.progressAt,
    progress,
  };
}

/** "No Board progress for 24 min" once the agent worked that long without a step done. */
export function progressReason(timing: Timing | undefined, now: number): string | null {
  if (!timing || timing.workingSince === null) return null;
  const minutes = Math.floor((now - Math.max(timing.workingSince, timing.progressAt)) / MINUTE);
  return minutes >= STUCK_WORKING_MINUTES ? `No Board progress for ${minutes} min` : null;
}

/** A finished tool call, as the session shows it. */
export type ToolRun = { name: string; command: string; failed: boolean };

/** A tool call runs a shell command: Claude Code's Bash, Codex's and Vibe's own. */
export function isCommand(name: string): boolean {
  return /bash|shell|exec|command|terminal/i.test(name);
}

function shown(command: string): string {
  const line = command.trim().split("\n")[0] ?? "";
  return line.length > 48 ? `${line.slice(0, 47)}…` : line;
}

/**
 * "`bun test` failed 3 times": the last commands run (oldest first) end with the same command
 * failing that many times in a row. Other tools between them do not break the run.
 */
export function repeatedFailureReason(runs: readonly ToolRun[]): string | null {
  const commands = runs.filter((run) => isCommand(run.name) && run.command.trim() !== "");
  const last = commands.at(-1);
  if (!last?.failed) return null;
  let count = 0;
  for (let i = commands.length - 1; i >= 0; i -= 1) {
    const run = commands[i];
    if (!run.failed || run.command.trim() !== last.command.trim()) break;
    count += 1;
  }
  return count >= STUCK_REPEATED_FAILURES ? `\`${shown(last.command)}\` failed ${count} times` : null;
}

/** "Context 93 % full" past the threshold. */
export function contextReason(percent: number | null | undefined): string | null {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return null;
  return percent >= STUCK_CONTEXT_PERCENT ? `Context ${Math.round(percent)} % full` : null;
}

/** What "Nudge" sends the agent. */
export function nudgeMessage(reasons: readonly string[]): string {
  return `You seem stuck (${reasons.join("; ")}). Step back: say in two lines what blocks you, then change approach; if you need a decision from me, ask it.`;
}

/** What "Ask the project agent" sends the project's agent. */
export function askProjectAgentMessage(task: { identifier: string; title: string }, reasons: readonly string[], lastReply: string | null): string {
  const reply = lastReply?.trim() ? lastReply.trim().slice(0, 1500) : "(none yet)";
  return [
    `The agent of ${task.identifier} (${task.title}) seems stuck: ${reasons.join("; ")}.`,
    `Its last message:\n> ${reply.split("\n").join("\n> ")}`,
    `From what you know of the project, suggest a way out it should take. Write it as a short message I can pass on to that agent as is.`,
  ].join("\n\n");
}

// ——— A working agent's session, as the app keeps it ———

/** The recent tool calls a probe looks at. */
const RECENT = 40;

type SessionItem = {
  kind?: string;
  depth?: number;
  name?: string;
  summary?: string;
  input?: unknown;
  result?: { isError?: boolean } | null;
  text?: string;
  streaming?: boolean;
  parentToolUseId?: string | null;
};
export type SessionView = { items: SessionItem[]; working?: boolean; context?: { usage?: { percent?: number } } | null };

function commandOf(item: SessionItem): string {
  const input = item.input as { command?: unknown; cmd?: unknown } | null | undefined;
  const command = input?.command ?? input?.cmd;
  if (typeof command === "string") return command;
  if (Array.isArray(command)) return command.join(" ");
  return item.summary ?? "";
}

/** What a session says of its working agent: the reasons it seems stuck, and its last reply. */
export function readSession(chats: Readonly<Record<string, SessionView>>): { reasons: string[]; lastReply: string | null } {
  const reasons = new Set<string>();
  let lastReply: string | null = null;
  for (const chat of Object.values(chats)) {
    if (!chat.working) continue;
    const runs: ToolRun[] = chat.items
      .filter((item) => item.kind === "tool" && (item.depth ?? 0) === 0 && item.result)
      .slice(-RECENT)
      .map((item) => ({ name: item.name ?? "", command: commandOf(item), failed: item.result?.isError === true }));
    const repeated = repeatedFailureReason(runs);
    if (repeated) reasons.add(repeated);
    const context = contextReason(chat.context?.usage?.percent);
    if (context) reasons.add(context);
    const reply = [...chat.items].reverse().find((item) => item.kind === "assistant" && !item.parentToolUseId && !item.streaming && item.text);
    if (reply?.text) lastReply = reply.text;
  }
  return { reasons: [...reasons], lastReply };
}
