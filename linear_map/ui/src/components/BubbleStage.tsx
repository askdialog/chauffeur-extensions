// Bubbles' stage: the trees, the people and the links between them. React draws them once per
// scene; a frame loop moves them (style transforms and link paths written in place) and stops once
// everything is still; then each label takes its first free side (lib/labels.ts). Drag a bubble
// (what hangs from it follows), drag the background to pan, scroll to zoom. Moving a bubble only
// changes the picture: nothing is attached, nothing is written in Linear.

import { Check, CircleX, GitCompareArrows, LoaderCircle, Lock, MessageCircleQuestion, Pause, Plus } from "lucide-react";
import { shortNumber } from "../lib/prs";
import { routeAround } from "../lib/route";
import { forwardRef, type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cx } from "@chauffeur/core/components/ui";
import type { Scene, SceneLink, SceneNode } from "../lib/bubbles";
import type { Overlap } from "../lib/conflicts";
import { boxOf, type Disc, LABEL_HEIGHT, type Label, labelWidth, type Place, placeLabels, sideOf } from "../lib/labels";
import { bloom, bounds, centre, drop, fit, focusBox, settled, step, tidy, type View, type World, world, zoomAt } from "../lib/physics";
import { PriorityGlyph } from "./PriorityGlyph";

/** Your bubble's id in the scene. */
const YOU = "user:you";

export type StageHandle = { tidy(): void; fitAll(): void; zoomBy(k: number): void; screenOf(id: string): { x: number; y: number; r: number } | null };

export type StageProps = {
  scene: Scene;
  /** Where the user put bubbles: their offsets. */
  layout: Readonly<Record<string, { x: number; y: number }>>;
  overlaps: readonly Overlap[];
  selected: string | null;
  /** Ids kept lit (a person picked, or the waiting tasks while "need you" is open); null: all. */
  lit: ReadonlySet<string> | null;
  /** "Need you" is open: the waiting tasks show their Linear priority. */
  needs: boolean;
  /** The tasks lit while one is hovered: those waiting on it. */
  waiting: ReadonlySet<string>;
  /** Whose links to their projects show whole (a person hovered or picked), and the project selected. */
  focus: { people: ReadonlySet<string>; root: string | null };
  /** The branches from a root to the task hovered or selected: drawn prominent. */
  path: ReadonlySet<string>;
  /** The room the toolbars take at the top and the foot: the picture is fitted and centred between. */
  insets: { top: number; bottom: number };
  onZoom: (z: number) => void;
  onDrop: (id: string, offset: { x: number; y: number }) => void;
  onClick: (node: SceneNode, at: { x: number; y: number }) => void;
  onHover: (node: SceneNode | null) => void;
  onBackground: () => void;
  onPlus: (root: SceneNode, at: { x: number; y: number }) => void;
};

const calm = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A task's Board ring sits 4 px outside it; its colleague's initials, a little more. */
const ringOf = (node: SceneNode) => (node.task?.board && node.task.look === "live" ? 6 : node.task?.initials ? 4 : 1);

