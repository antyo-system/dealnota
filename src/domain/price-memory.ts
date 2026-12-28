import { normalizeItemName } from "./parser-contract";

export type PriceMemoryRecord = {
  tenantId: string;
  buyerId: string | null;
  normalizedItemName: string;
  normalizedUnit: string;
  lastUnitPriceIdr: number;
  unitLabel: string | null;
};

export type PriceMemoryStore = {
  lookup(
    tenantId: string,
    buyerId: string | null,
    normalizedItemName: string,
    normalizedUnit: string,
  ): PriceMemoryRecord | null;
  upsert(record: PriceMemoryRecord): void;
};

export function normalizeUnit(unit: string | null | undefined): string {
  return (unit ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function memoryKey(
  tenantId: string,
  buyerId: string | null,
  normalizedItemName: string,
  normalizedUnit: string,
): string {
  return `${tenantId}::${buyerId ?? "00000000-0000-0000-0000-000000000000"}::${normalizedItemName}::${normalizedUnit}`;
}

export function createMemoryPriceStore(): PriceMemoryStore {
  const rows = new Map<string, PriceMemoryRecord>();

  return {
    lookup(tenantId, buyerId, normalizedItemName, normalizedUnit) {
      return (
        rows.get(
          memoryKey(tenantId, buyerId, normalizedItemName, normalizedUnit),
        ) ?? null
      );
    },
    upsert(record) {
      if (!Number.isInteger(record.lastUnitPriceIdr) || record.lastUnitPriceIdr <= 0) {
        throw new Error("lastUnitPriceIdr must be a positive integer");
      }
      const normalizedItemName = normalizeItemName(record.normalizedItemName);
      const normalizedUnit = normalizeUnit(record.normalizedUnit || record.unitLabel);
      rows.set(
        memoryKey(record.tenantId, record.buyerId, normalizedItemName, normalizedUnit),
        {
          ...record,
          normalizedItemName,
          normalizedUnit,
        },
      );
    },
  };
}

export function lookupLearnedUnitPrice(
  store: PriceMemoryStore,
  tenantId: string,
  buyerId: string | null,
  itemName: string,
  unit: string | null = null,
): number | null {
  const normalizedItemName = normalizeItemName(itemName);
  const normalizedUnit = normalizeUnit(unit);

  if (buyerId !== null) {
    const buyerPrice = store.lookup(
      tenantId,
      buyerId,
      normalizedItemName,
      normalizedUnit,
    );
    if (buyerPrice !== null) {
      return buyerPrice.lastUnitPriceIdr;
    }
  }

  const tenantPrice = store.lookup(
    tenantId,
    null,
    normalizedItemName,
    normalizedUnit,
  );
  return tenantPrice?.lastUnitPriceIdr ?? null;
}

export function lookupBuyerSpecificUnitPrice(
  store: PriceMemoryStore,
  tenantId: string,
  buyerId: string,
  itemName: string,
  unit: string | null,
): number | null {
  const record = store.lookup(
    tenantId,
    buyerId,
    normalizeItemName(itemName),
    normalizeUnit(unit),
  );
  return record?.lastUnitPriceIdr ?? null;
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
    const normalizedUnit = normalizeUnit(item.unit);
    store.upsert({
      tenantId: input.tenantId,
      buyerId: null,
      normalizedItemName,
      normalizedUnit,
      lastUnitPriceIdr: item.unitPriceIdr,
      unitLabel: item.unit,
    });

    if (input.buyerId !== null) {
      store.upsert({
        tenantId: input.tenantId,
        buyerId: input.buyerId,
        normalizedItemName,
        normalizedUnit,
        lastUnitPriceIdr: item.unitPriceIdr,
        unitLabel: item.unit,
      });
    }
  }
}
