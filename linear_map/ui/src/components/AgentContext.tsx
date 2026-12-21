// The Agent context tab of a workspace: exactly what its agents read of Linear (tickets.md), the
// tickets changed in Linear since, when it was last read, and the acceptance criteria against the
// Board's steps.

import type { Board, WorkspaceInfo } from "@chauffeur/protocol";
import { AlertTriangle, CircleCheck, CircleDot, CircleSlash, ExternalLink, FilePen, FileText, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Markdown } from "@chauffeur/core/components/Markdown";
import { Button, cx, EmptyState, Spinner } from "@chauffeur/core/components/ui";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client, openFile, toast } from "@chauffeur/core/state/app";
import { coverage, criteria, stepsOutside } from "../lib/briefing";
import { changedInLinear } from "../lib/live";
import { briefAgent } from "../state/actions";

const PATH = ".chauffeur/tickets.md";

type Read = { text: string | null; readAt: string; error: string | null };

/** A ticket attached while Linear did not answer: not in the briefing at all yet. */
function unread(workspace: WorkspaceInfo): string[] {
  return workspace.tickets.filter((ticket) => ticket.title == null).map((ticket) => ticket.identifier);
}

/** The tickets Linear changed after the agents read them, from Linear's `updatedAt` now. */
function useChanged(workspace: WorkspaceInfo): { changed: string[]; recheck: () => void } {
  const [current, setCurrent] = useState<Record<string, string | null>>({});
  const identifiers = workspace.tickets.map((ticket) => ticket.identifier).join(",");
  const recheck = useCallback(() => {
    if (!identifiers) return;
    client
      .call("linear.issues", { identifiers: identifiers.split(",").slice(0, 50) })
      .then(({ issues }) => setCurrent(Object.fromEntries(issues.map((issue) => [issue.identifier, issue.updated_at]))))
      .catch(() => {
        /* Linear does not answer: nothing is said changed. */
      });
  }, [identifiers]);
  useEffect(() => {
    recheck();
    const timer = setInterval(recheck, 60_000);
    window.addEventListener("focus", recheck);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", recheck);
    };
  }, [recheck]);
  const changed = workspace.tickets.filter((ticket) => changedInLinear(ticket, current[ticket.identifier])).map((ticket) => ticket.identifier);
  return { changed, recheck };
}

