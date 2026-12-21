// The sessions of the working tasks, followed only while they work (as "Thinking…" is): each says
// whether its agent repeats a failing command or has nearly filled its context, and keeps its last
// reply for "Ask the project agent". Renders nothing.

import { useEffect, useMemo } from "react";
import { useWorkspaceSelector, useWorkspaceSession } from "@chauffeur/core/state/session";
import { readSession, type SessionView } from "../lib/stuck";
import { setSessionStuck } from "../state/map";
import type { Task } from "../state/tasks";

export function StuckProbes({ tasks }: { tasks: Map<string, Task> }) {
  const working = [...tasks.values()].filter((task) => task.status.kind === "working" && task.status.workspace);
  return (
    <>
      {working.map((task) => (
        <Probe key={task.issue.identifier} identifier={task.issue.identifier} workspace={task.status.workspace?.id ?? ""} />
      ))}
    </>
  );
}

function Probe({ identifier, workspace }: { identifier: string; workspace: string }) {
  const session = useWorkspaceSession(workspace);
  const chats = useWorkspaceSelector(session, (state) => state.chats) as unknown as Record<string, SessionView>;
  const read = useMemo(() => readSession(chats), [chats]);
  useEffect(() => {
    setSessionStuck(identifier, read.reasons.length > 0 || read.lastReply ? read : null);
  }, [identifier, read]);
  useEffect(() => () => setSessionStuck(identifier, null), [identifier]);
  return null;
}
