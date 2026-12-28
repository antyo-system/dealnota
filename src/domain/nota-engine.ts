import {
  applyBuyerSpecificPrices,
  applyPriceMemory,
  applySellerConfirmation,
  buildBuyerPriceHoldPrompt,
  buildInvoiceCaption,
  buildReply1,
  createMemoryBuyerDirectory,
  draftFromParserOutput,
  findBuyerPriceHold,
  learnPricesFromDraft,
  missingPrices,
  parseSellerConfirmation,
  resolveBuyerOnDraft,
  toPdfReadyOrder,
  type BuyerDirectory,
  type DraftItem,
  type OrderDraft,
  type PdfReadyOrder,
} from "./auto-learn-order";
import {
  closeConversation,
  createConversationState,
  debounceWindowElapsed,
  enqueueIncomingMessage,
  flushDebounceBuffer,
  lockBufferAfterReply1,
  requestBotReply,
  DEFAULT_DEBOUNCE_MS,
  type ConversationState,
} from "./conversation-guard";
import {
  cancelOrder,
  confirmOrder,
  createLifecycleOrder,
  issueInvoice,
  markAwaitingConfirmation,
  markPaid,
  recordPartialPayment,
  recordRevision,
  type LifecycleOrder,
} from "./order-lifecycle";
import {
  createCreditLedger,
  isAdminWaNumber,
  type CreditLedger,
} from "./credit-ledger";
import { routeSellerInput } from "./input-router";
import {
  deterministicOrderParser,
  normalizeItemName,
  type OrderParserPort,
} from "./parser-contract";
import { createMemoryPriceStore, type PriceMemoryStore } from "./price-memory";
import { computeRemainingIdr } from "./order-schema";
import { formatIdr } from "./idr";

export type ItemPriceMemoryPort = {
  lookupItemPrice(
    tenantId: string,
    normalizedItemName: string,
  ): Promise<{
    tenantId: string;
    normalizedItemName: string;
    lastUnitPrice: number;
    updatedAt: number;
  } | null>;
  rememberItemPrice(record: {
    tenantId: string;
    normalizedItemName: string;
    lastUnitPrice: number;
    updatedAt: number;
  }): Promise<void>;
};

export type Clock = {
  now(): number;
};

export type EngineReply = {
  kind: "draft" | "invoice" | "blocked" | "prompt" | "command" | "ack";
  text: string;
  replyNumber: number | null;
  pdfReady: PdfReadyOrder | null;
  order: LifecycleOrder | null;
  lowQuotaWarning: boolean;
};

export type NotaEngine = {
  receiveForwarded(text: string): void;
  tick(): Promise<EngineReply | null>;
  sellerMessage(text: string): Promise<EngineReply>;
  handleIncoming(text: string, options?: { forwarded?: boolean }): Promise<EngineReply | null>;
  getReplyCount(): number;
  getDraft(): OrderDraft | null;
  getOrder(): LifecycleOrder | null;
  getConversation(): ConversationState;
};