export const BubbleStage = forwardRef<StageHandle, StageProps>(function BubbleStage(props, ref) {
  const { scene, layout, overlaps, selected, lit, needs, waiting, focus, path } = props;
  const canvas = useRef<HTMLDivElement>(null);
  const worldEl = useRef<HTMLDivElement>(null);
  const nodeEls = useRef(new Map<string, HTMLElement>());
  const linkEls = useRef(new Map<string, SVGPathElement>());
  const pillEls = useRef(new Map<string, HTMLElement>());
  const ringEl = useRef<HTMLSpanElement>(null);
  const w = useRef<World | null>(null);
  const view = useRef<View>({ x: 0, y: 0, z: 1 });
  const loop = useRef<number | null>(null);
  const held = useRef<string | null>(null);
  const touched = useRef(false);
  const [places, setPlaces] = useState<Map<string, Place>>(new Map());
  const props$ = useRef(props);
  props$.current = props;

  const byId = useMemo(() => new Map(scene.nodes.map((node) => [node.id, node])), [scene]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const conflictLinks = useMemo(
    () => overlaps.filter((o) => byId.has(`task:${o.a}`) && byId.has(`task:${o.b}`)).map((o) => ({ id: `conflict:${o.a}:${o.b}`, from: `task:${o.a}`, to: `task:${o.b}`, overlap: o })),
    [overlaps, byId],
  );

  /** Each label's place, from where the bubbles stand now. */
  const relabel = useCallback(() => {
    const current = w.current;
    if (!current) return;
    const discs: Disc[] = [];
    const labels: Label[] = [];
    for (const body of current.bodies) {
      const node = byIdRef.current.get(body.id);
      if (!node) continue;
      discs.push({ id: body.id, x: body.x, y: body.y, r: node.r + ringOf(node) });
      if (node.task?.label)
        labels.push({
          id: body.id,
          x: body.x,
          y: body.y,
          r: node.r + (node.task.board && node.task.look === "live" ? 6 : 2),
          w: labelWidth(node.task.label, props$.current.needs && node.task.kind === "you"),
          h: LABEL_HEIGHT,
          prefer: sideOf(node.task.angle),
          first: node.task.look === "live",
        });
    }
    setPlaces(placeLabels(labels, discs));
  }, []);

  // ——— The world: rebuilt with the scene, keeping where bubbles already stand ———
  useLayoutEffect(() => {
    const previous = w.current;
    const next = world(
      scene.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, r: node.r, parents: node.parents, group: node.group, stiffness: node.stiffness })),
      layout,
    );
    if (previous) {
      for (const body of next.bodies) {
        const before = previous.byId.get(body.id);
        if (!before) continue;
        body.x = before.x;
        body.y = before.y;
        body.vx = before.vx;
        body.vy = before.vy;
      }
    } else if (!calm()) bloom(next);
    w.current = next;
    paint();
    relabel();
    wake();
    // Layout changes come from this stage's own drops: the world already holds them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  const apply = useCallback(() => {
    const v = view.current;
    if (worldEl.current) worldEl.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    if (canvas.current) {
      canvas.current.style.backgroundPosition = `${v.x}px ${v.y}px`;
      canvas.current.style.backgroundSize = `${16 * v.z}px ${16 * v.z}px`;
    }
    props$.current.onZoom(v.z);
  }, []);

  /** Writes every bubble's place, the links between them, and the selection ring. */
  const paint = useCallback(() => {
    const current = w.current;
    if (!current) return;
    for (const body of current.bodies) {
      const el = nodeEls.current.get(body.id);
      if (el) el.style.transform = `translate(${body.x - body.r}px, ${body.y - body.r}px)`;
    }
    for (const [id, path] of linkEls.current) {
      const ends = path.dataset.ends?.split("|");
      if (!ends) continue;
      const a = current.byId.get(ends[0]);
      const b = current.byId.get(ends[1]);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const ra = a.r + Number(path.dataset.pa ?? 0);
      const rb = b.r + Number(path.dataset.pb ?? 0);
      const sx = a.x + (dx / d) * ra;
      const sy = a.y + (dy / d) * ra;
      // A stub: only the start of the line, pointing the way.
      const stub = Number(path.dataset.stub ?? 0);
      const ex = stub ? sx + (dx / d) * Math.min(stub, Math.max(0, d - ra - rb)) : b.x - (dx / d) * rb;
      const ey = stub ? sy + (dy / d) * Math.min(stub, Math.max(0, d - ra - rb)) : b.y - (dy / d) * rb;
      if (path.dataset.route && !stub) {
        // A person's line to a root goes around the other roots and people on its way.
        const discs = current.bodies
          .filter((body) => body !== a && body !== b && (byIdRef.current.get(body.id)?.kind === "root" || byIdRef.current.get(body.id)?.kind === "person"))
          .map((body) => ({ x: body.x, y: body.y, r: body.r + 4 }));
        const c = routeAround({ x: sx, y: sy }, { x: ex, y: ey }, discs, 10);
        path.setAttribute("d", c ? `M${sx},${sy} Q${c.x},${c.y} ${ex},${ey}` : `M${sx},${sy} L${ex},${ey}`);
      } else if (path.dataset.bend) {
        const bend = Number(path.dataset.bend);
        const mx = (sx + ex) / 2 - (ey - sy) * bend;
        const my = (sy + ey) / 2 + (ex - sx) * bend;
        path.setAttribute("d", `M${sx},${sy} Q${mx},${my} ${ex},${ey}`);
        const pill = pillEls.current.get(id);
        if (pill) pill.style.transform = `translate(${0.25 * sx + 0.5 * mx + 0.25 * ex}px, ${0.25 * sy + 0.5 * my + 0.25 * ey}px) translate(-50%, -50%)`;
      } else path.setAttribute("d", `M${sx},${sy} L${ex},${ey}`);
    }
    const sel = props$.current.selected ? current.byId.get(props$.current.selected) : null;
    if (ringEl.current) {
      if (sel) {
        const node = byIdRef.current.get(sel.id);
        const pad = sel.r + (node?.kind === "root" ? 7 : node ? ringOf(node) + 5 : 6);
        ringEl.current.style.display = "block";
        ringEl.current.style.transform = `translate(${sel.x - pad}px, ${sel.y - pad}px)`;
        ringEl.current.style.width = ringEl.current.style.height = `${2 * pad}px`;
      } else ringEl.current.style.display = "none";
    }
  }, []);

  const frame = useCallback(() => {
    const current = w.current;
    if (!current) {
      loop.current = null;
      return;
    }
    const motion = step(current, held.current);
    paint();
    if (!held.current && settled(motion, current.bodies.length)) {
      loop.current = null;
      relabel();
      return;
    }
    loop.current = requestAnimationFrame(frame);
  }, [paint, relabel]);

  const wake = useCallback(() => {
    if (loop.current === null && typeof document !== "undefined" && !document.hidden) loop.current = requestAnimationFrame(frame);
  }, [frame]);

  useEffect(() => {
    const onVisible = () => {
      if (document.hidden && loop.current !== null) {
        cancelAnimationFrame(loop.current);
        loop.current = null;
      } else if (!document.hidden) wake();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (loop.current !== null) cancelAnimationFrame(loop.current);
      loop.current = null;
    };
  }, [wake]);

  useEffect(() => paint(), [selected, conflictLinks, paint, places, focus, path]);
  useEffect(() => relabel(), [needs, relabel]);

  const fitAll = useCallback(() => {
    const current = w.current;
    const box = current ? bounds(current) : null;
    if (!box || !canvas.current) return;
    // The toolbars take the top and the foot: the picture fits between them.
    const { top, bottom } = props$.current.insets;
    const shown = fit(box, { w: canvas.current.clientWidth, h: canvas.current.clientHeight - top - bottom });
    view.current = { ...shown, y: shown.y + top };
    apply();
  }, [apply]);

  // On load: 100 %, centred on everything, until the user moves the view. Centred again when the
  // stage changes size before that (a banner above it, such as Linear not answering, takes room).
  const topKey = useMemo(() => scene.nodes.filter((node) => node.kind !== "task").map((node) => node.id).join(","), [scene]);
  const [stageSize, setStageSize] = useState("");
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setStageSize(`${el.clientWidth}x${el.clientHeight}`));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (touched.current || scene.nodes.length === 0 || !canvas.current) return;
    const current = w.current;
    const box = current ? bounds(current) : null;
    if (!box) return;
    const { top, bottom } = props$.current.insets;
    const h = canvas.current.clientHeight;
    const area = { w: canvas.current.clientWidth, h: h - top - bottom };
    // You, the projects you lead and your tasks without a project, when they fit; else you; else everything.
    const yours = new Set(scene.links.filter((link) => link.from === YOU && (link.kind === "lead" || link.kind === "loose")).map((link) => link.to));
    const focus = current ? focusBox(current.bodies, (id) => byIdRef.current.get(id)?.group, YOU, yours, area) : null;
    const shown = centre(focus ?? box, area);
    // Nothing important starts under the toolbars: of the offsets near the centre, the nearest one
    // where no project root or person sits under them.
    const big = current ? current.bodies.filter((body) => byIdRef.current.get(body.id)?.kind !== "task") : [];
    // Only what a bar would cover counts: a bubble beyond the screen is reached by panning.
    const under = (dy: number) =>
      big.filter((body) => {
        const y = body.y + shown.y + top + dy;
        const coversTop = y + body.r > 0 && y - body.r < top;
        const coversFoot = y - body.r < h && y + body.r > h - bottom;
        return coversTop || coversFoot;
      }).length;
    let best = 0;
    let fewest = under(0);
    for (let k = 1; k <= 5 && fewest > 0; k++)
      for (const dy of [k * 24, -k * 24]) {
        const n = under(dy);
        if (n < fewest) {
          fewest = n;
          best = dy;
        }
      }
    view.current = { ...shown, y: shown.y + top + best };
    apply();
  }, [topKey, apply, scene.nodes.length, props.insets, stageSize]);

  useImperativeHandle(
    ref,
    () => ({
      tidy() {
        if (!w.current) return;
        tidy(w.current);
        wake();
      },
      fitAll() {
        touched.current = true;
        fitAll();
      },
      zoomBy(k: number) {
        const c = canvas.current;
        if (!c) return;
        touched.current = true;
        view.current = zoomAt(view.current, { x: c.clientWidth / 2, y: c.clientHeight / 2 }, view.current.z * k);
        apply();
      },
      screenOf(id: string) {
        const body = w.current?.byId.get(id);
        if (!body) return null;
        const v = view.current;
        return { x: body.x * v.z + v.x, y: body.y * v.z + v.y, r: body.r * v.z };
      },
    }),
    [fitAll, wake, apply],
  );

  // ——— Pointer: drag a bubble, pan the background, scroll to zoom ———
  const gesture = useRef<{ kind: "node" | "pan"; id?: string; dx: number; dy: number; moved: number; start: { x: number; y: number } } | null>(null);
  const local = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const toWorld = (p: { x: number; y: number }) => ({ x: (p.x - view.current.x) / view.current.z, y: (p.y - view.current.y) / view.current.z });

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button, [data-no-drag]")) return;
    const p = local(event);
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-node]");
    const body = el?.dataset.node ? w.current?.byId.get(el.dataset.node) : undefined;
    if (body) {
      const wp = toWorld(p);
      gesture.current = { kind: "node", id: body.id, dx: body.x - wp.x, dy: body.y - wp.y, moved: 0, start: p };
      held.current = body.id;
      el?.classList.add("lm-held");
      wake();
    } else {
      gesture.current = { kind: "pan", dx: p.x - view.current.x, dy: p.y - view.current.y, moved: 0, start: p };
      canvas.current?.classList.add("lm-panning");
    }
    canvas.current?.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const p = local(event);
    if (!g) {
      const el = (event.target as HTMLElement).closest<HTMLElement>("[data-node]");
      const node = el?.dataset.node ? byId.get(el.dataset.node) : undefined;
      props$.current.onHover(node?.kind === "task" || node?.kind === "person" ? node : null);
      return;
    }
    g.moved = Math.max(g.moved, Math.hypot(p.x - g.start.x, p.y - g.start.y));
    if (g.moved >= 4) touched.current = true;
    if (g.kind === "node" && g.id) {
      const body = w.current?.byId.get(g.id);
      if (!body) return;
      const wp = toWorld(p);
      body.x = wp.x + g.dx;
      body.y = wp.y + g.dy;
      body.vx = body.vy = 0;
      wake();
    } else {
      view.current = { ...view.current, x: p.x - g.dx, y: p.y - g.dy };
      apply();
    }
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    gesture.current = null;
    canvas.current?.classList.remove("lm-panning");
    if (!g) return;
    const p = local(event);
    if (g.kind === "node" && g.id) {
      nodeEls.current.get(g.id)?.classList.remove("lm-held");
      held.current = null;
      const current = w.current;
      const node = byId.get(g.id);
      if (g.moved < 4) {
        if (node) props$.current.onClick(node, p);
      } else if (current) {
        drop(current, g.id);
        const body = current.byId.get(g.id);
        if (body) props$.current.onDrop(g.id, body.off);
      }
      wake();
    } else if (g.moved < 4) props$.current.onBackground();
  };
  const onWheel = useCallback(
    (event: WheelEvent) => {
      event.preventDefault();
      touched.current = true;
      view.current = zoomAt(view.current, local(event), view.current.z * Math.exp(-event.deltaY * 0.0016));
      apply();
    },
    [apply],
  );
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [onWheel]);

  const setNode = (id: string) => (el: HTMLElement | null) => {
    if (el) nodeEls.current.set(id, el);
    else nodeEls.current.delete(id);
  };
  const setLink = (id: string) => (el: SVGPathElement | null) => {
    if (el) linkEls.current.set(id, el);
    else linkEls.current.delete(id);
  };
  const setPill = (id: string) => (el: HTMLElement | null) => {
    if (el) pillEls.current.set(id, el);
    else pillEls.current.delete(id);
  };

  const dim = (node: SceneNode | undefined) => {
    if (!lit || !node) return 1;
    if (lit.has(node.id)) return 1;
    if (needs && node.kind === "root") return 1;
    if (needs && node.kind === "person" && node.person?.you) return 1;
    return node.kind === "person" || node.kind === "root" ? 0.35 : 0.28;
  };
  const linkOpacity = (link: { from: string; to: string }) => (lit && !(lit.has(link.from) && lit.has(link.to)) ? 0.3 : 1);

  return (
    <div
      ref={canvas}
      className="lm-dots lm-stage absolute inset-0 cursor-grab touch-none overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => !gesture.current && props$.current.onHover(null)}
      data-testid="linear-map-bubbles-stage"
    >
      <div ref={worldEl} className="absolute top-0 left-0 origin-top-left">
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
          {scene.links.map((link) => (
            <LinkPath
              key={link.id}
              link={link}
              setRef={setLink(link.id)}
              opacity={linkOpacity(link)}
              from={byId.get(link.from)}
              to={byId.get(link.to)}
              whole={link.kind !== "member" || focus.people.has(link.from) || focus.root === link.to}
              lit={path.has(link.id)}
            />
          ))}
          {!lit &&
            conflictLinks.map((c) => (
              <path
                key={c.id}
                ref={setLink(c.id)}
                data-ends={`${c.from}|${c.to}`}
                data-bend="0.12"
                fill="none"
                strokeWidth={1.4}
                strokeDasharray="4 3"
                className={c.overlap.lockfileOnly ? "stroke-attention/70" : "stroke-danger"}
              />
            ))}
        </svg>
        {!lit &&
          conflictLinks.map((c) => (
            <span
              key={c.id}
              ref={setPill(c.id)}
              title={c.overlap.files.join("\n")}
              className={cx(
                "absolute top-0 left-0 inline-flex h-[18px] items-center gap-1 rounded-full border bg-bg px-1.5 text-[10.5px] whitespace-nowrap",
                c.overlap.lockfileOnly ? "border-attention/50 text-attention" : "border-danger/50 text-danger",
              )}
            >
              <GitCompareArrows size={10} />
              {c.overlap.files.length} file{c.overlap.files.length === 1 ? "" : "s"}
            </span>
          ))}
        {scene.nodes.map((node) =>
          node.kind === "root" ? (
            <Root key={node.id} node={node} setRef={setNode(node.id)} opacity={dim(node)} onPlus={props.onPlus} />
          ) : node.kind === "person" ? (
            <PersonBubble key={node.id} node={node} setRef={setNode(node.id)} opacity={dim(node)} />
          ) : node.kind === "milestone" ? (
            <DoneMilestone key={node.id} node={node} setRef={setNode(node.id)} opacity={lit ? 0.28 : 1} />
          ) : (
            <TaskBubble key={node.id} node={node} setRef={setNode(node.id)} opacity={dim(node)} place={places.get(node.id)} needs={needs} waitedOn={waiting.has(node.id)} />
          ),
        )}
        <span ref={ringEl} className="pointer-events-none absolute top-0 left-0 hidden rounded-full border-2 border-accent" />
      </div>
    </div>
  );
});

