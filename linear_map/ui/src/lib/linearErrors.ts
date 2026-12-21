// How a failed Linear read is shown: a Linear that is not set up gets its own screen, one that
// does not answer keeps the tickets last read under a banner.

export type LinearFailure = { kind: "not_connected" | "unreachable"; message: string };

export function linearFailure(message: string): LinearFailure {
  const text = message.toLowerCase();
  const notConnected =
    text.includes("no linear api key") || text.includes("linear is turned off") || text.includes("authentication") || text.includes("401");
  return { kind: notConnected ? "not_connected" : "unreachable", message };
}
