import { describe, expect, it } from "vitest";
import {
  cancelOrder,
  confirmOrder,
  createLifecycleOrder,
  issueInvoice,
  markDelivered,
  markPaid,
  parsePaymentCommand,
  recordPartialPayment,
} from "../src/domain/order-lifecycle";

describe("order lifecycle and receivables", () => {
  it("keeps delivery and payment independent from confirmation", () => {
    let order = createLifecycleOrder({
      id: "o1",
      tenantId: "t1",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    expect(order.orderStatus).toBe("draft");
    order = confirmOrder(order);
    expect(order.orderStatus).toBe("confirmed");
    expect(order.deliveryStatus).toBe("pending");
    order = recordPartialPayment(order, 500_000);
    expect(order.paymentStatus).toBe("partial");
    expect(order.invoicedAt).toBeNull();
    order = issueInvoice(order, 1);
    expect(order.invoicedAt).toBe(1);
    expect(order.paymentStatus).toBe("partial");
  });

  it("records dp 500rb, rejects overpayment, marks lunas, and blocks batal after paid", () => {
    let order = createLifecycleOrder({
      id: "o2",
      tenantId: "t1",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    order = confirmOrder(order);
    order = markDelivered(order);
    order = issueInvoice(order, 10);
    const command = parsePaymentCommand("dp 500rb");
    expect(command).toEqual({ kind: "dp", amountIdr: 500_000, reason: null });
    order = recordPartialPayment(order, 500_000);
    expect(order.paymentStatus).toBe("partial");
    expect(() => recordPartialPayment(order, 600_000)).toThrow(/exceeds remaining/);
    order = markPaid(order);
    expect(order.paymentStatus).toBe("paid");
    expect(() => cancelOrder(order, "salah")).toThrow(/paid orders cannot be cancelled/);
  });

  it("allows batal before paid and rejects lunas before invoice", () => {
    let order = createLifecycleOrder({
      id: "o3",
      tenantId: "t1",
      isPreorder: true,
      totalIdr: 150_000,
    });
    expect(() => markPaid(order)).toThrow(/after the invoice/);
    order = confirmOrder(order);
    order = cancelOrder(order, "pembeli batal");
    expect(order.orderStatus).toBe("cancelled");
  });
});
