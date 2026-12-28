import type { LifecycleOrder } from "../domain/order-lifecycle";
import type { PriceMemoryRecord } from "../domain/price-memory";

export type TenantRecord = {
  id: string;
  displayName: string;
  whatsappPhone: string;
  creditBalance: number;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountHolder: string | null;
};

export type StoredOrder = LifecycleOrder & {
  buyerName: string | null;
  items: Array<{
    name: string;
    qty: number;
    unit: string | null;
    unitPriceIdr: number;
    lineTotalIdr: number;
  }>;
  notes: string | null;
  payments: Array<{
    amountIdr: number;
    waMessageId: string;
    recordedAt: number;
  }>;
};

export type ItemPriceMemoryRecord = {
  tenantId: string;
  normalizedItemName: string;
  lastUnitPrice: number;
  updatedAt: number;
};

export type AppStore = {
  getTenantById(tenantId: string): Promise<TenantRecord | null>;
  getTenantByPhone(phone: string): Promise<TenantRecord | null>;
  upsertTenant(tenant: TenantRecord): Promise<void>;
  saveOrder(order: StoredOrder): Promise<void>;
  getOrder(tenantId: string, orderId: string): Promise<StoredOrder | null>;
  listOpenReceivables(tenantId: string): Promise<StoredOrder[]>;
  listTomorrowDeliveries(tenantId: string): Promise<StoredOrder[]>;
  upsertPrice(record: PriceMemoryRecord): Promise<void>;
  lookupPrice(
    tenantId: string,
    buyerId: string | null,
    normalizedItemName: string,
    normalizedUnit: string,
  ): Promise<PriceMemoryRecord | null>;
  rememberItemPrice(record: ItemPriceMemoryRecord): Promise<void>;
  lookupItemPrice(
    tenantId: string,
    normalizedItemName: string,
  ): Promise<ItemPriceMemoryRecord | null>;
  getDailyOutboundCount(tenantId: string, dayKey: string): Promise<number>;
  incrementDailyOutboundCount(tenantId: string, dayKey: string): Promise<number>;
};
