export const DEFAULT_DEBOUNCE_MS = 10_000;
export const TARGET_BOT_REPLIES_PER_ORDER = 2;
export const MAX_BOT_REPLIES_PER_ORDER = 3;

export type ConversationPhase = "collecting" | "revision" | "closed";

export type BufferedMessage = {
  tenantId: string;
  text: string;
  receivedAt: number;
};

export type ConversationState = {
  tenantId: string;
  buffer: BufferedMessage[];
  lastMessageAt: number | null;
  locked: boolean;
  phase: ConversationPhase;
  botReplyCount: number;
  webEditUrl: string;
  debounceMs: number;
};

export type BotReplyDecision =
  | {
      allowed: true;
      replyNumber: number;
      remainingReplies: number;
    }
  | {
      allowed: false;
      reason: "reply_cap";
      webEditUrl: string;
      message: string;
    };

export function createConversationState(
  tenantId: string,
  webEditUrl: string,
  debounceMs = DEFAULT_DEBOUNCE_MS,
): ConversationState {
  return {
    tenantId,
    buffer: [],
    lastMessageAt: null,
    locked: false,
    phase: "collecting",
    botReplyCount: 0,
    webEditUrl,
    debounceMs,
  };
}

export function enqueueIncomingMessage(
  state: ConversationState,
  message: BufferedMessage,
): ConversationState {
  if (message.tenantId !== state.tenantId) {
    throw new Error("incoming message tenant_id must match conversation tenant_id");
  }
  if (state.locked || state.phase !== "collecting") {
    throw new Error("debounce buffer is locked after Reply #1");
  }

  return {
    ...state,
    buffer: [...state.buffer, message],
    lastMessageAt: message.receivedAt,
  };
}

export function debounceWindowElapsed(
  state: ConversationState,
  now: number,
): boolean {
  if (
    state.locked ||
    state.phase !== "collecting" ||
    state.lastMessageAt === null ||
    state.buffer.length === 0
  ) {
    return false;
  }
  return now - state.lastMessageAt >= state.debounceMs;
}

export function flushDebounceBuffer(
  state: ConversationState,
  now: number,
): { state: ConversationState; mergedText: string } {
  if (!debounceWindowElapsed(state, now)) {
    throw new Error("debounce window has not elapsed");
  }

  const mergedText = state.buffer.map((message) => message.text).join("\n");
  return {
    mergedText,
    state: {
      ...state,
      buffer: [],
    },
  };
}

export function lockBufferAfterReply1(
  state: ConversationState,
): ConversationState {
  return {
    ...state,
    locked: true,
    phase: "revision",
    buffer: [],
  };
}

export function closeConversation(state: ConversationState): ConversationState {
  return {
    ...state,
    locked: true,
    phase: "closed",
    buffer: [],
  };
}

export function requestBotReply(state: ConversationState): {
  state: ConversationState;
  decision: BotReplyDecision;
} {
  if (state.botReplyCount >= MAX_BOT_REPLIES_PER_ORDER) {
    return {
      state,
      decision: {
        allowed: false,
        reason: "reply_cap",
        webEditUrl: state.webEditUrl,
        message: `Batas 3 balasan bot tercapai. Lanjutkan revisi di ${state.webEditUrl}`,
      },
    };
  }

  const replyNumber = state.botReplyCount + 1;
  return {
    state: {
      ...state,
      botReplyCount: replyNumber,
    },
    decision: {
      allowed: true,
      replyNumber,
      remainingReplies: MAX_BOT_REPLIES_PER_ORDER - replyNumber,
    },
  };
}
