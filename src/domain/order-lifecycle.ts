import { computeRemainingIdr } from "./order-schema";
import { parseIndonesianIdr } from "./idr";
import {
  canTransitionOrder,
  paymentStatusFromAmounts,
  type DeliveryStatus,
  type OrderLifecycleStatus,
  type PaymentStatus,
} from "./status-model";

export type LifecycleOrder = {
  id: string;
  tenantId: string;
  orderStatus: OrderLifecycleStatus;
  deliveryStatus: DeliveryStatus;
  paymentStatus: PaymentStatus;
  invoicedAt: number | null;
  orderVersion: number;
  revisionCount: number;
  isPreorder: boolean;
  totalIdr: number;
  paidAmountIdr: number;
  cancellationReason: string | null;
  shortCode: string;
};

export function createLifecycleOrder(input: {
  id: string;
  tenantId: string;
  isPreorder: boolean;
  totalIdr: number;
  shortCode?: string;
}): LifecycleOrder {
  if (!Number.isInteger(input.totalIdr) || input.totalIdr < 0) {
    throw new Error("totalIdr must be a non-negative integer");
  }

  return {
    id: input.id,
    tenantId: input.tenantId,
    orderStatus: "draft",
    deliveryStatus: "pending",
    paymentStatus: "unpaid",
    invoicedAt: null,
    orderVersion: 1,
    revisionCount: 0,
    isPreorder: input.isPreorder,
    totalIdr: input.totalIdr,
    paidAmountIdr: 0,
    cancellationReason: null,
    shortCode: input.shortCode ?? "#100",
  };
}

function bump(order: LifecycleOrder): LifecycleOrder {
  return { ...order, orderVersion: order.orderVersion + 1 };
}

export function markAwaitingConfirmation(order: LifecycleOrder): LifecycleOrder {
  if (order.orderStatus === "awaiting_confirmation") {
    return order;
  }
  if (!canTransitionOrder(order.orderStatus, "awaiting_confirmation")) {
    throw new Error(
      `cannot transition from ${order.orderStatus} to awaiting_confirmation`,
    );
  }
  return bump({ ...order, orderStatus: "awaiting_confirmation" });
}

export function confirmOrder(order: LifecycleOrder): LifecycleOrder {
  if (order.orderStatus === "confirmed") {
    return order;
  }
  const ready =
    order.orderStatus === "draft" ? markAwaitingConfirmation(order) : order;
  if (!canTransitionOrder(ready.orderStatus, "confirmed")) {
    throw new Error(`cannot transition from ${ready.orderStatus} to confirmed`);
  }
  return bump({ ...ready, orderStatus: "confirmed" });
}

export function markDelivered(order: LifecycleOrder): LifecycleOrder {
  if (order.orderStatus === "cancelled") {
    throw new Error("cancelled orders cannot be marked delivered");
  }
  if (order.deliveryStatus === "delivered") {
    return order;
  }
  return bump({ ...order, deliveryStatus: "delivered" });
}

export function issueInvoice(
  order: LifecycleOrder,
  issuedAt: number,
): LifecycleOrder {
  if (order.orderStatus !== "confirmed") {
    throw new Error("invoice can be issued only after the order is confirmed");
  }
  if (order.invoicedAt !== null) {
    return order;
  }
  return bump({
    ...order,
    invoicedAt: issuedAt,
    paymentStatus: paymentStatusFromAmounts(order.totalIdr, order.paidAmountIdr),
  });
}

export function parsePaymentCommand(text: string): {
  kind: "dp" | "bayar" | "lunas" | "batal";
  amountIdr: number | null;
  reason: string | null;
} | null {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "lunas") {
    return { kind: "lunas", amountIdr: null, reason: null };
  }

  if (lower === "batal" || lower.startsWith("batal ")) {
    const reason = trimmed.slice(5).trim();
    return {
      kind: "batal",
      amountIdr: null,
      reason: reason.length > 0 ? reason : null,
    };
  }

  const paymentMatch = lower.match(/^(dp|bayar)\s+(.+)$/);
  if (
    !paymentMatch ||
    paymentMatch[1] === undefined ||
    paymentMatch[2] === undefined
  ) {
    return null;
  }

  const amountIdr = parseIndonesianIdr(paymentMatch[2]);
  if (amountIdr === null) {
    throw new Error("payment amount must be a positive integer IDR");
  }

  return {
    kind: paymentMatch[1] === "dp" ? "dp" : "bayar",
    amountIdr,
    reason: null,
  };
}

export function recordPartialPayment(
  order: LifecycleOrder,
  amountIdr: number,
): LifecycleOrder {
  if (order.orderStatus === "cancelled" || order.paymentStatus === "paid") {
    throw new Error("payments cannot be recorded for cancelled or paid orders");
  }
  if (!Number.isInteger(amountIdr) || amountIdr <= 0) {
    throw new Error("amountIdr must be a positive integer");
  }

  const paidAmountIdr = order.paidAmountIdr + amountIdr;
  if (paidAmountIdr > order.totalIdr) {
    throw new Error("payment exceeds remaining order balance");
  }

  computeRemainingIdr(order.totalIdr, paidAmountIdr);

  return bump({
    ...order,
    paidAmountIdr,
    paymentStatus: paymentStatusFromAmounts(order.totalIdr, paidAmountIdr),
  });
}

export function markPaid(order: LifecycleOrder): LifecycleOrder {
  if (order.orderStatus === "cancelled") {
    throw new Error("cancelled orders cannot be marked paid");
  }
  if (order.paymentStatus === "paid") {
    return order;
  }
  if (order.invoicedAt === null) {
    throw new Error("lunas is allowed only after the invoice is issued");
  }

  const remainingIdr = computeRemainingIdr(order.totalIdr, order.paidAmountIdr);
  const paidAmountIdr = order.paidAmountIdr + remainingIdr;
  return bump({
    ...order,
    paidAmountIdr,
    paymentStatus: "paid",
  });
}

export function cancelOrder(
  order: LifecycleOrder,
  reason: string | null,
): LifecycleOrder {
  if (order.paymentStatus === "paid") {
    throw new Error("paid orders cannot be cancelled");
  }
  if (!canTransitionOrder(order.orderStatus, "cancelled") && order.orderStatus !== "confirmed") {
    if (order.orderStatus === "cancelled") {
      return order;
    }
  }
  if (order.orderStatus === "cancelled") {
    return order;
  }
  if (
    order.orderStatus !== "draft" &&
    order.orderStatus !== "awaiting_confirmation" &&
    order.orderStatus !== "confirmed"
  ) {
    throw new Error(`cannot cancel order in status ${order.orderStatus}`);
  }
  return bump({
    ...order,
    orderStatus: "cancelled",
    cancellationReason: reason,
  });
}

export function recordRevision(order: LifecycleOrder): LifecycleOrder {
  return bump({
    ...order,
    revisionCount: order.revisionCount + 1,
  });
}
