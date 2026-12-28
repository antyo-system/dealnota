import { describe, expect, it } from "vitest";
import { canTransition } from "../src/domain/order-schema";
import {
  cancelOrder,
  confirmOrder,
  createLifecycleOrder,
  issueInvoice,
  markDelivered,
  markPaid,
  parsePaymentCommand,
  recordPartialPayment,
  transitionOrder,
} from "../src/domain/order-lifecycle";

describe("order lifecycle and receivables", () => {
  it("starts ready-stock at confirmed and rejects skipped or reverse transitions", () => {
    const ready = createLifecycleOrder({
      id: "o1",
      tenantId: "t1",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    expect(ready.status).toBe("confirmed");
    expect(canTransition("confirmed", "invoiced")).toBe(false);
    expect(() => transitionOrder(ready, "invoiced")).toThrow(/cannot transition/);
    expect(() => transitionOrder(ready, "pending_check")).toThrow(/cannot transition/);
  });

  it("records dp 500rb, rejects overpayment, marks lunas, and blocks batal after paid", () => {
    let order = createLifecycleOrder({
      id: "o2",
      tenantId: "t1",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    order = markDelivered(order);
    order = issueInvoice(order);
    expect(order.status).toBe("invoiced");

    const command = parsePaymentCommand("dp 500rb");
    expect(command).toEqual({ kind: "dp", amountIdr: 500_000, reason: null });
    order = recordPartialPayment(order, 500_000);
    expect(order.status).toBe("partially_paid");
    expect(order.paidAmountIdr).toBe(500_000);

    expect(() => recordPartialPayment(order, 600_000)).toThrow(/exceeds remaining/);

    order = markPaid(order);
    expect(order.status).toBe("paid");
    expect(order.paidAmountIdr).toBe(1_000_000);
    expect(() => cancelOrder(order, "salah")).toThrow(/paid orders cannot be cancelled/);
  });

  it("allows batal before paid and rejects lunas before invoice", () => {
    let order = createLifecycleOrder({
      id: "o3",
      tenantId: "t1",
      isPreorder: true,
      totalIdr: 150_000,
    });
    expect(order.status).toBe("pending_check");
    expect(() => markPaid(order)).toThrow(/after the invoice/);
    order = confirmOrder(order);
    order = cancelOrder(order, "pembeli batal");
    expect(order.status).toBe("cancelled");
    expect(order.cancellationReason).toBe("pembeli batal");
  });
});
