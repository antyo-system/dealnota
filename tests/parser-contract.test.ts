import { describe, expect, it } from "vitest";
import {
  LlmParserOutputSchema,
  normalizeItemName,
  parseForwardedOrderText,
  parseLlmParserOutput,
} from "../src/domain/parser-contract";
import { formatIdr, parseIndonesianIdr } from "../src/domain/idr";
import { computeOrderTotals } from "../src/domain/order-schema";

describe("parser contract", () => {
  it("accepts strict JSON-only parser output and rejects totals from the model", () => {
    const parsed = parseLlmParserOutput({
      buyerName: null,
      items: [{ name: "Mawar", qty: 2, unit: "iket", unitPriceIdr: null }],
      notes: "buat besok",
    });

    expect(parsed.items[0]?.unitPriceIdr).toBeNull();
    expect(() =>
      LlmParserOutputSchema.parse({
        buyerName: null,
        items: [{ name: "Mawar", qty: 2, unit: "iket", unitPriceIdr: null }],
        notes: "buat besok",
        totalIdr: 150000,
      }),
    ).toThrow();
  });

  it("normalizes item names for deterministic memory lookup", () => {
    expect(normalizeItemName("  Mawar  Merah ")).toBe("mawar merah");
  });

  it("extracts the acceptance forwarded order without inventing a price or buyer", () => {
    const parsed = parseForwardedOrderText("mba mawar 2 iket buat besok");
    expect(parsed).toEqual({
      buyerName: null,
      items: [{ name: "mawar", qty: 2, unit: "iket", unitPriceIdr: null }],
      notes: "buat besok",
    });
  });

  it("computes IDR totals in TypeScript integer math", () => {
    expect(computeOrderTotals({
      items: [{ quantity: 2, unitPriceIdr: 75_000 }],
    })).toEqual({
      subtotalIdr: 150_000,
      shippingIdr: 0,
      totalIdr: 150_000,
    });
    expect(formatIdr(150_000)).toBe("Rp 150.000");
    expect(parseIndonesianIdr("75rb")).toBe(75_000);
    expect(parseIndonesianIdr("500rb")).toBe(500_000);
  });
});