export function createNotaEngine(input: {
  tenantId: string;
  tenantPhone?: string;
  clock: Clock;
  parser?: OrderParserPort;
  priceMemory?: PriceMemoryStore;
  buyers?: BuyerDirectory;
  credits?: CreditLedger;
  webEditUrl?: string;
  debounceMs?: number;
  adminWaNumbers?: readonly string[];
  findTenantByPhone?: (phone: string) => string | null;
  itemPrices?: ItemPriceMemoryPort;
}): NotaEngine {
  const parser = input.parser ?? deterministicOrderParser;
  const priceMemory = input.priceMemory ?? createMemoryPriceStore();
  const buyers = input.buyers ?? createMemoryBuyerDirectory();
  const credits = input.credits ?? createCreditLedger();
  credits.ensureTenant(input.tenantId);

  let conversation = createConversationState(
    input.tenantId,
    input.webEditUrl ?? "https://dealnota.com/edit/demo",
    input.debounceMs ?? DEFAULT_DEBOUNCE_MS,
  );
  let draft: OrderDraft | null = null;
  let order: LifecycleOrder | null = null;
  let orderSeq = 1;
  let pendingPriceHold = false;
  let buyerNameHint: string | null = null;

  function lowQuotaWarning(): boolean {
    return credits.isLowQuota(input.tenantId);
  }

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
        lowQuotaWarning: lowQuotaWarning(),
      };
    }
    const warning = lowQuotaWarning()
      ? `\nSisa kuota menipis: ${credits.getBalance(input.tenantId)} nota.`
      : "";
    return {
      kind,
      text: `${text}${warning}`,
      replyNumber: requested.decision.replyNumber,
      pdfReady,
      order,
      lowQuotaWarning: lowQuotaWarning(),
    };
  }

  async function fillMissingPricesFromStore(draft: OrderDraft): Promise<OrderDraft> {
    if (input.itemPrices === undefined) {
      return draft;
    }
    const items: DraftItem[] = [];
    for (const item of draft.items) {
      if (item.unitPriceIdr !== null && item.unitPriceIdr > 0) {
        items.push(item);
        continue;
      }
      const remembered = await input.itemPrices.lookupItemPrice(
        input.tenantId,
        normalizeItemName(item.name),
      );
      if (remembered === null) {
        items.push({ ...item, unitPriceIdr: null, priceSource: "missing" as const });
        continue;
      }
      items.push({
        ...item,
        unitPriceIdr: remembered.lastUnitPrice,
        priceSource: "tenant" as const,
      });
    }
    return { ...draft, items };
  }

  async function persistConfirmedPrices(currentDraft: OrderDraft): Promise<void> {
    if (input.itemPrices === undefined) {
      return;
    }
    for (const item of currentDraft.items) {
      if (item.unitPriceIdr === null || item.unitPriceIdr <= 0) {
        continue;
      }
      await input.itemPrices.rememberItemPrice({
        tenantId: input.tenantId,
        normalizedItemName: normalizeItemName(item.name),
        lastUnitPrice: item.unitPriceIdr,
        updatedAt: input.clock.now(),
      });
    }
  }

  async function parseOrderText(text: string): Promise<OrderDraft> {
    const parsed = await parser.parse(text);
    let next = draftFromParserOutput(parsed);
    next = resolveBuyerOnDraft(next, input.tenantId, buyers, buyerNameHint);
    next = applyPriceMemory(next, input.tenantId, priceMemory);
    next = await fillMissingPricesFromStore(next);
    return next;
  }

  async function issueConfirmedInvoice(currentDraft: OrderDraft): Promise<EngineReply> {
    const pdfReady = toPdfReadyOrder(currentDraft);
    learnPricesFromDraft(priceMemory, input.tenantId, currentDraft);
    await persistConfirmedPrices(currentDraft);
    order = createLifecycleOrder({
      id: `order-${orderSeq}`,
      tenantId: input.tenantId,
      isPreorder:
        currentDraft.notes !== null &&
        /besok|preorder|\bpo\b/i.test(currentDraft.notes),
      totalIdr: pdfReady.totalIdr,
      shortCode: `#${100 + orderSeq}`,
    });
    orderSeq += 1;
    order = markAwaitingConfirmation(order);
    order = confirmOrder(order);
    order = issueInvoice(order, input.clock.now());
    credits.deductInvoiceCredit({
      tenantId: input.tenantId,
      orderId: order.id,
      idempotencyKey: `invoice:${order.id}`,
      invoiced: order.invoicedAt !== null,
    });
    conversation = closeConversation(conversation);
    pendingPriceHold = false;
    return sendReply("invoice", buildInvoiceCaption(pdfReady), pdfReady);
  }

  async function handleRevisionOrConfirm(text: string): Promise<EngineReply> {
    if (draft === null) {
      throw new Error("no open draft");
    }

    if (pendingPriceHold) {
      const confirmation = parseSellerConfirmation(text, draft);
      if (confirmation.priceUpdates.length > 0) {
        draft = applySellerConfirmation(
          draft,
          confirmation,
          input.tenantId,
          buyers,
        );
      } else if (confirmation.confirmed || /^ok$/i.test(text.trim())) {
        draft = applyBuyerSpecificPrices(draft, input.tenantId, priceMemory);
      } else {
        return sendReply(
          "prompt",
          buildReply1(draft, conversation.webEditUrl),
          null,
        );
      }
      pendingPriceHold = false;
      if (missingPrices(draft)) {
        return sendReply(
          "prompt",
          buildReply1(draft, conversation.webEditUrl),
          null,
        );
      }
      return issueConfirmedInvoice(draft);
    }

    const confirmation = parseSellerConfirmation(text, draft);
    draft = applySellerConfirmation(
      draft,
      confirmation,
      input.tenantId,
      buyers,
    );
    draft = applyPriceMemory(draft, input.tenantId, priceMemory);
    draft = await fillMissingPricesFromStore(draft);

    if (order !== null) {
      order = recordRevision(order);
    }

    if (!confirmation.confirmed || missingPrices(draft)) {
      return sendReply(
        "prompt",
        buildReply1(draft, conversation.webEditUrl),
        null,
      );
    }

    const holds = findBuyerPriceHold(draft, input.tenantId, priceMemory);
    if (holds.length > 0 && confirmation.priceUpdates.length === 0) {
      pendingPriceHold = true;
      return sendReply("prompt", buildBuyerPriceHoldPrompt(holds), null);
    }

    return issueConfirmedInvoice(draft);
  }

  async function handleCommand(
    text: string,
    routed: ReturnType<typeof routeSellerInput>,
  ): Promise<EngineReply> {
    if (routed.kind !== "command") {
      throw new Error("expected command");
    }
    const command = routed.command;

    if (command.name === "ok") {
      return handleRevisionOrConfirm("OK");
    }

    if (command.name === "rekap") {
      return {
        kind: "command",
        text: "Rekap besok: buka tautan edit untuk daftar kirim.",
        replyNumber: null,
        pdfReady: null,
        order,
        lowQuotaWarning: lowQuotaWarning(),
      };
    }

    if (command.name === "piutang") {
      if (order === null || order.invoicedAt === null) {
        return {
          kind: "command",
          text: "Belum ada piutang terbuka.",
          replyNumber: null,
          pdfReady: null,
          order,
          lowQuotaWarning: lowQuotaWarning(),
        };
      }
      const remaining = computeRemainingIdr(order.totalIdr, order.paidAmountIdr);
      return {
        kind: "command",
        text: `Piutang ${order.shortCode}: sisa ${formatIdr(remaining)}.`,
        replyNumber: null,
        pdfReady: null,
        order,
        lowQuotaWarning: lowQuotaWarning(),
      };
    }

    if (command.name === "topup") {
      if (command.admin) {
        const sender = input.tenantPhone ?? "";
        if (!isAdminWaNumber(sender, input.adminWaNumbers ?? [])) {
          throw new Error("admin top-up is restricted to ADMIN_WA_NUMBERS");
        }
        if (command.phone === null || command.qty === null) {
          throw new Error("admin top-up requires phone and qty");
        }
        const targetTenant =
          input.findTenantByPhone?.(command.phone) ?? input.tenantId;
        credits.ensureTenant(targetTenant);
        const result = credits.grantAdminTopUp({
          tenantId: targetTenant,
          qty: command.qty,
          idempotencyKey: `admin-topup:${command.phone}:${command.qty}:${text}`,
        });
        return {
          kind: "command",
          text: result.alreadyProcessed
            ? `Top-up admin sudah diproses. Saldo ${result.balance} nota.`
            : `Top-up admin +${command.qty} nota. Saldo ${result.balance} nota.`,
          replyNumber: null,
          pdfReady: null,
          order,
          lowQuotaWarning: credits.isLowQuota(targetTenant),
        };
      }
      return {
        kind: "command",
        text: "Paket: Rp 50.000 / 20 nota, Rp 100.000 / 40 nota, Rp 250.000 / 100 nota.",
        replyNumber: null,
        pdfReady: null,
        order,
        lowQuotaWarning: lowQuotaWarning(),
      };
    }

    if (order === null) {
      throw new Error("no open order for this command");
    }

    if (command.name === "dp" || command.name === "bayar") {
      order = recordPartialPayment(order, command.amountIdr);
      const remaining = computeRemainingIdr(order.totalIdr, order.paidAmountIdr);
      return {
        kind: "command",
        text: `Tercatat ${formatIdr(command.amountIdr)}. Sisa ${formatIdr(remaining)}.`,
        replyNumber: null,
        pdfReady: null,
        order,
        lowQuotaWarning: lowQuotaWarning(),
      };
    }

    if (command.name === "lunas") {
      order = markPaid(order);
      return {
        kind: "command",
        text: `Nota ${order.shortCode} lunas.`,
        replyNumber: null,
        pdfReady: null,
        order,
        lowQuotaWarning: lowQuotaWarning(),
      };
    }

    if (command.name !== "batal") {
      throw new Error("unsupported command");
    }
    order = cancelOrder(order, command.reason);
    conversation = closeConversation(conversation);
    return {
      kind: "command",
      text: `Nota ${order.shortCode} dibatalkan.`,
      replyNumber: null,
      pdfReady: null,
      order,
      lowQuotaWarning: lowQuotaWarning(),
    };
  }

  return {
    receiveForwarded(text) {
      conversation = enqueueIncomingMessage(conversation, {
        tenantId: input.tenantId,
        text,
        receivedAt: input.clock.now(),
      });
    },
    async tick() {
      if (!debounceWindowElapsed(conversation, input.clock.now())) {
        return null;
      }

      const flushed = flushDebounceBuffer(conversation, input.clock.now());
      conversation = flushed.state;
      draft = await parseOrderText(flushed.mergedText);
      const reply = sendReply(
        "draft",
        buildReply1(draft, conversation.webEditUrl),
        null,
      );
      conversation = lockBufferAfterReply1(conversation);
      return reply;
    },
    async sellerMessage(text) {
      return handleRevisionOrConfirm(text);
    },
    async handleIncoming(text, options) {
      const routed = routeSellerInput(text, options);
      if (routed.kind === "command") {
        if (routed.command.name === "ok" && conversation.phase !== "revision") {
          throw new Error("OK is only valid during revision");
        }
        return handleCommand(text, routed);
      }

      if (conversation.phase === "revision") {
        return handleRevisionOrConfirm(routed.text);
      }

      buyerNameHint = routed.buyerNameHint;
      conversation = enqueueIncomingMessage(conversation, {
        tenantId: input.tenantId,
        text: routed.text,
        receivedAt: input.clock.now(),
      });
      return null;
    },
    getReplyCount() {
      return conversation.botReplyCount;
    },
    getDraft() {
      return draft;
    },
    getOrder() {
      return order;
    },
    getConversation() {
      return conversation;
    },
  };
}
