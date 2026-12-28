import { describe, expect, it } from "vitest";
import {
  applyPriceMemory,
  applySellerConfirmation,
  buildReply1,
  createMemoryBuyerDirectory,
  draftFromParserOutput,
  findBuyerPriceHold,
  learnPricesFromDraft,
  parseSellerConfirmation,
  resolveBuyerOnDraft,
  toPdfReadyOrder,
} from "../src/domain/auto-learn-order";
import { parseForwardedOrderText } from "../src/domain/parser-contract";
import {
  createMemoryPriceStore,
  lookupLearnedUnitPrice,
} from "../src/domain/price-memory";
import { normalizeBuyerName } from "../src/domain/buyer-name";

describe("auto-learn price memory", () => {
  it("normalizes buyer prefixes and looks up buyer-specific price before tenant default", () => {
    expect(normalizeBuyerName("Bu Sari")).toBe("sari");
    expect(normalizeBuyerName("Ibu Sari")).toBe("sari");
    const store = createMemoryPriceStore();
    store.upsert({
      tenantId: "tenant-a",
      buyerId: null,
      normalizedItemName: "mawar",
      normalizedUnit: "iket",
      lastUnitPriceIdr: 75_000,
      unitLabel: "iket",
    });
    store.upsert({
      tenantId: "tenant-a",
      buyerId: "buyer-sari",
      normalizedItemName: "mawar",
      normalizedUnit: "iket",
      lastUnitPriceIdr: 70_000,
      unitLabel: "iket",
    });
    store.upsert({
      tenantId: "tenant-a",
      buyerId: null,
      normalizedItemName: "mawar",
      normalizedUnit: "tangkai",
      lastUnitPriceIdr: 5_000,
      unitLabel: "tangkai",
    });

    expect(lookupLearnedUnitPrice(store, "tenant-a", "buyer-sari", "Mawar", "iket")).toBe(70_000);
    expect(lookupLearnedUnitPrice(store, "tenant-a", "buyer-other", "Mawar", "iket")).toBe(75_000);
    expect(lookupLearnedUnitPrice(store, "tenant-a", null, "Mawar", "tangkai")).toBe(5_000);
  });

  it("applies price memory after buyerId is resolved", () => {
    const store = createMemoryPriceStore();
    const buyers = createMemoryBuyerDirectory();
    const buyer = buyers.remember("tenant-a", "Bu Sari");
    store.upsert({
      tenantId: "tenant-a",
      buyerId: buyer.id,
      normalizedItemName: "mawar",
      normalizedUnit: "iket",
      lastUnitPriceIdr: 70_000,
      unitLabel: "iket",
    });
    store.upsert({
      tenantId: "tenant-a",
      buyerId: null,
      normalizedItemName: "mawar",
      normalizedUnit: "iket",
      lastUnitPriceIdr: 75_000,
      unitLabel: "iket",
    });

    let draft = draftFromParserOutput(parseForwardedOrderText("mawar 2 iket"));
    draft = resolveBuyerOnDraft(draft, "tenant-a", buyers, "Bu Sari");
    draft = applyPriceMemory(draft, "tenant-a", store);
    expect(draft.buyerId).toBe(buyer.id);
    expect(draft.items[0]?.unitPriceIdr).toBe(70_000);
  });

  it("holds PDF issuance when a generic price conflicts with a buyer-specific price", () => {
    const store = createMemoryPriceStore();
    store.upsert({
      tenantId: "tenant-a",
      buyerId: "buyer-1",
      normalizedItemName: "mawar",
      normalizedUnit: "iket",
      lastUnitPriceIdr: 70_000,
      unitLabel: "iket",
    });
    const draft = {
      buyerName: "Bu Sari",
      buyerId: "buyer-1",
      items: [
        {
          name: "mawar",
          qty: 2,
          unit: "iket",
          unitPriceIdr: 75_000,
          priceSource: "tenant" as const,
        },
      ],
      notes: null,
      shippingIdr: 0,
    };
    expect(findBuyerPriceHold(draft, "tenant-a", store)).toHaveLength(1);
  });

  it("builds Reply #1 asking for buyer and price on the first unknown item", () => {
    const draft = draftFromParserOutput(
      parseForwardedOrderText("mba mawar 2 iket buat besok"),
    );
    const reply = buildReply1(draft);
    expect(reply).toContain("Pembeli: [belum diisi]");
    expect(reply).toContain("Mawar × 2 iket — Harga: [belum diisi]");
  });

  it("fills buyer and price from a single seller confirmation line", () => {
    const store = createMemoryPriceStore();
    const buyers = createMemoryBuyerDirectory();
    let draft = draftFromParserOutput(
      parseForwardedOrderText("mba mawar 2 iket buat besok"),
    );
    const confirmation = parseSellerConfirmation("Bu Sari, mawar 75rb, OK", draft);
    draft = applySellerConfirmation(draft, confirmation, "tenant-a", buyers);
    const pdf = toPdfReadyOrder(draft);
    expect(pdf.totalIdr).toBe(150_000);
    learnPricesFromDraft(store, "tenant-a", draft);
    expect(lookupLearnedUnitPrice(store, "tenant-a", null, "mawar", "iket")).toBe(75_000);
  });
});
