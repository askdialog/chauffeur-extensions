import { describe, expect, test } from "bun:test";
import {
  askProjectAgentMessage,
  contextReason,
  nextTiming,
  nudgeMessage,
  progressReason,
  repeatedFailureReason,
  STUCK_CONTEXT_PERCENT,
  STUCK_REPEATED_FAILURES,
  STUCK_WORKING_MINUTES,
} from "./stuck";

const MIN = 60_000;

describe("progress", () => {
  test("working past the threshold without a Board step: stuck", () => {
    let timing = nextTiming(undefined, true, "1/5", 0);
    expect(progressReason(timing, (STUCK_WORKING_MINUTES - 1) * MIN)).toBeNull();
    timing = nextTiming(timing, true, "1/5", 10 * MIN);
    expect(progressReason(timing, 24 * MIN)).toBe("No Board progress for 24 min");
  });

  test("a step done, or the agent stopping, starts over", () => {
    let timing = nextTiming(undefined, true, "1/5", 0);
    timing = nextTiming(timing, true, "2/5", 15 * MIN);
    expect(progressReason(timing, 30 * MIN)).toBeNull();
    timing = nextTiming(timing, false, "2/5", 31 * MIN);
    expect(progressReason(timing, 60 * MIN)).toBeNull();
    timing = nextTiming(timing, true, "2/5", 61 * MIN);
    expect(timing.workingSince).toBe(61 * MIN);
  });
});

describe("repeatedFailureReason", () => {
  const fail = (command: string) => ({ name: "Bash", command, failed: true });
  const ok = (command: string) => ({ name: "Bash", command, failed: false });

  test("the same command failing in a row, other tools between", () => {
    const runs = [fail("bun test"), { name: "Read", command: "", failed: false }, fail("bun test"), fail("bun test")];
    expect(repeatedFailureReason(runs)).toBe(`\`bun test\` failed ${STUCK_REPEATED_FAILURES} times`);
  });

  test("a success, another command or fewer failures: not stuck", () => {
    expect(repeatedFailureReason([fail("bun test"), fail("bun test"), ok("bun test")])).toBeNull();
    expect(repeatedFailureReason([fail("bun test"), fail("bun lint"), fail("bun test")])).toBeNull();
    expect(repeatedFailureReason([fail("bun test"), fail("bun test")])).toBeNull();
    expect(repeatedFailureReason([])).toBeNull();
  });

  test("a long command is cut", () => {
    const long = `bun test ${"x".repeat(80)}`;
    expect(repeatedFailureReason([fail(long), fail(long), fail(long)])).toContain("…` failed 3 times");
  });
});

describe("context", () => {
  test("past the threshold", () => {
    expect(contextReason(STUCK_CONTEXT_PERCENT - 1)).toBeNull();
    expect(contextReason(92.6)).toBe("Context 93 % full");
    expect(contextReason(null)).toBeNull();
  });
});

describe("messages", () => {
  test("nudge and the project agent's question carry the reasons", () => {
    expect(nudgeMessage(["Context 93 % full"])).toBe(
      "You seem stuck (Context 93 % full). Step back: say in two lines what blocks you, then change approach; if you need a decision from me, ask it.",
    );
    const text = askProjectAgentMessage({ identifier: "ENG-1", title: "Cart" }, ["`bun test` failed 3 times"], "I keep failing\non the cart test");
    expect(text).toContain("ENG-1 (Cart) seems stuck: `bun test` failed 3 times.");
    expect(text).toContain("> I keep failing\n> on the cart test");
  });
});
