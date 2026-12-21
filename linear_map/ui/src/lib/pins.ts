// What the user pinned, in their order: projects and tasks. A task without a project is pinned on
// its own (one task, one chat); a task of a project shows in its project's tree, never alone.

export type Pin = { kind: "project" | "task"; id: string; title: string };

export const MAX_SHORTCUT = 9;

export function isPinned(pins: readonly Pin[], kind: Pin["kind"], id: string): boolean {
  return pins.some((pin) => pin.kind === kind && pin.id === id);
}

export function withPin(pins: readonly Pin[], pin: Pin): Pin[] {
  return isPinned(pins, pin.kind, pin.id) ? [...pins] : [...pins, pin];
}

export function withoutPin(pins: readonly Pin[], kind: Pin["kind"], id: string): Pin[] {
  return pins.filter((pin) => !(pin.kind === kind && pin.id === id));
}

/** The pin moved by `by` places (−1 up, +1 down), kept within the list. */
export function movePin(pins: readonly Pin[], index: number, by: number): Pin[] {
  const to = Math.max(0, Math.min(pins.length - 1, index + by));
  if (to === index || index < 0 || index >= pins.length) return [...pins];
  const next = [...pins];
  const [moved] = next.splice(index, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The ⌘n that selects a pin, for the first nine. */
export function shortcutOf(pins: readonly Pin[], kind: Pin["kind"], id: string): number | null {
  const index = pins.findIndex((pin) => pin.kind === kind && pin.id === id);
  return index >= 0 && index < MAX_SHORTCUT ? index + 1 : null;
}

/** Pins as read back from the engine: anything malformed is dropped. */
export function readPins(value: unknown): Pin[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { kind, id, title } = item as Record<string, unknown>;
    if ((kind !== "project" && kind !== "task") || typeof id !== "string") return [];
    return [{ kind, id, title: typeof title === "string" ? title : id }];
  });
}
