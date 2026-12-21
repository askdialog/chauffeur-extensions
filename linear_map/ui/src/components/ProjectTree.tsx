// A project as a tree: its card is the root, its milestones the rows, its tasks the blocks. A wire
// goes from a task to each task it blocks, filled in green as the blocker's Board advances, with
// dashes flowing along it while the blocker's agent runs. A red dashed link joins two tasks whose
// agents change the same files; the critical path's blocks and wires are outlined on demand.

import type { LinearProjectGraph } from "@chauffeur/protocol";
import { Box, MessagesSquare, Pin, Route, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { cx } from "@chauffeur/core/components/ui";
import { criticalPaths, toDo } from "../lib/critical";
import { conflictLinkPath, layoutProject, PAD, pointAt, ROOT_HEIGHT, type Wire } from "../lib/layout";
import { STATUS_WORD, wireProgress } from "../lib/status";
import { toggleAnswerFirst, toggleRunMilestone } from "../state/actions";
import { useConflicts } from "../state/conflicts";
import { useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { TaskBlock } from "./TaskBlock";

const HEAD: Record<string, string> = { you: "var(--color-attention)", ci: "var(--color-danger)", working: "var(--color-working)" };

export function ProjectCard({
  id,
  name,
  done,
  total,
  active,
  pin,
  onPin,
  onSelect,
}: {
  /** The project's id: its "Project agent answers first" switch. */
  id?: string;
  name: string;
  done: number;
  total: number;
  active: boolean;
  /** Its ⌘n when pinned, 0 when pinned past the ninth, null when not pinned. */
  pin: number | null;
  onPin?: () => void;
  onSelect: () => void;
}) {
  const pct = total ? Math.round((100 * done) / total) : 0;
  const answerFirst = useMap((s) => (id ? s.automation.answerFirst[id] === true : false));
  return (
    // The whole card selects the project (its chat on the right); the click must not reach the
    // canvas behind, whose own click clears the selection.
    <div
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      data-testid="project-card"
      className={cx(
        "inline-flex h-[38px] max-w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-panel px-3 hover:bg-hover/40",
        active ? "border-accent" : "border-accent/50",
      )}
    >
      {onPin && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onPin();
          }}
          title={pin !== null ? "Pinned: click to unpin" : "Pin: give it a column in Multitasks"}
          className={cx(
            "-ml-0.5 inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-1 text-[10.5px] hover:bg-hover",
            pin !== null ? "text-accent" : "text-faint hover:text-fg",
          )}
        >
          <Pin size={11} />
          {pin ? `⌘${pin}` : null}
        </button>
      )}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        className="flex min-w-0 items-center gap-2.5 text-left"
      >
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-accent/20 text-accent">
          <Box size={12} />
        </span>
        <span className="truncate text-[13px] font-medium text-fg">{name}</span>
      </button>
      <span className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-line">
        <span className="lm-fill block h-full bg-success/80" style={{ width: `${pct}%` }} />
      </span>
      <span className="shrink-0 text-[11.5px] tabular-nums text-muted">
        {done}/{total}
      </span>
      {id && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            toggleAnswerFirst(id);
          }}
          aria-pressed={answerFirst}
          title={
            answerFirst
              ? "Project agent answers first: on. Its tasks' questions go to it; it brings you only what it cannot settle"
              : "Project agent answers first: off. Click to let it answer its tasks' questions before you"
          }
          className={cx("-mr-1 grid h-5 w-5 shrink-0 place-items-center rounded hover:bg-hover", answerFirst ? "text-accent" : "text-faint hover:text-fg")}
        >
          <MessagesSquare size={11} />
        </button>
      )}
    </div>
  );
}

