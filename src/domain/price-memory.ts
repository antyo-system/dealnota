import { normalizeItemName } from "./parser-contract";

export type PriceMemoryRecord = {
  tenantId: string;
  buyerId: string | null;
  normalizedItemName: string;
  lastUnitPriceIdr: number;
  unitLabel: string | null;
};

export type PriceMemoryStore = {
  lookup(
    tenantId: string,
    buyerId: string | null,
    normalizedItemName: string,
  ): PriceMemoryRecord | null;
  upsert(record: PriceMemoryRecord): void;
};

function memoryKey(
  tenantId: string,
  buyerId: string | null,
  normalizedItemName: string,
): string {
  return `${tenantId}::${buyerId ?? "00000000-0000-0000-0000-000000000000"}::${normalizedItemName}`;
}

export function createMemoryPriceStore(): PriceMemoryStore {
  const rows = new Map<string, PriceMemoryRecord>();

  return {
    lookup(tenantId, buyerId, normalizedItemName) {
      return rows.get(memoryKey(tenantId, buyerId, normalizedItemName)) ?? null;
    },
    upsert(record) {
      if (!Number.isInteger(record.lastUnitPriceIdr) || record.lastUnitPriceIdr <= 0) {
        throw new Error("lastUnitPriceIdr must be a positive integer");
      }
      const normalizedItemName = normalizeItemName(record.normalizedItemName);
      rows.set(memoryKey(record.tenantId, record.buyerId, normalizedItemName), {
        ...record,
        normalizedItemName,
      });
    },
  };
}

export function lookupLearnedUnitPrice(
  store: PriceMemoryStore,
  tenantId: string,
  buyerId: string | null,
  itemName: string,
): number | null {
  const normalizedItemName = normalizeItemName(itemName);

  if (buyerId !== null) {
    const buyerPrice = store.lookup(tenantId, buyerId, normalizedItemName);
    if (buyerPrice !== null) {
      return buyerPrice.lastUnitPriceIdr;
    }
  }

  const tenantPrice = store.lookup(tenantId, null, normalizedItemName);
  return tenantPrice?.lastUnitPriceIdr ?? null;
}

export function rememberLearnedPrices(
  store: PriceMemoryStore,
  input: {
    tenantId: string;
    buyerId: string | null;
    items: ReadonlyArray<{
      name: string;
      unit: string | null;
      unitPriceIdr: number;
    }>;
  },
): void {
  for (const item of input.items) {
    const normalizedItemName = normalizeItemName(item.name);
    store.upsert({
      tenantId: input.tenantId,
      buyerId: null,
      normalizedItemName,
      lastUnitPriceIdr: item.unitPriceIdr,
      unitLabel: item.unit,
    });

    if (input.buyerId !== null) {
      store.upsert({
        tenantId: input.tenantId,
        buyerId: input.buyerId,
        normalizedItemName,
        lastUnitPriceIdr: item.unitPriceIdr,
        unitLabel: item.unit,
      });
    }
  }
}