/**
 * A link. Only a project's lead keeps a full line to it; a member's is a short stub pointing the
 * way, whole while that person is hovered or picked or the project selected. Every link but the
 * lead's is quiet; the branches to the task hovered or selected stand out.
 */
function LinkPath({
  link,
  setRef,
  opacity,
  from,
  to,
  whole,
  lit,
}: {
  link: SceneLink;
  setRef: (el: SVGPathElement | null) => void;
  opacity: number;
  from?: SceneNode;
  to?: SceneNode;
  whole: boolean;
  lit: boolean;
}) {
  const look: Record<SceneLink["kind"], { stroke: string; width: number; dash?: string; base: number }> = {
    branch: { stroke: link.faded ? "#3a3a42" : from?.kind === "task" ? "#5a5a63" : "#45454e", width: from?.kind === "task" ? 1.3 : 1.1, base: 0.8 },
    lead: { stroke: "#6a6fc4", width: 2.2, base: 0.85 },
    member: { stroke: "#5a5a63", width: 1.3, dash: whole ? "6 4" : undefined, base: whole ? 0.6 : 0.4 },
    loose: { stroke: "#45454e", width: 1.1, dash: "2 3", base: 0.5 },
  };
  const s = lit ? { stroke: "#7b83f6", width: 1.8, base: 1 } : look[link.kind];
  return (
    <path
      ref={setRef}
      data-ends={`${link.from}|${link.to}`}
      data-pa={from ? ringOf(from) + (from.kind === "person" ? 8 : 0) : 0}
      data-pb={to ? ringOf(to) : 0}
      data-stub={link.kind === "member" && !whole ? 26 : undefined}
      data-route={link.kind === "lead" || (link.kind === "member" && whole) ? 1 : undefined}
      fill="none"
      stroke={s.stroke}
      strokeWidth={s.width}
      strokeDasharray={"dash" in s ? s.dash : undefined}
      style={{ opacity: s.base * opacity }}
    />
  );
}