export function ProjectTree({
  graph,
  tasks,
  selected,
  active,
  pin,
  onPin,
  onSelectTask,
  onSelectProject,
}: {
  graph: LinearProjectGraph;
  tasks: Map<string, Task>;
  selected: string | null;
  active: boolean;
  pin: number | null;
  onPin?: () => void;
  onSelectTask: (identifier: string) => void;
  onSelectProject: () => void;
}) {
  const layout = useMemo(
    () => layoutProject(graph, { hasWord: (issue) => !!STATUS_WORD[tasks.get(issue.identifier)?.status.kind ?? "ready"] }),
    [graph, tasks],
  );
  const critical = useMap((s) => s.critical);
  const { pairs } = useConflicts();
  const at = useMemo(() => new Map(layout.blocks.map((block) => [block.issue.identifier, block])), [layout]);
  const links = pairs.filter((pair) => at.has(pair.a) && at.has(pair.b));
  const paths = useMemo(() => (critical ? criticalPaths(graph.issues) : new Map<string | null, string[]>()), [critical, graph]);
  const issues = useMemo(() => new Map(graph.issues.map((issue) => [issue.identifier, issue])), [graph]);
  const onPath = new Set([...paths.values()].flat());
  const pathEdges = new Set([...paths.values()].flatMap((path) => path.slice(1).map((id, i) => `${path[i]}>${id}`)));
  // A wire between two done tasks shows only while one of its ends is hovered or selected.
  const [hovered, setHovered] = useState<string | null>(null);
  const focused = (wire: Wire) => [hovered, selected].some((id) => id === wire.from || id === wire.to) || pathEdges.has(`${wire.from}>${wire.to}`);
  const shows = (wire: Wire) => wire.kind !== "done" || focused(wire);
  // A wire between two milestone rows runs along the gaps across the whole tree: only its arrow
  // into the target shows, the whole wire while one of its ends is hovered or selected.
  const whole = (wire: Wire) => !wire.cross || focused(wire);
  return (
    <section
      data-project={graph.project.id}
      className={cx("relative shrink-0 rounded-lg border bg-white/[0.015]", active ? "border-accent/60" : "border-line/60")}
      style={{ width: layout.width, height: layout.height }}
    >
      <svg className="pointer-events-none absolute inset-0" width={layout.width} height={layout.height} aria-hidden>
        <defs>
          <marker id="lm-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0.5 L7.5 4 L0 7.5 Z" fill="#5a5a63" />
          </marker>
          <marker id="lm-head-done" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0.5 L7.5 4 L0 7.5 Z" fill="var(--color-success)" />
          </marker>
        </defs>
        {layout.rootLinks.map((d) => (
          <path key={d} d={d} fill="none" stroke="#5a5a63" strokeWidth={1.5} />
        ))}
        {layout.wires.filter((wire) => shows(wire) && !whole(wire)).map((wire) => (
          <path
            key={`${wire.from}>${wire.to}:stub`}
            d={wire.stub}
            fill="none"
            stroke={wire.kind === "open" ? "#5a5a63" : "var(--color-success)"}
            strokeOpacity={0.6}
            strokeWidth={1.5}
            markerEnd="url(#lm-head)"
            data-wire="stub"
          />
        ))}
        {layout.wires.filter((wire) => shows(wire) && whole(wire)).map((wire) => {
          const blocker = tasks.get(wire.from);
          const progress = wireProgress(blocker?.issue, blocker?.status);
          const head = HEAD[blocker?.status.kind ?? ""];
          const lit = hovered === wire.from || hovered === wire.to || selected === wire.from || selected === wire.to;
          if (wire.kind !== "open" && !pathEdges.has(`${wire.from}>${wire.to}`))
            // Done blockers: a quiet pale green line, brighter while one end is hovered or selected.
            return (
              <path
                key={`${wire.from}>${wire.to}`}
                d={wire.d}
                fill="none"
                stroke="var(--color-success)"
                strokeOpacity={lit ? 0.8 : wire.kind === "done" ? 0.5 : 0.35}
                strokeWidth={lit ? 1.6 : 1.2}
                strokeLinecap="round"
                markerEnd="url(#lm-head-done)"
                data-wire={wire.kind}
              />
            );
          return (
            <g key={`${wire.from}>${wire.to}`} data-wire={wire.kind}>
              <path d={wire.d} fill="none" stroke="#3a3a42" strokeWidth={2} strokeLinecap="round" markerEnd={progress >= 1 ? "url(#lm-head-done)" : "url(#lm-head)"} />
              {blocker?.status.kind === "working" && progress < 1 && (
                <path d={wire.d} fill="none" stroke="var(--color-working)" strokeOpacity={0.55} strokeWidth={2} className="lm-wire-flow" />
              )}
              {progress > 0 && (
                <path
                  d={wire.d}
                  fill="none"
                  stroke="var(--color-success)"
                  strokeOpacity={progress >= 1 ? 0.55 : 0.9}
                  strokeWidth={2}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={`${progress * 100} 100`}
                  className="lm-wire-fill"
                />
              )}
              {pathEdges.has(`${wire.from}>${wire.to}`) && (
                <path d={wire.d} fill="none" stroke="var(--color-accent)" strokeOpacity={0.85} strokeWidth={2.5} strokeLinecap="round" />
              )}
              {head && progress > 0 && progress < 1 && (
                <circle cx={pointAt(wire, progress)[0]} cy={pointAt(wire, progress)[1]} r={3.5} fill={head} stroke="var(--color-bg)" strokeWidth={1.5} className="lm-glow" />
              )}
            </g>
          );
        })}
      </svg>
      <div className="absolute" style={{ left: PAD, top: PAD, height: ROOT_HEIGHT, maxWidth: layout.width - 2 * PAD }}>
        <ProjectCard id={graph.project.id} name={graph.project.name} done={layout.done} total={layout.total} active={active} pin={pin} onPin={onPin} onSelect={onSelectProject} />
      </div>
      {layout.rows.map((row) => (
        <MilestoneLabel
          key={`${row.label}-${row.y}`}
          project={graph.project.id}
          milestone={row.key}
          label={row.label}
          critical={paths.has(row.key) ? toDo(paths.get(row.key) ?? [], issues) : null}
          style={{ left: PAD + 24, top: row.y }}
        />
      ))}
      {layout.blocks.map((block) => {
        const task = tasks.get(block.issue.identifier);
        if (!task) return null;
        return (
          <div
            key={block.issue.identifier}
            className="absolute"
            style={{ left: block.x, top: block.y }}
            onMouseEnter={() => setHovered(block.issue.identifier)}
            onMouseLeave={() => setHovered((current) => (current === block.issue.identifier ? null : current))}
          >
            <TaskBlock
              task={task}
              subs={block.subs}
              tasks={tasks}
              width={block.width}
              height={block.height}
              selected={selected === block.issue.identifier}
              critical={onPath.has(block.issue.identifier)}
              onSelect={onSelectTask}
            />
          </div>
        );
      })}
      {links.length > 0 && (
        <svg className="pointer-events-none absolute inset-0" width={layout.width} height={layout.height} data-testid="linear-map-conflicts">
          {links.map((link) => {
            const a = at.get(link.a);
            const b = at.get(link.b);
            if (!a || !b) return null;
            const d = conflictLinkPath(a, b);
            const label = `${link.a} and ${link.b} change the same file${link.files.length === 1 ? "" : "s"}${link.lockfileOnly ? " (lockfile only)" : ""}:\n${link.files.join("\n")}`;
            return (
              <g key={`${link.a}~${link.b}`}>
                <path d={d} fill="none" stroke={link.lockfileOnly ? "var(--color-attention)" : "var(--color-danger)"} strokeOpacity={0.85} strokeWidth={1.5} strokeDasharray="5 4" strokeLinecap="round" />
                {/* A wide, invisible stroke to hover or focus: it lists the files they share. */}
                <path d={d} fill="none" stroke="transparent" strokeWidth={10} tabIndex={0} aria-label={label} className="cursor-help outline-none" style={{ pointerEvents: "stroke" }}>
                  <title>{label}</title>
                </path>
              </g>
            );
          })}
        </svg>
      )}
      {graph.truncated && (
        <div className="absolute right-3 bottom-2 text-[10.5px] text-faint">Only the first {graph.issues.length} tasks are shown</div>
      )}
    </section>
  );
}

