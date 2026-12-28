import { describe, expect, it } from "vitest";
import {
  applyPriceMemory,
  applySellerConfirmation,
  buildReply1,
  createMemoryBuyerDirectory,
  draftFromParserOutput,
  learnPricesFromDraft,
  parseSellerConfirmation,
  toPdfReadyOrder,
} from "../src/domain/auto-learn-order";
import { parseForwardedOrderText } from "../src/domain/parser-contract";
import {
  createMemoryPriceStore,
  lookupLearnedUnitPrice,
} from "../src/domain/price-memory";

describe("auto-learn price memory", () => {
  it("looks up buyer-specific price before the tenant default", () => {
    const store = createMemoryPriceStore();
    store.upsert({
      tenantId: "tenant-a",
      buyerId: null,
      normalizedItemName: "mawar",
      lastUnitPriceIdr: 75_000,
      unitLabel: "iket",
    });
    store.upsert({
      tenantId: "tenant-a",
      buyerId: "buyer-sari",
      normalizedItemName: "mawar",
      lastUnitPriceIdr: 70_000,
      unitLabel: "iket",
    });

    expect(lookupLearnedUnitPrice(store, "tenant-a", "buyer-sari", "Mawar")).toBe(70_000);
    expect(lookupLearnedUnitPrice(store, "tenant-a", "buyer-other", "Mawar")).toBe(75_000);
    expect(lookupLearnedUnitPrice(store, "tenant-b", null, "Mawar")).toBeNull();
  });

  it("builds Reply #1 asking for buyer and price on the first unknown item", () => {
    const draft = draftFromParserOutput(
      parseForwardedOrderText("mba mawar 2 iket buat besok"),
    );
    const reply = buildReply1(draft);
    expect(reply).toContain("Pembeli: [belum diisi]");
    expect(reply).toContain("Mawar × 2 iket — Harga: [belum diisi]");
    expect(reply).toContain('Balas misal: "Bu Sari, mawar 75rb, OK"');
  });

  it("fills buyer and price from a single seller confirmation line", () => {
    const store = createMemoryPriceStore();
    const buyers = createMemoryBuyerDirectory();
    let draft = draftFromParserOutput(
      parseForwardedOrderText("mba mawar 2 iket buat besok"),
    );
    const confirmation = parseSellerConfirmation("Bu Sari, mawar 75rb, OK", draft);
    expect(confirmation.confirmed).toBe(true);
    draft = applySellerConfirmation(draft, confirmation, "tenant-a", buyers);
    const pdf = toPdfReadyOrder(draft);
    expect(pdf.buyerName).toBe("Bu Sari");
    expect(pdf.totalIdr).toBe(150_000);
    learnPricesFromDraft(store, "tenant-a", draft);
    expect(lookupLearnedUnitPrice(store, "tenant-a", null, "mawar")).toBe(75_000);
  });

  it("auto-fills the learned tenant price on the next order", () => {
    const store = createMemoryPriceStore();
    store.upsert({
      tenantId: "tenant-a",
      buyerId: null,
      normalizedItemName: "mawar",
      lastUnitPriceIdr: 75_000,
      unitLabel: "iket",
    });
    const draft = applyPriceMemory(
      draftFromParserOutput(parseForwardedOrderText("mawar 2 iket")),
      "tenant-a",
      store,
    );
    const reply = buildReply1(draft);
    expect(reply).toContain("Rp 75.000");
    expect(reply).toContain("Total: Rp 150.000");
  });
});