/** A project's root: its name, done/total and its progress on the outline, its lead's face, what needs you. */
function Root({ node, setRef, opacity, onPlus }: { node: SceneNode; setRef: (el: HTMLElement | null) => void; opacity: number; onPlus: StageProps["onPlus"] }) {
  if (!node.root) return null;
  const { summary, done, total, needs, lead } = node.root;
  const r = node.r;
  const size = 2 * r;
  const c = 2 * Math.PI * (r - 1);
  const pct = total > 0 ? done / total : 0;
  return (
    <div ref={setRef} data-node={node.id} className="group/root absolute top-0 left-0 cursor-pointer" style={{ width: size, height: size, opacity }} title={`Open the chat of ${summary.name}`} data-testid="linear-map-bubble-root">
      <div className="absolute inset-0 rounded-full bg-panel transition-colors group-hover/root:bg-hover" />
      <svg className="pointer-events-none absolute inset-0" width={size} height={size} aria-hidden>
        <circle cx={r} cy={r} r={r - 1} fill="none" stroke="#34343a" strokeWidth={1} />
        {pct > 0 && <circle cx={r} cy={r} r={r - 1} fill="none" stroke="#7b83f6" strokeWidth={2.5} strokeLinecap="round" strokeDasharray={`${pct * c} ${c}`} transform={`rotate(-90 ${r} ${r})`} className="lm-ring" />}
      </svg>
      {lead && (
        <span
          className={cx(
            "absolute top-0 left-1/2 grid h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden rounded-full border border-bg text-[7.5px] font-semibold",
            lead.you ? "bg-[#2b2e63] text-fg" : "bg-hover text-muted",
          )}
          title={`Lead: ${lead.you ? "you" : lead.name}`}
        >
          {lead.avatar ? <img src={lead.avatar} alt="" draggable={false} className="h-full w-full object-cover" /> : lead.initials}
        </span>
      )}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-1 text-center">
        <span className="line-clamp-3 text-[11px] leading-[14px] font-medium text-fg" style={{ maxWidth: 1.55 * r }}>
          {summary.name}
        </span>
        <span className="mt-0.5 text-[10.5px] leading-[13px] text-fg tabular-nums">
          {done}/{total}
        </span>
        {needs > 0 && <span className="text-[10px] leading-[13px] text-attention">{needs} needs you</span>}
      </div>
      <button
        type="button"
        className="absolute z-10 hidden h-6 w-6 place-items-center rounded-full border border-accent bg-accent text-white shadow-[0_0_0_3px_var(--color-bg)] group-hover/root:grid"
        style={{ left: r + (r + 4) * Math.SQRT1_2 - 12, top: r + (r + 4) * Math.SQRT1_2 - 12 }}
        title={`Start a task in ${summary.name}`}
        onClick={(event) => {
          event.stopPropagation();
          const rect = (event.currentTarget.closest(".lm-stage") as HTMLElement | null)?.getBoundingClientRect();
          onPlus(node, { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) });
        }}
        data-testid="linear-map-bubble-plus"
      >
        <Plus size={13} />
      </button>
    </div>
  );
}

