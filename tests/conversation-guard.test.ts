import { describe, expect, it } from "vitest";
import {
  createConversationState,
  debounceWindowElapsed,
  enqueueIncomingMessage,
  flushDebounceBuffer,
  lockBufferAfterReply1,
  requestBotReply,
} from "../src/domain/conversation-guard";

describe("conversation guard", () => {
  it("holds the debounce window until 5-8 seconds of inactivity", () => {
    let state = createConversationState("tenant-a", "https://notawa.app/edit/1");
    state = enqueueIncomingMessage(state, {
      tenantId: "tenant-a",
      text: "mawar 2 iket",
      receivedAt: 0,
    });

    expect(debounceWindowElapsed(state, 4_000)).toBe(false);
    expect(debounceWindowElapsed(state, 6_000)).toBe(true);

    const flushed = flushDebounceBuffer(state, 6_000);
    expect(flushed.mergedText).toBe("mawar 2 iket");
  });

  it("locks the buffer immediately after Reply #1", () => {
    let state = createConversationState("tenant-a", "https://notawa.app/edit/1");
    state = enqueueIncomingMessage(state, {
      tenantId: "tenant-a",
      text: "mawar 2 iket",
      receivedAt: 0,
    });
    state = lockBufferAfterReply1(state);
    expect(state.locked).toBe(true);
    expect(() =>
      enqueueIncomingMessage(state, {
        tenantId: "tenant-a",
        text: "Bu Sari",
        receivedAt: 1_000,
      }),
    ).toThrow(/locked/);
  });

  it("blocks a 4th bot reply and points to the web edit link", () => {
    let state = createConversationState("tenant-a", "https://notawa.app/edit/1");
    for (let i = 0; i < 3; i += 1) {
      const requested = requestBotReply(state);
      expect(requested.decision.allowed).toBe(true);
      state = requested.state;
    }

    const blocked = requestBotReply(state);
    expect(blocked.decision.allowed).toBe(false);
    if (!blocked.decision.allowed) {
      expect(blocked.decision.webEditUrl).toBe("https://notawa.app/edit/1");
      expect(blocked.decision.message).toContain("https://notawa.app/edit/1");
    }
    expect(blocked.state.botReplyCount).toBe(3);
  });
});
