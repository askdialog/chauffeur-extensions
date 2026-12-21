import { describe, expect, test } from "bun:test";
import { readSession } from "./stuck";

describe("readSession", () => {
  test("a working chat's repeated failures, its context and its last reply", () => {
    const fail = { kind: "tool", depth: 0, name: "Bash", input: { command: "bun test" }, result: { isError: true } };
    const chats = {
      a: {
        working: true,
        context: { usage: { percent: 95 } },
        items: [{ kind: "assistant", text: "Trying again", streaming: false, parentToolUseId: null }, fail, fail, fail],
      },
      b: { working: false, items: [fail, fail, fail] },
    };
    expect(readSession(chats)).toEqual({ reasons: ["`bun test` failed 3 times", "Context 95 % full"], lastReply: "Trying again" });
  });
});