function PersonBubble({ node, setRef, opacity }: { node: SceneNode; setRef: (el: HTMLElement | null) => void; opacity: number }) {
  if (!node.person) return null;
  const { person } = node;
  const size = 2 * node.r;
  return (
    <div ref={setRef} data-node={node.id} className="absolute top-0 left-0 cursor-pointer" style={{ width: size, height: size, opacity }} data-testid="linear-map-bubble-person">
      <span className={cx("pointer-events-none absolute rounded-full border", person.you ? "border-accent/50" : "border-line")} style={{ inset: -8 }} />
      <div className={cx("lm-float flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-full border text-center", person.you ? "border-accent/60 bg-[#22244a]" : "border-line-strong bg-panel")}>
        {person.avatar ? (
          <img src={person.avatar} alt="" draggable={false} className="h-5 w-5 rounded-full object-cover" />
        ) : (
          <span className={cx("leading-[17px] font-semibold text-fg", person.you ? "text-[16px]" : "text-[13px]")}>{person.initials}</span>
        )}
        <span className="max-w-[92%] truncate text-[10.5px] leading-[13px] text-fg/90">{person.you ? "You" : person.name.split(" ")[0]}</span>
      </div>
    </div>
  );
}

/** A milestone finished before the window: one bubble with its count. */
function DoneMilestone({ node, setRef, opacity }: { node: SceneNode; setRef: (el: HTMLElement | null) => void; opacity: number }) {
  if (!node.milestone) return null;
  return (
    <div ref={setRef} data-node={node.id} className="absolute top-0 left-0" style={{ width: 2 * node.r, height: 2 * node.r, opacity }} title={`${node.milestone.name}: ${node.milestone.count} tasks, all done`}>
      <div className="grid h-full w-full place-items-center rounded-full border border-[#4a4a6a] bg-[#1b1b22] text-[9px] text-muted tabular-nums">{node.milestone.count}</div>
    </div>
  );
}

