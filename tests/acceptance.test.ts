import { describe, expect, it } from "vitest";
import { createNotaEngine } from "../src/domain/nota-engine";
import { createMemoryPriceStore, lookupLearnedUnitPrice } from "../src/domain/price-memory";
import { createCreditLedger } from "../src/domain/credit-ledger";
import { createFakeClock } from "./helpers";
import {
  cancelOrder,
  createLifecycleOrder,
  issueInvoice,
  markDelivered,
  markPaid,
  recordPartialPayment,
} from "../src/domain/order-lifecycle";

describe("MVP acceptance flow", () => {
  it("learns Mawar = 75000 on tx1, auto-fills tx2, updates to 80000, and keeps 2 bot replies", () => {
    const clock = createFakeClock();
    const priceMemory = createMemoryPriceStore();
    const credits = createCreditLedger();
    const engine = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      priceMemory,
      credits,
      webEditUrl: "https://notawa.app/edit/order-1",
    });

    engine.receiveForwarded("mba mawar 2 iket buat besok");
    clock.advance(6_000);
    const reply1 = engine.tick();
    expect(reply1?.kind).toBe("draft");
    expect(reply1?.text).toContain("Pembeli: [belum diisi]");
    expect(reply1?.text).toContain("Harga: [belum diisi]");
    expect(reply1?.text).toContain('Balas misal: "Bu Sari, mawar 75rb, OK"');

    const reply2 = engine.sellerMessage("Bu Sari, mawar 75rb, OK");
    expect(reply2.kind).toBe("invoice");
    expect(reply2.pdfReady?.totalIdr).toBe(150_000);
    expect(reply2.text).toContain("Rp 150.000");
    expect(lookupLearnedUnitPrice(priceMemory, "tenant-a", null, "Mawar")).toBe(75_000);
    expect(engine.getReplyCount()).toBe(2);

    const engine2 = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      priceMemory,
      credits,
    });
    engine2.receiveForwarded("mawar 2 iket");
    clock.advance(6_000);
    const tx2Reply1 = engine2.tick();
    expect(tx2Reply1?.text).toContain("Rp 75.000");
    expect(tx2Reply1?.text).toContain("Total: Rp 150.000");

    const tx2Reply2 = engine2.sellerMessage("OK");
    expect(tx2Reply2.kind).toBe("invoice");
    expect(tx2Reply2.pdfReady?.totalIdr).toBe(150_000);
    expect(engine2.getReplyCount()).toBe(2);

    const engine3 = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      priceMemory,
      credits,
    });
    engine3.receiveForwarded("mawar 2 iket");
    clock.advance(6_000);
    engine3.tick();
    const updated = engine3.sellerMessage("mawar 80rb, OK");
    expect(updated.pdfReady?.totalIdr).toBe(160_000);
    expect(lookupLearnedUnitPrice(priceMemory, "tenant-a", null, "mawar")).toBe(80_000);
  });

  it("blocks the 4th bot reply and points to the web edit link", () => {
    const clock = createFakeClock();
    const engine = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      webEditUrl: "https://notawa.app/edit/order-9",
    });

    engine.receiveForwarded("mba mawar 2 iket buat besok");
    clock.advance(6_000);
    engine.tick();
    engine.sellerMessage("mawar");
    engine.sellerMessage("masih kurang");
    const blocked = engine.sellerMessage("coba lagi");
    expect(blocked.kind).toBe("blocked");
    expect(blocked.text).toContain("https://notawa.app/edit/order-9");
    expect(engine.getReplyCount()).toBe(3);
  });

  it("handles dp, overpayment, lunas, and batal before vs after paid", () => {
    let order = createLifecycleOrder({
      id: "recv-1",
      tenantId: "tenant-a",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    order = markDelivered(order);
    order = issueInvoice(order);
    order = recordPartialPayment(order, 500_000);
    expect(order.status).toBe("partially_paid");
    expect(() => recordPartialPayment(order, 500_001)).toThrow(/exceeds remaining/);
    order = markPaid(order);
    expect(order.status).toBe("paid");
    expect(() => cancelOrder(order, "batal")).toThrow(/cannot be cancelled/);

    let open = createLifecycleOrder({
      id: "recv-2",
      tenantId: "tenant-a",
      isPreorder: false,
      totalIdr: 1_000_000,
    });
    open = cancelOrder(open, "stok habis");
    expect(open.status).toBe("cancelled");
  });

  it("keeps duplicate payment_id top-ups idempotent and rejects sub-floor volume pricing", () => {
    const ledger = createCreditLedger();
    ledger.ensureTenant("tenant-a");
    ledger.applyTopUp({
      tenantId: "tenant-a",
      paymentId: "gw-99",
      notes: 40,
      priceIdr: 100_000,
    });
    ledger.applyTopUp({
      tenantId: "tenant-a",
      paymentId: "gw-99",
      notes: 40,
      priceIdr: 100_000,
    });
    expect(ledger.getBalance("tenant-a")).toBe(70);
    expect(() =>
      ledger.applyTopUp({
        tenantId: "tenant-a",
        paymentId: "gw-cheap",
        notes: 500,
        priceIdr: 750_000,
      }),
    ).toThrow(/2.000/);
  });
});
