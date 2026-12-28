import { computeOrderTotals } from "./order-schema";
import { formatIdr, parseIndonesianIdr } from "./idr";
import { normalizeBuyerName } from "./buyer-name";
import { normalizeItemName, type LlmParserOutput } from "./parser-contract";
import {
  lookupBuyerSpecificUnitPrice,
  lookupLearnedUnitPrice,
  rememberLearnedPrices,
  type PriceMemoryStore,
} from "./price-memory";

export type DraftItem = {
  name: string;
  qty: number;
  unit: string | null;
  unitPriceIdr: number | null;
  priceSource: "explicit" | "buyer" | "tenant" | "missing";
};

export type OrderDraft = {
  buyerName: string | null;
  buyerId: string | null;
  items: DraftItem[];
  notes: string | null;
  shippingIdr: number;
};

export type PdfReadyOrder = {
  buyerName: string;
  items: Array<{
    name: string;
    qty: number;
    unit: string | null;
    unitPriceIdr: number;
    lineTotalIdr: number;
  }>;
  notes: string | null;
  subtotalIdr: number;
  shippingIdr: number;
  totalIdr: number;
};

export type BuyerDirectory = {
  findByName(tenantId: string, name: string): { id: string; name: string } | null;
  remember(tenantId: string, name: string): { id: string; name: string };
};

export function createMemoryBuyerDirectory(): BuyerDirectory {
  const rows = new Map<string, { id: string; name: string }>();
  let seq = 1;

  return {
    findByName(tenantId, name) {
      return rows.get(`${tenantId}::${normalizeBuyerName(name)}`) ?? null;
    },
    remember(tenantId, name) {
      const key = `${tenantId}::${normalizeBuyerName(name)}`;
      const existing = rows.get(key);
      if (existing !== undefined) {
        return existing;
      }
      const created = { id: `buyer-${seq}`, name: name.trim() };
      seq += 1;
      rows.set(key, created);
      return created;
    },
  };
}

export function draftFromParserOutput(parsed: LlmParserOutput): OrderDraft {
  return {
    buyerName: parsed.buyerName,
    buyerId: null,
    items: parsed.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      unit: item.unit,
      unitPriceIdr:
        item.unitPriceIdr === null || item.unitPriceIdr <= 0
          ? null
          : item.unitPriceIdr,
      priceSource:
        item.unitPriceIdr === null || item.unitPriceIdr <= 0
          ? "missing"
          : "explicit",
    })),
    notes: parsed.notes,
    shippingIdr: 0,
  };
}

export function resolveBuyerOnDraft(
  draft: OrderDraft,
  tenantId: string,
  buyers: BuyerDirectory,
  buyerNameHint: string | null,
): OrderDraft {
  const name = draft.buyerName ?? buyerNameHint;
  if (name === null || name.trim().length === 0) {
    return draft;
  }
  const existing = buyers.findByName(tenantId, name);
  if (existing !== null) {
    return { ...draft, buyerName: existing.name, buyerId: existing.id };
  }
  return { ...draft, buyerName: name.trim(), buyerId: null };
}

export function applyPriceMemory(
  draft: OrderDraft,
  tenantId: string,
  store: PriceMemoryStore,
): OrderDraft {
  return {
    ...draft,
    items: draft.items.map((item) => {
      if (
        item.unitPriceIdr !== null &&
        item.unitPriceIdr > 0 &&
        item.priceSource === "explicit"
      ) {
        return item;
      }
      if (draft.buyerId !== null) {
        const buyerPrice = lookupBuyerSpecificUnitPrice(
          store,
          tenantId,
          draft.buyerId,
          item.name,
          item.unit,
        );
        if (buyerPrice !== null) {
          return { ...item, unitPriceIdr: buyerPrice, priceSource: "buyer" };
        }
      }
      const tenantPrice = lookupLearnedUnitPrice(
        store,
        tenantId,
        null,
        item.name,
        item.unit,
      );
      if (tenantPrice !== null) {
        return { ...item, unitPriceIdr: tenantPrice, priceSource: "tenant" };
      }
      return { ...item, unitPriceIdr: null, priceSource: "missing" };
    }),
  };
}

export function missingBuyer(draft: OrderDraft): boolean {
  return draft.buyerName === null || draft.buyerName.trim().length === 0;
}

export function missingPrices(draft: OrderDraft): boolean {
  return draft.items.some(
    (item) => item.unitPriceIdr === null || item.unitPriceIdr <= 0,
  );
}

export function draftHasAutoFilledPrices(draft: OrderDraft): boolean {
  return draft.items.some(
    (item) => item.priceSource === "tenant" || item.priceSource === "buyer",
  );
}

export function draftIsComplete(draft: OrderDraft): boolean {
  return !missingBuyer(draft) && !missingPrices(draft);
}