const LIVE_LOOK: Record<string, { fill: string; stroke: string; icon: (s: number) => ReactNode; cls?: string }> = {
  working: { fill: "rgba(88,166,255,.13)", stroke: "rgba(88,166,255,.6)", icon: (s) => <LoaderCircle size={s} className="lm-spin animate-spin text-working" /> },
  starting: { fill: "rgba(88,166,255,.13)", stroke: "rgba(88,166,255,.6)", icon: (s) => <LoaderCircle size={s} className="lm-spin animate-spin text-working" /> },
  you: { fill: "rgba(240,181,69,.16)", stroke: "rgba(240,181,69,.8)", icon: (s) => <MessageCircleQuestion size={s} className="text-attention" />, cls: "lm-you" },
  ci: { fill: "rgba(240,99,99,.12)", stroke: "rgba(240,99,99,.6)", icon: (s) => <CircleX size={s} className="text-danger" /> },
  idle: { fill: "rgba(255,255,255,.05)", stroke: "#4a4a52", icon: (s) => <Pause size={s} className="text-muted" /> },
};

/** The task's number inside its bubble ("412" for ENG-412), sized to fit. */
function BubbleNumber({ identifier, r }: { identifier: string; r: number }) {
  const text = shortNumber(identifier);
  const size = text.length >= 4 ? 5.8 : 7.5;
  return (
    <span className="pointer-events-none font-mono leading-none font-semibold tabular-nums" style={{ fontSize: Math.min(size, r * 0.85) }}>
      {text}
    </span>
  );
}

