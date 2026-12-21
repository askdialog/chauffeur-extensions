// Bubbles' cards, over the stage: a ready task's Start, a colleague's task read from Linear, and the
// menu of a project's +. Each stands beside the point it was opened from.

import type { LinearProjectSummary, PrInfo } from "@chauffeur/protocol";
import { ArrowRight, ArrowUpRight, Bot, Box, CornerDownRight, FolderGit2, GitBranch, GitPullRequest, ListChecks, Milestone, MessagesSquare, Play, Plus, User } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button, cx } from "@chauffeur/core/components/ui";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { toast } from "@chauffeur/core/state/app";
import { prItems, prSummary } from "../lib/prs";
import { PRIORITY_LABEL, STATUS_WORD } from "../lib/status";
import { startTasks } from "../state/actions";
import type { Task } from "../state/tasks";
import { StatusMark, TONE } from "./TaskBlock";
import { TaskLinks } from "./TaskLinks";

/** A card beside a point of the stage, kept inside it. */
function Floating({ at, width, stage, children, testid }: { at: { x: number; y: number }; width: number; stage: { w: number; h: number }; children: ReactNode; testid?: string }) {
  const left = at.x + 16 + width > stage.w ? Math.max(8, at.x - 16 - width) : at.x + 16;
  const top = Math.max(52, Math.min(at.y - 40, stage.h - 300));
  return (
    <div
      className="absolute z-30 rounded-lg border border-line-strong bg-panel p-3 text-[12px] shadow-[0_18px_48px_rgba(0,0,0,.6)]"
      style={{ left, top, width }}
      onPointerDown={(event) => event.stopPropagation()}
      data-no-drag
      data-testid={testid}
    >
      {children}
    </div>
  );
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2 text-[11.5px] leading-[18px] text-muted">
      <span className="mt-[3.5px] shrink-0 text-faint">{icon}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

/** "Open in Linear", as a link the app opens in the browser. */
function OpenInLinear({ url, ghost = false }: { url: string; ghost?: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={cx("inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px]", ghost ? "text-muted hover:bg-hover hover:text-fg" : "border border-line bg-bg text-fg hover:bg-hover")}
    >
      <ArrowUpRight size={11} /> Open in Linear
    </a>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a card says of a task's place: its milestone, what it waits for, and who waits for it. */
type Context = { milestone: string | null; after: string[]; waiting: number };

function Head({ task, project, children }: { task: Task; project: string | null; children: ReactNode }) {
  return (
    <>
      <div className="flex items-center gap-1.5 text-[11.5px]">
        {children}
        <span className="ml-auto font-mono text-[11px] text-muted">{task.issue.identifier}</span>
      </div>
      <div className="mt-1.5 text-[12.5px] leading-[18px] font-medium text-fg">{task.issue.title}</div>
      <div className="mt-0.5 text-[11px] text-faint">{project ?? "No project"}</div>
    </>
  );
}

function Lines({ context, who }: { context: Context; who: string }) {
  return (
    <div className="mt-2.5 flex flex-col gap-0.5 border-t border-line pt-2">
      {context.milestone && <Row icon={<Milestone size={11} />}>{context.milestone}</Row>}
      <Row icon={<CornerDownRight size={11} />}>{context.after.length ? `After ${context.after.map((id) => `${id} ✓`).join(", ")}` : "Nothing blocks it"}</Row>
      <Row icon={<ArrowRight size={11} />}>
        {plural(context.waiting, "task")} wait{context.waiting === 1 ? "s" : ""} for it
      </Row>
      <Row icon={<User size={11} />}>{who}</Row>
    </div>
  );
}

/** A ready task without an agent: Start creates its workspace and agent, and moves it to In Progress. */
export function ReadyCard({
  task,
  context,
  at,
  stage,
  project,
  mine,
  onClose,
}: {
  task: Task;
  context: Context;
  at: { x: number; y: number };
  stage: { w: number; h: number };
  project: LinearProjectSummary | null;
  mine: boolean;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Floating at={at} width={288} stage={stage} testid="linear-map-bubble-ready">
      <Head task={task} project={project?.name ?? null}>
        <Play size={12} className="text-success" />
        <span className="text-success">Ready</span>
        <span className="text-faint">· no agent yet</span>
      </Head>
      <Lines context={context} who={mine ? "Assigned to you" : task.issue.assignee ? `Assigned to ${task.issue.assignee}` : "Not assigned"} />
      <div className="mt-3 flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await startTasks(project, [task.issue]);
              onClose();
            } catch (error) {
              toast(`Could not start ${task.issue.identifier}: ${errorMessage(error)}`, "error");
            }
            setBusy(false);
          }}
          data-testid="linear-map-bubble-start"
        >
          <Play size={11} /> Start
        </Button>
        <OpenInLinear url={task.issue.url} ghost />
      </div>
      <div className="mt-2 text-[11px] leading-[15px] text-faint">Start creates its workspace and its agent, and moves the task to In Progress in Linear.</div>
    </Floating>
  );
}