function displayItemName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return trimmed;
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function formatQtyUnit(item: DraftItem): string {
  if (item.unit === null) {
    return String(item.qty);
  }
  return `${item.qty} ${item.unit}`;
}

export function buildReply1(draft: OrderDraft, webEditUrl?: string): string {
  const lines: string[] = [];
  lines.push(
    missingBuyer(draft)
      ? "Pembeli: [belum diisi]"
      : `Pembeli: ${draft.buyerName}`,
  );

  for (const item of draft.items) {
    const label = `${displayItemName(item.name)} × ${formatQtyUnit(item)}`;
    if (item.unitPriceIdr === null) {
      lines.push(`${label} — Harga: [belum diisi]`);
    } else {
      const lineTotal = item.qty * item.unitPriceIdr;
      lines.push(
        `${label} @ ${formatIdr(item.unitPriceIdr)} = ${formatIdr(lineTotal)}`,
      );
    }
  }

  if (!missingPrices(draft)) {
    const totals = computeOrderTotals({
      items: draft.items.map((item) => ({
        quantity: item.qty,
        unitPriceIdr: item.unitPriceIdr ?? 0,
      })),
      shippingIdr: draft.shippingIdr,
    });
    lines.push(`Total: ${formatIdr(totals.totalIdr)}`);
  }

  if (missingBuyer(draft) || missingPrices(draft)) {
    const exampleItem = draft.items[0];
    const exampleName = exampleItem
      ? normalizeItemName(exampleItem.name)
      : "item";
    if (missingBuyer(draft) && missingPrices(draft)) {
      lines.push(`Balas misal: "Bu Sari, ${exampleName} 75rb, OK"`);
    } else if (missingBuyer(draft)) {
      lines.push('Balas "Bu Sari, OK" untuk langsung terbitkan nota');
    } else {
      lines.push(`Balas misal: "${exampleName} 75rb, OK"`);
    }
  } else {
    lines.push("Balas OK untuk terbitkan nota");
  }

  if (draftHasAutoFilledPrices(draft)) {
    lines.push("Harga diisi otomatis dari pesanan sebelumnya.");
  }

  if (webEditUrl !== undefined && webEditUrl.trim().length > 0) {
    lines.push(`Revisi tanpa chat: ${webEditUrl}`);
  }

  return lines.join("\n");
}

export type SellerConfirmation = {
  confirmed: boolean;
  buyerName: string | null;
  priceUpdates: Array<{ normalizedItemName: string; unitPriceIdr: number }>;
};

export function parseSellerConfirmation(
  text: string,
  draft: OrderDraft,
): SellerConfirmation {
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  let confirmed = false;
  let buyerName: string | null = null;
  const priceUpdates: Array<{
    normalizedItemName: string;
    unitPriceIdr: number;
  }> = [];

  const itemNames = draft.items.map((item) => normalizeItemName(item.name));

  for (const part of parts) {
    if (/^ok$/i.test(part)) {
      confirmed = true;
      continue;
    }

    const priceUpdate = matchItemPrice(part, itemNames);
    if (priceUpdate !== null) {
      priceUpdates.push(priceUpdate);
      continue;
    }

    if (buyerName === null) {
      buyerName = part;
    }
  }

  if (!confirmed && /^ok$/i.test(text.trim())) {
    confirmed = true;
  }

  return { confirmed, buyerName, priceUpdates };
}

function matchItemPrice(
  part: string,
  itemNames: readonly string[],
): { normalizedItemName: string; unitPriceIdr: number } | null {
  const normalizedPart = part.trim().toLowerCase();
  for (const itemName of itemNames) {
    if (!normalizedPart.startsWith(itemName)) {
      continue;
    }
    const remainder = normalizedPart.slice(itemName.length).trim();
    const price = parseIndonesianIdr(remainder);
    if (price !== null) {
      return { normalizedItemName: itemName, unitPriceIdr: price };
    }
  }
  return null;
}

export function applySellerConfirmation(
  draft: OrderDraft,
  confirmation: SellerConfirmation,
  tenantId: string,
  buyers: BuyerDirectory,
): OrderDraft {
  let next: OrderDraft = {
    ...draft,
    items: draft.items.map((item) => ({ ...item })),
  };

  if (confirmation.buyerName !== null) {
    const buyer = buyers.remember(tenantId, confirmation.buyerName);
    next = {
      ...next,
      buyerName: buyer.name,
      buyerId: buyer.id,
    };
  } else if (next.buyerName !== null && next.buyerId === null) {
    const existing = buyers.findByName(tenantId, next.buyerName);
    if (existing !== null) {
      next = { ...next, buyerId: existing.id, buyerName: existing.name };
    } else {
      const buyer = buyers.remember(tenantId, next.buyerName);
      next = { ...next, buyerId: buyer.id, buyerName: buyer.name };
    }
  }

  if (confirmation.priceUpdates.length > 0) {
    next = {
      ...next,
      items: next.items.map((item) => {
        const update = confirmation.priceUpdates.find(
          (entry) => entry.normalizedItemName === normalizeItemName(item.name),
        );
        if (update === undefined) {
          return item;
        }
        return {
          ...item,
          unitPriceIdr: update.unitPriceIdr,
          priceSource: "explicit",
        };
      }),
    };
  }

  return next;
}