/**
 * A milestone's name, its "Run milestone" switch (each of its tasks starts once it is ready), and
 * while the critical path shows, how many tasks it still holds.
 */
function MilestoneLabel({
  project,
  milestone,
  label,
  critical,
  style,
}: {
  project: string;
  milestone: string | null;
  label: string;
  critical: number | null;
  style: { left: number; top: number };
}) {
  const on = useMap((s) => (milestone ? s.automation.milestones[milestone] !== undefined : false));
  return (
    <div className="group absolute flex items-center gap-2 text-[11px] text-faint" style={style}>
      <span>{label}</span>
      {critical !== null && (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-accent" title="The longest chain of tasks still to do: what sets when it can end">
          <Route size={9} /> Critical path · {critical} task{critical === 1 ? "" : "s"}
        </span>
      )}
      {milestone && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            toggleRunMilestone(milestone, project);
          }}
          aria-pressed={on}
          title={on ? "Running: each task starts as soon as nothing blocks it. Click to stop" : "Run milestone: start each of its tasks as soon as nothing blocks it"}
          className={cx(
            "inline-flex h-4 items-center gap-0.5 rounded px-1 text-[10px]",
            on ? "bg-accent/15 text-accent" : "text-faint opacity-0 group-hover:opacity-100 hover:text-fg focus-visible:opacity-100",
          )}
        >
          <Zap size={9} /> {on ? "Running" : "Run milestone"}
        </button>
      )}
    </div>
  );
}