/** A colleague's task: what Linear says of it, read-only. */
export function MateCard({ task, context, at, stage, project }: { task: Task; context: Context; at: { x: number; y: number }; stage: { w: number; h: number }; project: string | null }) {
  const who = task.issue.assignee ?? "a colleague";
  return (
    <Floating at={at} width={288} stage={stage} testid="linear-map-bubble-mate">
      <Head task={task} project={project}>
        <span className="text-fg/90">{task.issue.state ?? "Open"}</span>
        <span className="text-faint">· from Linear</span>
      </Head>
      <Lines context={context} who={`Assigned to ${who}`} />
      <div className="mt-3">
        <OpenInLinear url={task.issue.url} />
      </div>
      <div className="mt-2 text-[11px] leading-[15px] text-faint">If an agent works on it, it runs in {who}'s Chauffeur: its progress and its chat are not available here.</div>
    </Floating>
  );
}

/** The menu of a project's +: a task right away, or grilled first; the project's repos at its foot. */
export function StartMenu({ project, repos, at, stage, onNew, onGrilled }: { project: string; repos: readonly string[]; at: { x: number; y: number }; stage: { w: number; h: number }; onNew: () => void; onGrilled: () => void }) {
  const item = (icon: ReactNode, title: string, text: string, onClick: () => void, testid: string) => (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover" data-testid={testid}>
      <span className="mt-[3px] shrink-0 text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] leading-[18px] text-fg">{title}</span>
        <span className="block text-[11px] leading-[15px] text-muted">{text}</span>
      </span>
    </button>
  );
  const left = at.x + 18 + 318 > stage.w ? Math.max(8, at.x - 18 - 318) : at.x + 18;
  return (
    <div
      className="absolute z-40 w-[318px] rounded-lg border border-line-strong bg-panel p-1 shadow-[0_18px_48px_rgba(0,0,0,.6)]"
      style={{ left, top: Math.max(52, Math.min(at.y - 8, stage.h - 240)) }}
      onPointerDown={(event) => event.stopPropagation()}
      data-no-drag
      data-testid="linear-map-bubble-start-menu"
    >
      <div className="flex items-center gap-2 px-2 pt-1.5 pb-1.5 text-[11.5px] text-faint">
        <Box size={12} className="text-accent" />
        <span className="truncate text-fg">{project}</span>
      </div>
      {item(<Plus size={13} />, "New task here", "Opens New workspace on the project's repos", onNew, "linear-map-bubble-new-task")}
      {item(<MessagesSquare size={13} />, "New task, grilled first", "The same, with /grill-project in the prompt: the agent interviews you, writes the ticket in this project, then starts", onGrilled, "linear-map-bubble-grilled")}
      {repos.length > 0 && (
        <div className="mt-1 flex items-center gap-1.5 border-t border-line px-2 pt-2 pb-1 text-[11px] text-faint">
          <FolderGit2 size={11} />
          <span className="truncate font-mono">{repos.join(", ")}</span>
        </div>
      )}
    </div>
  );
}

const CI_WORD = { success: "CI passing", failure: "CI failing", pending: "CI running" } as const;
const REVIEW_WORD = { approved: "Approved", changes: "Changes requested", required: "Review required" } as const;

