import { describe, expect, it } from "vitest";
import {
  assertSellablePackage,
  createCreditLedger,
} from "../src/domain/credit-ledger";

describe("credit top-up and volume pricing", () => {
  it("accepts standard Rp 2.500/nota packages and the Rp 2.000 volume floor", () => {
    expect(assertSellablePackage({ notes: 20, priceIdr: 50_000 }).pricePerNoteIdr).toBe(2_500);
    expect(assertSellablePackage({ notes: 40, priceIdr: 100_000 }).pricePerNoteIdr).toBe(2_500);
    expect(assertSellablePackage({ notes: 100, priceIdr: 250_000 }).pricePerNoteIdr).toBe(2_500);
    expect(assertSellablePackage({ notes: 500, priceIdr: 1_000_000 }).pricePerNoteIdr).toBe(2_000);
  });

  it("rejects prices below Rp 2.000/nota and flat unlimited packages", () => {
    expect(() => assertSellablePackage({ notes: 500, priceIdr: 900_000 })).toThrow(/2.000/);
    expect(() =>
      assertSellablePackage({ notes: 100, priceIdr: 250_000, unlimited: true }),
    ).toThrow(/unlimited/);
  });

  it("credits a payment_id only once and deducts invoice credit atomically", () => {
    const ledger = createCreditLedger();
    ledger.ensureTenant("tenant-a");
    expect(ledger.getBalance("tenant-a")).toBe(30);

    const first = ledger.applyTopUp({
      tenantId: "tenant-a",
      paymentId: "pay-1",
      notes: 20,
      priceIdr: 50_000,
    });
    expect(first.alreadyProcessed).toBe(false);
    expect(first.balance).toBe(50);

    const duplicate = ledger.applyTopUp({
      tenantId: "tenant-a",
      paymentId: "pay-1",
      notes: 20,
      priceIdr: 50_000,
    });
    expect(duplicate.alreadyProcessed).toBe(true);
    expect(duplicate.notesAdded).toBe(0);
    expect(ledger.getBalance("tenant-a")).toBe(50);

    const deducted = ledger.deductInvoiceCredit({
      tenantId: "tenant-a",
      orderId: "order-1",
      idempotencyKey: "invoice:order-1",
      orderStatus: "invoiced",
    });
    expect(deducted.balance).toBe(49);
    const deductedAgain = ledger.deductInvoiceCredit({
      tenantId: "tenant-a",
      orderId: "order-1",
      idempotencyKey: "invoice:order-1",
      orderStatus: "invoiced",
    });
    expect(deductedAgain.alreadyProcessed).toBe(true);
    expect(ledger.getBalance("tenant-a")).toBe(49);
  });
});
