import { describe, expect, it } from "vitest";
import { routeSellerInput, stripCopyPasteEnvelope } from "../src/domain/input-router";
import { parseForwardedOrderText } from "../src/domain/parser-contract";

describe("input router", () => {
  it("strips WhatsApp copy-paste timestamps and extracts the buyer hint", () => {
    expect(stripCopyPasteEnvelope("[08:15, 28/12/2026] Bu Sari: mawar 2 iket")).toEqual({
      text: "mawar 2 iket",
      buyerNameHint: "Bu Sari",
    });
    expect(stripCopyPasteEnvelope("28/12/26, 08.15 - Bu Sari: mawar 2 iket")).toEqual({
      text: "mawar 2 iket",
      buyerNameHint: "Bu Sari",
    });
  });

  it("separates short commands from order text", () => {
    expect(routeSellerInput("OK")).toEqual({ kind: "command", command: { name: "ok" } });
    expect(routeSellerInput("dp 500rb")).toEqual({
      kind: "command",
      command: { name: "dp", amountIdr: 500_000 },
    });
    expect(routeSellerInput("/topup 628111000000 20").kind).toBe("command");
    const order = routeSellerInput("Bu Sari 2 iket mawar besok");
    expect(order.kind).toBe("order");
  });

  it("parses direct manual typing with buyer, qty, unit, and item", () => {
    const parsed = parseForwardedOrderText("Bu Sari 2 iket mawar besok");
    expect(parsed.buyerName).toBe("Bu Sari");
    expect(parsed.items[0]).toMatchObject({ name: "mawar", qty: 2, unit: "iket" });
    expect(parsed.notes).toBe("besok");
  });
});