/**
 * What a task is, on hover: its Linear state, assignee, milestone and relations; with a workspace,
 * its agent, its Board's step and where it stands on GitHub. It follows the pointer and never
 * catches it.
 */
export function HoverCard({
  task,
  context,
  at,
  stage,
  project,
  mine,
  prs,
  step,
}: {
  task: Task;
  context: Context;
  at: { x: number; y: number };
  stage: { w: number; h: number };
  project: string | null;
  mine: boolean;
  prs: PrInfo[] | undefined;
  step: string | null;
}) {
  const width = 300;
  const left = at.x + 18 + width > stage.w ? Math.max(8, at.x - 18 - width) : at.x + 18;
  const top = Math.max(52, Math.min(at.y + 12, stage.h - 330));
  const { issue, status } = task;
  const workspace = status.workspace;
  const summary = prSummary(prs);
  const items = prItems(prs);
  const who = mine ? "Assigned to you" : issue.assignee ? `Assigned to ${issue.assignee}` : "Not assigned";
  return (
    <div
      className="pointer-events-none absolute z-30 rounded-lg border border-line-strong bg-panel p-3 text-[12px] shadow-[0_18px_48px_rgba(0,0,0,.6)]"
      style={{ left, top, width }}
      data-testid="linear-map-bubble-hover"
    >
      <div className="absolute top-2.5 right-2.5">
        <TaskLinks url={issue.url} prs={prs} inert />
      </div>
      <div className="pr-11">
      <Head task={task} project={project}>
        <StatusMark kind={status.kind} />
        <span className="text-muted">{issue.state ?? "No state"}</span>
        {issue.priority > 0 && <span className="text-faint">· {PRIORITY_LABEL[issue.priority]}</span>}
      </Head>
      </div>
      <Lines context={context} who={who} />
      {workspace ? (
        <div className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">
          <Row icon={<Bot size={11} />}>
            <span className={TONE[status.kind].text}>{STATUS_WORD[status.kind] || "Agent here"}</span>
            {status.board && (
              <span className="text-faint">
                {" "}
                · {status.board.done}/{status.board.total} steps
              </span>
            )}
          </Row>
          {step && <Row icon={<ListChecks size={11} />}>{step}</Row>}
          {items.length > 0 ? (
            items.map((item) => (
              <Row key={`${item.repo}#${item.number}`} icon={<GitPullRequest size={11} />}>
                <span className="font-mono text-fg">#{item.number}</span> <span className="text-faint">{item.repo}</span>
                {" · "}
                <span className={item.flag === "Conflicts" ? "text-danger" : item.flag === "Merged" ? "text-accent" : undefined}>{item.flag ?? (item.state === "OPEN" ? "Open" : item.state)}</span>
                {item.ci && <span className={item.ci === "failure" ? "text-danger" : item.ci === "pending" ? "text-attention" : "text-success"}> · {CI_WORD[item.ci]}</span>}
                {item.review && <span className={item.review === "changes" ? "text-danger" : item.review === "approved" ? "text-success" : undefined}> · {REVIEW_WORD[item.review]}</span>}
              </Row>
            ))
          ) : (
            <Row icon={<GitPullRequest size={11} />}>No PR yet</Row>
          )}
          {(summary?.branch ?? workspace.branch) && (
            <Row icon={<GitBranch size={11} />}>
              <span className="font-mono">{summary?.branch ?? workspace.branch}</span>
              {summary && summary.ahead > 0 && (
                <span className="text-faint">
                  {" "}
                  · {summary.ahead} commit{summary.ahead === 1 ? "" : "s"} ahead
                </span>
              )}
            </Row>
          )}
        </div>
      ) : !mine && issue.state_type === "started" ? (
        <div className="mt-2 border-t border-line pt-2 text-[11px] text-faint">Its agent runs on {issue.assignee ?? "a colleague"}'s machine: Linear says what it can.</div>
      ) : null}
      <div className="mt-2 text-[10.5px] text-faint">Right-click for Linear, its PR, its workspace or its branch</div>
    </div>
  );
}
