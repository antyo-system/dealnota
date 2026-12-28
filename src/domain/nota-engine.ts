import {
  applyPriceMemory,
  applySellerConfirmation,
  buildInvoiceCaption,
  buildReply1,
  createMemoryBuyerDirectory,
  draftFromParserOutput,
  learnPricesFromDraft,
  missingPrices,
  parseSellerConfirmation,
  toPdfReadyOrder,
  type BuyerDirectory,
  type OrderDraft,
  type PdfReadyOrder,
} from "./auto-learn-order";
import {
  createConversationState,
  debounceWindowElapsed,
  enqueueIncomingMessage,
  flushDebounceBuffer,
  lockBufferAfterReply1,
  requestBotReply,
  type ConversationState,
} from "./conversation-guard";
import {
  confirmOrder,
  createLifecycleOrder,
  issueInvoice,
  markDelivered,
  type LifecycleOrder,
} from "./order-lifecycle";
import { createCreditLedger, type CreditLedger } from "./credit-ledger";
import {
  deterministicOrderParser,
  type OrderParserPort,
} from "./parser-contract";
import { createMemoryPriceStore, type PriceMemoryStore } from "./price-memory";

export type Clock = {
  now(): number;
};

export type EngineReply = {
  kind: "draft" | "invoice" | "blocked" | "prompt";
  text: string;
  replyNumber: number | null;
  pdfReady: PdfReadyOrder | null;
  order: LifecycleOrder | null;
};

export type NotaEngine = {
  receiveForwarded(text: string): void;
  tick(): EngineReply | null;
  sellerMessage(text: string): EngineReply;
  getReplyCount(): number;
  getDraft(): OrderDraft | null;
  getConversation(): ConversationState;
};

export function createNotaEngine(input: {
  tenantId: string;
  clock: Clock;
  parser?: OrderParserPort;
  priceMemory?: PriceMemoryStore;
  buyers?: BuyerDirectory;
  credits?: CreditLedger;
  webEditUrl?: string;
}): NotaEngine {
  const parser = input.parser ?? deterministicOrderParser;
  const priceMemory = input.priceMemory ?? createMemoryPriceStore();
  const buyers = input.buyers ?? createMemoryBuyerDirectory();
  const credits = input.credits ?? createCreditLedger();
  credits.ensureTenant(input.tenantId);

  let conversation = createConversationState(
    input.tenantId,
    input.webEditUrl ?? "https://notawa.app/edit/demo",
  );
  let draft: OrderDraft | null = null;
  let order: LifecycleOrder | null = null;
  let orderSeq = 1;

  function sendReply(
    kind: EngineReply["kind"],
    text: string,
    pdfReady: PdfReadyOrder | null,
  ): EngineReply {
    const requested = requestBotReply(conversation);
    conversation = requested.state;
    if (!requested.decision.allowed) {
      return {
        kind: "blocked",
        text: requested.decision.message,
        replyNumber: null,
        pdfReady: null,
        order,
      };
    }
    return {
      kind,
      text,
      replyNumber: requested.decision.replyNumber,
      pdfReady,
      order,
    };
  }

  function issueConfirmedInvoice(currentDraft: OrderDraft): EngineReply {
    const pdfReady = toPdfReadyOrder(currentDraft);
    learnPricesFromDraft(priceMemory, input.tenantId, currentDraft);
    order = createLifecycleOrder({
      id: `order-${orderSeq}`,
      tenantId: input.tenantId,
      isPreorder:
        currentDraft.notes !== null &&
        /besok|preorder|\bpo\b/i.test(currentDraft.notes),
      totalIdr: pdfReady.totalIdr,
    });
    orderSeq += 1;
    order = confirmOrder(order);
    order = markDelivered(order);
    order = issueInvoice(order);
    credits.deductInvoiceCredit({
      tenantId: input.tenantId,
      orderId: order.id,
      idempotencyKey: `invoice:${order.id}`,
      orderStatus: order.status,
    });
    return sendReply("invoice", buildInvoiceCaption(pdfReady), pdfReady);
  }

  return {
    receiveForwarded(text) {
      conversation = enqueueIncomingMessage(conversation, {
        tenantId: input.tenantId,
        text,
        receivedAt: input.clock.now(),
      });
    },
    tick() {
      if (!debounceWindowElapsed(conversation, input.clock.now())) {
        return null;
      }

      const flushed = flushDebounceBuffer(conversation, input.clock.now());
      conversation = flushed.state;

      const parsed = parser.parse(flushed.mergedText);
      draft = applyPriceMemory(
        draftFromParserOutput(parsed),
        input.tenantId,
        priceMemory,
      );

      const reply = sendReply("draft", buildReply1(draft), null);
      conversation = lockBufferAfterReply1(conversation);
      return reply;
    },
    sellerMessage(text) {
      if (draft === null) {
        throw new Error("no open draft");
      }

      const confirmation = parseSellerConfirmation(text, draft);
      draft = applySellerConfirmation(
        draft,
        confirmation,
        input.tenantId,
        buyers,
      );

      if (!confirmation.confirmed || missingPrices(draft)) {
        return sendReply("prompt", buildReply1(draft), null);
      }

      return issueConfirmedInvoice(draft);
    },
    getReplyCount() {
      return conversation.botReplyCount;
    },
    getDraft() {
      return draft;
    },
    getConversation() {
      return conversation;
    },
  };
}
