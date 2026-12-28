import { z } from "zod";

export const ORDER_STATUSES = [
  "pending_check",
  "confirmed",
  "delivered",
  "invoiced",
  "partially_paid",
  "paid",
  "cancelled",
] as const;

export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const ParsedOrderItemSchema = z.object({
  name: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  unitPriceIdr: z.number().int().nonnegative(),
  sku: z.string().trim().min(1).optional(),
  unit: z.string().trim().min(1).optional(),
});
export type ParsedOrderItem = z.infer<typeof ParsedOrderItemSchema>;

export const ParsedOrderDraftSchema = z.object({
  buyerName: z.string().trim().min(1).optional(),
  buyerPhone: z.string().trim().min(1).optional(),
  items: z.array(ParsedOrderItemSchema).min(1),
  isPreorder: z.boolean(),
  isSelfPickup: z.boolean(),
  shippingAddress: z.string().trim().min(1).optional(),
  shippingIdr: z.number().int().nonnegative().optional(),
  notes: z.string().trim().min(1).optional(),
  missingFields: z.array(z.string().trim().min(1)).default([]),
});
export type ParsedOrderDraft = z.infer<typeof ParsedOrderDraftSchema>;

export const ALLOWED_TRANSITIONS: Readonly<
  Record<OrderStatus, readonly OrderStatus[]>
> = {
  pending_check: ["confirmed", "cancelled"],
  confirmed: ["delivered", "cancelled"],
  delivered: ["invoiced", "cancelled"],
  invoiced: ["partially_paid", "paid", "cancelled"],
  partially_paid: ["partially_paid", "paid", "cancelled"],
  paid: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  const allowed = ALLOWED_TRANSITIONS[from] ?? [];
  return allowed.includes(to);
}

export function initialOrderStatus(isPreorder: boolean): OrderStatus {
  return isPreorder ? "pending_check" : "confirmed";
}

export type OrderTotalsInput = {
  items: ReadonlyArray<{
    quantity: number;
    unitPriceIdr: number;
  }>;
  shippingIdr?: number;
};

export type OrderTotals = {
  subtotalIdr: number;
  shippingIdr: number;
  totalIdr: number;
};

function assertIntegerIdr(value: number, field: string): void {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new Error(`${field} must be a safe integer IDR amount`);
  }
}

export function computeOrderTotals(input: OrderTotalsInput): OrderTotals {
  if (input.items.length === 0) {
    throw new Error("order must contain at least one item");
  }

  let subtotalIdr = 0;

  for (const item of input.items) {
    assertIntegerIdr(item.quantity, "quantity");
    assertIntegerIdr(item.unitPriceIdr, "unitPriceIdr");

    if (item.quantity <= 0) {
      throw new Error("quantity must be a positive integer");
    }
    if (item.unitPriceIdr < 0) {
      throw new Error("unitPriceIdr must be a non-negative integer");
    }

    const lineTotalIdr = item.quantity * item.unitPriceIdr;
    assertIntegerIdr(lineTotalIdr, "lineTotalIdr");

    subtotalIdr += lineTotalIdr;
    assertIntegerIdr(subtotalIdr, "subtotalIdr");
  }

  const shippingIdr = input.shippingIdr ?? 0;
  assertIntegerIdr(shippingIdr, "shippingIdr");
  if (shippingIdr < 0) {
    throw new Error("shippingIdr must be a non-negative integer");
  }

  const totalIdr = subtotalIdr + shippingIdr;
  assertIntegerIdr(totalIdr, "totalIdr");

  return { subtotalIdr, shippingIdr, totalIdr };
}

export function computeRemainingIdr(
  totalIdr: number,
  paidAmountIdr: number,
): number {
  assertIntegerIdr(totalIdr, "totalIdr");
  assertIntegerIdr(paidAmountIdr, "paidAmountIdr");

  if (totalIdr < 0) {
    throw new Error("totalIdr must be a non-negative integer");
  }
  if (paidAmountIdr < 0) {
    throw new Error("paidAmountIdr must be a non-negative integer");
  }
  if (paidAmountIdr > totalIdr) {
    throw new Error("paidAmountIdr cannot exceed totalIdr");
  }

  const remainingIdr = totalIdr - paidAmountIdr;
  assertIntegerIdr(remainingIdr, "remainingIdr");
  return remainingIdr;
}
