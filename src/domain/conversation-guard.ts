export const DEBOUNCE_MIN_MS = 5_000;
export const DEBOUNCE_MAX_MS = 8_000;
export const DEBOUNCE_FLUSH_MS = 6_000;
export const TARGET_BOT_REPLIES_PER_ORDER = 2;
export const MAX_BOT_REPLIES_PER_ORDER = 3;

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
  botReplyCount: number;
  webEditUrl: string;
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
): ConversationState {
  return {
    tenantId,
    buffer: [],
    lastMessageAt: null,
    locked: false,
    botReplyCount: 0,
    webEditUrl,
  };
}

export function enqueueIncomingMessage(
  state: ConversationState,
  message: BufferedMessage,
): ConversationState {
  if (message.tenantId !== state.tenantId) {
    throw new Error("incoming message tenant_id must match conversation tenant_id");
  }
  if (state.locked) {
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
  if (state.locked || state.lastMessageAt === null || state.buffer.length === 0) {
    return false;
  }
  const idleMs = now - state.lastMessageAt;
  return idleMs >= DEBOUNCE_FLUSH_MS && idleMs >= DEBOUNCE_MIN_MS;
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
  const nextState = {
    ...state,
    botReplyCount: replyNumber,
  };

  return {
    state: nextState,
    decision: {
      allowed: true,
      replyNumber,
      remainingReplies: MAX_BOT_REPLIES_PER_ORDER - replyNumber,
    },
  };
}