export function findBuyerPriceHold(
  draft: OrderDraft,
  tenantId: string,
  store: PriceMemoryStore,
): Array<{ name: string; buyerPriceIdr: number; draftPriceIdr: number }> {
  if (draft.buyerId === null) {
    return [];
  }

  const holds: Array<{
    name: string;
    buyerPriceIdr: number;
    draftPriceIdr: number;
  }> = [];

  for (const item of draft.items) {
    if (item.unitPriceIdr === null || item.priceSource === "explicit") {
      continue;
    }
    const buyerPrice = lookupBuyerSpecificUnitPrice(
      store,
      tenantId,
      draft.buyerId,
      item.name,
      item.unit,
    );
    if (buyerPrice !== null && buyerPrice !== item.unitPriceIdr) {
      holds.push({
        name: item.name,
        buyerPriceIdr: buyerPrice,
        draftPriceIdr: item.unitPriceIdr,
      });
    }
  }

  return holds;
}

export function applyBuyerSpecificPrices(
  draft: OrderDraft,
  tenantId: string,
  store: PriceMemoryStore,
): OrderDraft {
  if (draft.buyerId === null) {
    return draft;
  }
  return {
    ...draft,
    items: draft.items.map((item) => {
      if (draft.buyerId === null) {
        return item;
      }
      const buyerPrice = lookupBuyerSpecificUnitPrice(
        store,
        tenantId,
        draft.buyerId,
        item.name,
        item.unit,
      );
      if (buyerPrice === null) {
        return item;
      }
      return { ...item, unitPriceIdr: buyerPrice, priceSource: "buyer" };
    }),
  };
}

export function buildBuyerPriceHoldPrompt(
  holds: ReadonlyArray<{ name: string; buyerPriceIdr: number }>,
): string {
  const lines = holds.map(
    (hold) =>
      `${displayItemName(hold.name)} untuk pembeli ini biasanya ${formatIdr(hold.buyerPriceIdr)}.`,
  );
  lines.push('Balas OK untuk pakai harga khusus pembeli, atau ketik harga baru lalu OK.');
  return lines.join("\n");
}

export function toPdfReadyOrder(draft: OrderDraft): PdfReadyOrder {
  if (missingPrices(draft)) {
    throw new Error("cannot issue invoice while item prices are missing");
  }

  const pricedItems = draft.items.map((item) => {
    if (item.unitPriceIdr === null) {
      throw new Error("cannot issue invoice while item prices are missing");
    }
    const lineTotalIdr = item.qty * item.unitPriceIdr;
    if (!Number.isSafeInteger(lineTotalIdr)) {
      throw new Error("lineTotalIdr must be a safe integer IDR amount");
    }
    return {
      name: item.name,
      qty: item.qty,
      unit: item.unit,
      unitPriceIdr: item.unitPriceIdr,
      lineTotalIdr,
    };
  });

  const totals = computeOrderTotals({
    items: pricedItems.map((item) => ({
      quantity: item.qty,
      unitPriceIdr: item.unitPriceIdr,
    })),
    shippingIdr: draft.shippingIdr,
  });

  return {
    buyerName: draft.buyerName ?? "[belum diisi]",
    items: pricedItems,
    notes: draft.notes,
    subtotalIdr: totals.subtotalIdr,
    shippingIdr: totals.shippingIdr,
    totalIdr: totals.totalIdr,
  };
}

export function learnPricesFromDraft(
  store: PriceMemoryStore,
  tenantId: string,
  draft: OrderDraft,
): void {
  const items = draft.items.flatMap((item) => {
    if (item.unitPriceIdr === null) {
      return [];
    }
    return [
      {
        name: item.name,
        unit: item.unit,
        unitPriceIdr: item.unitPriceIdr,
      },
    ];
  });

  rememberLearnedPrices(store, {
    tenantId,
    buyerId: draft.buyerId,
    items,
  });
}

export function buildInvoiceCaption(order: PdfReadyOrder): string {
  const lines = [
    `Nota ${order.buyerName}`,
    ...order.items.map((item) => {
      const unit = item.unit === null ? String(item.qty) : `${item.qty} ${item.unit}`;
      return `${displayItemName(item.name)} × ${unit} @ ${formatIdr(item.unitPriceIdr)} = ${formatIdr(item.lineTotalIdr)}`;
    }),
    `Total: ${formatIdr(order.totalIdr)}`,
  ];
  return lines.join("\n");
}
