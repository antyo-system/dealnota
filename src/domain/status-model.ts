export const ORDER_LIFECYCLE_STATUSES = [
  "draft",
  "awaiting_confirmation",
  "confirmed",
  "cancelled",
] as const;
export type OrderLifecycleStatus = (typeof ORDER_LIFECYCLE_STATUSES)[number];

export const DELIVERY_STATUSES = ["pending", "delivered"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ALLOWED_ORDER_TRANSITIONS: Readonly<
  Record<OrderLifecycleStatus, readonly OrderLifecycleStatus[]>
> = {
  draft: ["awaiting_confirmation", "cancelled"],
  awaiting_confirmation: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  cancelled: [],
};

export function canTransitionOrder(
  from: OrderLifecycleStatus,
  to: OrderLifecycleStatus,
): boolean {
  return (ALLOWED_ORDER_TRANSITIONS[from] ?? []).includes(to);
}

export function paymentStatusFromAmounts(
  totalIdr: number,
  paidAmountIdr: number,
): PaymentStatus {
  if (paidAmountIdr <= 0) {
    return "unpaid";
  }
  if (paidAmountIdr >= totalIdr && totalIdr > 0) {
    return "paid";
  }
  return "partial";
}

export function invoiceBadge(input: {
  orderStatus: OrderLifecycleStatus;
  paymentStatus: PaymentStatus;
}): "BELUM BAYAR" | "CICILAN" | "LUNAS" | "DIBATALKAN" {
  if (input.orderStatus === "cancelled") {
    return "DIBATALKAN";
  }
  if (input.paymentStatus === "paid") {
    return "LUNAS";
  }
  if (input.paymentStatus === "partial") {
    return "CICILAN";
  }
  return "BELUM BAYAR";
}