export function AgentContext({ workspace }: { workspace: WorkspaceInfo }) {
  const [read, setRead] = useState<Read | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [briefing, setBriefing] = useState(false);
  const { changed, recheck } = useChanged(workspace);
  const ticketsKey = workspace.tickets.map((ticket) => `${ticket.identifier}:${ticket.title ?? ""}:${ticket.updated_at ?? ""}`).join(",");

  const load = useCallback(async () => {
    const [file, steps] = await Promise.allSettled([
      client.call("files.read", { workspace: workspace.id, path: PATH }),
      client.call("board.get", { workspace: workspace.id }),
    ]);
    setRead({
      text: file.status === "fulfilled" ? (file.value.text ?? null) : null,
      readAt: new Date().toISOString(),
      error: file.status === "rejected" ? errorMessage(file.reason) : null,
    });
    setBoard(steps.status === "fulfilled" ? steps.value : null);
  }, [workspace.id]);

  useEffect(() => {
    void load();
    // The briefing follows the tickets and the board its progress.
  }, [load, ticketsKey, workspace.board_progress?.done, workspace.board_progress?.total]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await client.call("workspace.set_tickets", { workspace: workspace.id, tickets: workspace.tickets.map((ticket) => ticket.identifier) });
      await load();
    } catch (error) {
      toast(`Could not read the tickets from Linear again: ${errorMessage(error)}`, "error");
    }
    setRefreshing(false);
  };

  const list = useMemo(() => criteria(read?.text ?? ""), [read]);
  const covered = useMemo(() => coverage(list, board?.steps ?? []), [list, board]);
  const outside = useMemo(() => stepsOutside(covered, board?.steps ?? []), [covered, board]);
  const stale = unread(workspace);

  if (workspace.tickets.length === 0)
    return (
      <EmptyState icon={<FileText size={20} />} title="No Linear ticket in this workspace">
        Attach a ticket from the header (+ Ticket): its description, comments and images land in tickets.md, which every agent of the workspace reads.
      </EmptyState>
    );
  if (!read)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-[12px] text-faint">
        <Spinner /> Reading tickets.md…
      </div>
    );

  const doneCount = covered.filter((c) => c.step?.status === "done").length;
  const editable = workspace.state === "ready" && !workspace.moved_to;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="agent-context">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
        <Button size="sm" variant="primary" busy={refreshing} disabled={!editable} onClick={refresh}>
          <RefreshCw size={12} /> Refresh from Linear
        </Button>
        <span className="text-faint">Read {new Date(read.readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}, as the agents will at their next message</span>
        <span className="flex-1" />
        <button type="button" onClick={() => openFile(workspace.id, PATH)} className="flex items-center gap-1.5 text-muted hover:text-fg">
          <ExternalLink size={12} /> Open in Files
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto p-4">
          {changed.length > 0 && (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-attention/40 bg-attention/10 px-3 py-2 text-[12px]">
              <FilePen size={13} className="mt-0.5 shrink-0 text-attention" />
              <span className="flex-1">
                <span className="font-medium text-fg">
                  {changed.join(", ")} changed in Linear after the agent read {changed.length === 1 ? "it" : "them"}.
                </span>
                <span className="text-muted"> The agent works from the briefing below. Brief the agent rewrites tickets.md and tells it.</span>
              </span>
              <Button
                size="sm"
                variant="primary"
                busy={briefing}
                disabled={!editable}
                onClick={async () => {
                  setBriefing(true);
                  if (await briefAgent(workspace, changed)) {
                    await load();
                    recheck();
                  }
                  setBriefing(false);
                }}
              >
                Brief the agent
              </Button>
            </div>
          )}
          {stale.map((identifier) => (
            <div key={identifier} className="mb-3 flex items-start gap-2 rounded-lg border border-attention/40 bg-attention/10 px-3 py-2 text-[12px]">
              <TriangleAlert size={13} className="mt-0.5 shrink-0 text-attention" />
              <span className="flex-1">
                <span className="font-medium text-fg">{identifier} is not in the briefing yet.</span>
                <span className="text-muted"> Linear did not answer when it was attached; Refresh reads it again and rewrites tickets.md.</span>
              </span>
            </div>
          ))}
          {read.text ? (
            <div className="text-[13px]">
              <Markdown text={read.text} />
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[12px] text-faint">
              <AlertTriangle size={13} /> {read.error ? `tickets.md could not be read: ${read.error}` : "tickets.md is empty."}
            </div>
          )}
        </div>
        <aside className="flex w-[420px] shrink-0 flex-col border-l border-line">
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-[12px]">
            <span className="font-medium text-fg">Acceptance criteria</span>
            <span className="text-faint">and the Board</span>
            <span className="flex-1" />
            {list.length > 0 && (
              <span className="text-faint">
                {doneCount} of {list.length} covered by a done step
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {list.length === 0 && <div className="p-4 text-[12px] text-faint">The tickets state no acceptance criteria (a list under an "Acceptance criteria" heading).</div>}
            {covered.map(({ criterion, step }) => (
              <div key={criterion.index} className="border-b border-line/60 px-3 py-2.5 text-[12px]">
                <div className="flex gap-2">
                  <span className="w-4 shrink-0 text-faint">{criterion.index}</span>
                  <span className="min-w-0 flex-1 text-fg">{criterion.text}</span>
                  <span className="shrink-0 font-mono text-[11px] text-faint">{criterion.ticket}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 pl-6">
                  {step ? (
                    <>
                      <StepIcon status={step.status} />
                      <span className="min-w-0 flex-1 truncate text-muted">{step.text}</span>
                      {step.status !== "done" && <span className={cx("shrink-0 text-[11px]", step.status === "in_progress" ? "text-working" : step.status === "blocked" ? "text-attention" : "text-faint")}>{STEP_WORD[step.status]}</span>}
                    </>
                  ) : (
                    <span className="flex items-center gap-1.5 text-attention">
                      <TriangleAlert size={12} /> No Board step covers it yet
                    </span>
                  )}
                </div>
              </div>
            ))}
            {outside.length > 0 && (
              <div className="px-3 py-3">
                <div className="mb-1.5 text-[11px] tracking-wide text-faint uppercase">Board steps outside the criteria</div>
                {outside.map((step) => (
                  <div key={step.id} className="flex h-7 items-center gap-1.5 text-[12px]">
                    <StepIcon status={step.status} />
                    <span className="min-w-0 flex-1 truncate text-muted">{step.text}</span>
                    <span className="text-[11px] text-faint">{STEP_WORD[step.status]}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="px-3 pb-3 text-[11px] text-faint">Criteria are read from Linear and not ticked there: the Board says what is done.</p>
          </div>
        </aside>
      </div>
      <div className="flex h-7 shrink-0 items-center gap-3 border-t border-line px-3 text-[11px] text-faint">
        <span>
          {workspace.tickets.length} ticket{workspace.tickets.length === 1 ? "" : "s"} · {changed.length} changed in Linear{stale.length ? ` · ${stale.length} not read` : ""}
        </span>
        {read.text && <span>{(new TextEncoder().encode(read.text).length / 1024).toFixed(1)} KB in the briefing</span>}
        <span className="flex-1" />
        <span>Linear: read-only, except In Progress</span>
      </div>
    </div>
  );
}

const STEP_WORD = { pending: "Pending", in_progress: "In progress", done: "Done", blocked: "Blocked" } as const;

function StepIcon({ status }: { status: keyof typeof STEP_WORD }) {
  if (status === "done") return <CircleCheck size={13} className="shrink-0 text-success" />;
  if (status === "in_progress") return <CircleDot size={13} className="shrink-0 text-working" />;
  if (status === "blocked") return <CircleSlash size={13} className="shrink-0 text-attention" />;
  return <CircleDot size={13} className="shrink-0 text-faint" />;
}
