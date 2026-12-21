// A task's Linear and GitHub, one click away: the Linear mark opens the issue; the GitHub mark,
// coloured by its PR's state (greyed before any PR, red when CI fails or it conflicts, green with a
// check when CI passes, amber with a spinning loader while CI runs, violet once merged), opens the
// PR, or lists them when there are several. Monochrome marks drawn inline: Lucide has no logos.

import type { PrInfo } from "@chauffeur/protocol";
import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "@chauffeur/core/components/ui";
import { openExternal } from "@chauffeur/core/lib/native";
import { github, type GithubState, prLine } from "../lib/prs";

export function LinearMark({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z" />
    </svg>
  );
}

export function GithubMark({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

/** The GitHub mark's colour for each state, from the theme's tokens. */
export const STATE_TONE: Record<GithubState, string> = {
  none: "text-faint opacity-40",
  failing: "text-danger",
  conflicts: "text-danger",
  pending: "text-attention",
  draft: "text-muted",
  passing: "text-success",
  merged: "text-accent",
  closed: "text-faint",
};

function Badge({ state }: { state: GithubState }) {
  if (state === "passing")
    return (
      <span className="absolute -right-[3px] -bottom-[3px] grid h-[8px] w-[8px] place-items-center rounded-full bg-success text-bg">
        <Check size={6} strokeWidth={4} />
      </span>
    );
  if (state === "pending")
    return (
      <span className="absolute -right-[3px] -bottom-[3px] grid h-[8px] w-[8px] place-items-center rounded-full bg-bg text-attention">
        <LoaderCircle size={8} className="lm-spin animate-spin" />
      </span>
    );
  return null;
}

const button = "relative grid h-[18px] w-[18px] shrink-0 place-items-center rounded outline-none focus-visible:ring-1 focus-visible:ring-accent";

/**
 * The Linear and GitHub marks of a task. `static`: shown, not clickable (a card that follows the
 * pointer).
 */
export function TaskLinks({ url, prs, size = 12, className, inert = false }: { url: string; prs: readonly PrInfo[] | undefined; size?: number; className?: string; inert?: boolean }) {
  const state = github(prs);
  const [list, setList] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!list) return;
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setList(false);
    };
    const key = (event: KeyboardEvent) => event.key === "Escape" && setList(false);
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [list]);
  const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
  return (
    <span ref={box} className={cx("relative inline-flex items-center gap-0.5", className)} onPointerDown={stop} onClick={stop} data-no-drag data-testid="linear-map-task-links">
      <button
        type="button"
        tabIndex={inert ? -1 : 0}
        disabled={inert}
        title="Open in Linear"
        aria-label="Open in Linear"
        onClick={() => void openExternal(url)}
        className={cx(button, "text-muted", !inert && "hover:bg-hover hover:text-fg")}
      >
        <LinearMark size={size} />
      </button>
      <button
        type="button"
        tabIndex={inert ? -1 : 0}
        disabled={inert || state.state === "none"}
        title={state.title}
        aria-label={`GitHub: ${state.title}`}
        onClick={() => {
          if (state.items.length === 1 && state.items[0].url) void openExternal(state.items[0].url);
          else if (state.items.length > 1) setList(!list);
        }}
        className={cx(button, STATE_TONE[state.state], state.state !== "none" && !inert && "hover:bg-hover")}
        data-state={state.state}
        data-testid="linear-map-github"
      >
        <GithubMark size={size} />
        <Badge state={state.state} />
      </button>
      {list && (
        <span className="absolute top-full left-0 z-40 mt-1 flex w-max min-w-[240px] flex-col rounded-lg border border-line bg-panel p-1 text-[11.5px] whitespace-nowrap shadow-[0_8px_30px_rgba(0,0,0,.45)]" role="menu">
          {state.items.map((item) => (
            <button
              key={`${item.repo}#${item.number}`}
              type="button"
              role="menuitem"
              disabled={!item.url}
              onClick={() => {
                setList(false);
                if (item.url) void openExternal(item.url);
              }}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-fg hover:bg-hover"
            >
              <span className={cx("relative inline-grid", STATE_TONE[item.state])}>
                <GithubMark size={12} />
              </span>
              <span className="min-w-0 flex-1 truncate">{prLine(item)}</span>
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