/** Linear's "in progress" glyph, for a task whose agent is not on this machine. */
function ProgressGlyph({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-label="In Progress">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="#a0a0a8" strokeWidth="1.5" />
      <path d="M7 7 L7 3.5 A3.5 3.5 0 0 1 7 10.5 Z" fill="#a0a0a8" />
    </svg>
  );
}

function TaskBubble({
  node,
  setRef,
  opacity,
  place,
  needs,
  waitedOn,
}: {
  node: SceneNode;
  setRef: (el: HTMLElement | null) => void;
  opacity: number;
  place: Place | undefined;
  needs: boolean;
  waitedOn: boolean;
}) {
  const task = node.task;
  if (!task) return null;
  const r = node.r;
  const size = 2 * r;
  let body: ReactNode;
  let ring: ReactNode = null;
  if (task.look === "live") {
    const look = LIVE_LOOK[task.kind] ?? LIVE_LOOK.idle;
    body = (
      <div className={cx("grid h-full w-full place-items-center rounded-full border", look.cls)} style={{ backgroundColor: look.fill, borderColor: look.stroke }}>
        {look.icon(8)}
      </div>
    );
    if (task.board && task.board.total > 0) {
      const R = r + 4;
      const c = 2 * Math.PI * R;
      ring = (
        <svg className="pointer-events-none absolute -rotate-90 overflow-visible" style={{ left: -4, top: -4 }} width={2 * R} height={2 * R} aria-hidden>
          <circle cx={R} cy={R} r={R} fill="none" stroke="#2c2c33" strokeWidth={2} />
          <circle cx={R} cy={R} r={R} fill="none" stroke="#4cc38a" strokeWidth={2} strokeLinecap="round" strokeDasharray={`${(task.board.done / task.board.total) * c} ${c}`} className="lm-ring" />
        </svg>
      );
    }
  } else if (task.look === "mate") {
    body = (
      <div className="relative grid h-full w-full place-items-center rounded-full border border-line-strong bg-white/[0.04] text-muted">
        <BubbleNumber identifier={task.identifier} r={r} />
        <span className="absolute -bottom-1 -left-1 grid place-items-center rounded-full bg-bg">
          <ProgressGlyph size={9} />
        </span>
      </div>
    );
  } else if (task.look === "done") {
    body = (
      <div className="relative grid h-full w-full place-items-center rounded-full border border-success/45 bg-success/15 text-success/80">
        <BubbleNumber identifier={task.identifier} r={r} />
        <span className="absolute -right-1 -bottom-1 grid h-[10px] w-[10px] place-items-center rounded-full bg-success/70 text-bg">
          <Check size={7} strokeWidth={3} />
        </span>
      </div>
    );
  } else if (task.look === "ready") {
    body = (
      <div className="grid h-full w-full place-items-center rounded-full border border-dashed border-success/80 bg-success/[0.06] text-success">
        <BubbleNumber identifier={task.identifier} r={r} />
      </div>
    );
  } else {
    body = (
      <div className="relative grid h-full w-full place-items-center rounded-full border border-dashed border-[#5a5a63] text-muted">
        <BubbleNumber identifier={task.identifier} r={r} />
        <span className="absolute -right-1 -bottom-1 grid h-[10px] w-[10px] place-items-center rounded-full border border-[#5a5a63] bg-bg text-faint">
          <Lock size={6} />
        </span>
      </div>
    );
  }
  const badge = task.initials && r >= 8 ? (
    <span className="absolute -top-2 -right-2 grid h-[15px] w-[15px] place-items-center rounded-full border border-bg bg-hover text-[7.5px] font-semibold text-muted">{task.initials}</span>
  ) : null;
  return (
    <div
      ref={setRef}
      data-node={node.id}
      className="absolute top-0 left-0 cursor-pointer rounded-full"
      style={{ width: size, height: size, opacity }}
      data-testid="linear-map-bubble-task"
      data-task={task.identifier}
      data-task-menu={task.identifier}
    >
      {body}
      {ring}
      {badge}
      {waitedOn && (
        // Outside the Board ring and over it, so that it shows on every bubble.
        <span
          className="pointer-events-none absolute rounded-full border-2 border-accent"
          style={{ inset: -((ring ? 6 : 2) + 4) }}
          data-testid="linear-map-bubble-waiting"
        />
      )}
      {task.label && (
        <TaskLabel label={task.label} half={r} r={r + (ring ? 6 : 2)} place={place ?? { side: sideOf(task.angle), push: 0 }} priority={needs && task.kind === "you" ? task.priority : 0} dimmed={task.look !== "live"} />
      )}
    </div>
  );
}

/** A task's id (and "→ N"), on the side the label placement gave, relative to the bubble's box. */
function TaskLabel({ label, half, r, place, priority, dimmed }: { label: string; half: number; r: number; place: Place; priority: number; dimmed: boolean }) {
  const [id, rest] = label.split(" → ");
  const w = labelWidth(label, priority > 0);
  // The label's box from the bubble's centre (as the placement computed it), in the bubble's box.
  const box = boxOf({ id: "", x: half, y: half, r, w, h: LABEL_HEIGHT, prefer: place.side, first: false }, place.side, place.push);
  return (
    <div
      className="pointer-events-none absolute flex items-center gap-1 rounded bg-bg/80 px-1 font-mono text-[10.5px] leading-[14px] whitespace-nowrap"
      style={{ left: box.x0, top: box.y0, width: w, height: LABEL_HEIGHT }}
    >
      {priority > 0 && <PriorityGlyph priority={priority} />}
      <span className={dimmed ? "text-faint" : "text-muted"}>{id.startsWith("new:") ? "New task" : id}</span>
      {rest && <span className="font-sans text-faint">→ {rest}</span>}
    </div>
  );
}
