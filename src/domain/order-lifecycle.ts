import {
  canTransition,
  computeRemainingIdr,
  initialOrderStatus,
  type OrderStatus,
} from "./order-schema";
import { parseIndonesianIdr } from "./idr";

export type LifecycleOrder = {
  id: string;
  tenantId: string;
  status: OrderStatus;
  isPreorder: boolean;
  totalIdr: number;
  paidAmountIdr: number;
  cancellationReason: string | null;
};

export type PaymentRecord = {
  orderId: string;
  tenantId: string;
  amountIdr: number;
  idempotencyKey: string;
};

export function createLifecycleOrder(input: {
  id: string;
  tenantId: string;
  isPreorder: boolean;
  totalIdr: number;
}): LifecycleOrder {
  if (!Number.isInteger(input.totalIdr) || input.totalIdr < 0) {
    throw new Error("totalIdr must be a non-negative integer");
  }

  return {
    id: input.id,
    tenantId: input.tenantId,
    status: initialOrderStatus(input.isPreorder),
    isPreorder: input.isPreorder,
    totalIdr: input.totalIdr,
    paidAmountIdr: 0,
    cancellationReason: null,
  };
}

export function transitionOrder(
  order: LifecycleOrder,
  to: OrderStatus,
): LifecycleOrder {
  if (!canTransition(order.status, to)) {
    throw new Error(`cannot transition from ${order.status} to ${to}`);
  }
  return { ...order, status: to };
}

export function confirmOrder(order: LifecycleOrder): LifecycleOrder {
  if (order.status === "confirmed") {
    return order;
  }
  return transitionOrder(order, "confirmed");
}

export function markDelivered(order: LifecycleOrder): LifecycleOrder {
  return transitionOrder(order, "delivered");
}

export function issueInvoice(order: LifecycleOrder): LifecycleOrder {
  const invoiced = transitionOrder(order, "invoiced");
  if (invoiced.paidAmountIdr === invoiced.totalIdr && invoiced.totalIdr > 0) {
    return transitionOrder(invoiced, "paid");
  }
  if (invoiced.paidAmountIdr > 0) {
    return transitionOrder(invoiced, "partially_paid");
  }
  return invoiced;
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
  if (!paymentMatch || paymentMatch[1] === undefined || paymentMatch[2] === undefined) {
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
  if (order.status === "cancelled" || order.status === "paid") {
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

  if (order.status === "invoiced" || order.status === "partially_paid") {
    if (paidAmountIdr === order.totalIdr) {
      return {
        ...transitionOrder(order, "paid"),
        paidAmountIdr,
      };
    }
    const nextStatus =
      order.status === "partially_paid"
        ? order
        : transitionOrder(order, "partially_paid");
    return {
      ...nextStatus,
      paidAmountIdr,
    };
  }

  return {
    ...order,
    paidAmountIdr,
  };
}

export function markPaid(order: LifecycleOrder): LifecycleOrder {
  if (order.status === "cancelled") {
    throw new Error("cancelled orders cannot be marked paid");
  }
  if (order.status === "paid") {
    return order;
  }
  if (order.status !== "invoiced" && order.status !== "partially_paid") {
    throw new Error("lunas is allowed only after the invoice is issued");
  }

  const remainingIdr = computeRemainingIdr(order.totalIdr, order.paidAmountIdr);
  const paidAmountIdr = order.paidAmountIdr + remainingIdr;
  return {
    ...transitionOrder(order, "paid"),
    paidAmountIdr,
  };
}

export function cancelOrder(
  order: LifecycleOrder,
  reason: string | null,
): LifecycleOrder {
  if (order.status === "paid") {
    throw new Error("paid orders cannot be cancelled");
  }
  return {
    ...transitionOrder(order, "cancelled"),
    cancellationReason: reason,
  };
}
