import type { PriceMemoryRecord } from "../domain/price-memory";
import type {
  AppStore,
  ItemPriceMemoryRecord,
  StoredOrder,
  TenantRecord,
} from "./store";

function priceKey(
  tenantId: string,
  buyerId: string | null,
  name: string,
  unit: string,
): string {
  return `${tenantId}::${buyerId ?? "none"}::${name}::${unit}`;
}

function itemPriceKey(tenantId: string, normalizedItemName: string): string {
  return `${tenantId}::${normalizedItemName}`;
}

function dailyKey(tenantId: string, dayKey: string): string {
  return `${tenantId}::${dayKey}`;
}

export function createInMemoryStore(
  seedTenants: TenantRecord[] = [],
): AppStore {
  const tenants = new Map<string, TenantRecord>();
  const orders = new Map<string, StoredOrder>();
  const prices = new Map<string, PriceMemoryRecord>();
  const itemPrices = new Map<string, ItemPriceMemoryRecord>();
  const dailyOutbound = new Map<string, number>();

  for (const tenant of seedTenants) {
    tenants.set(tenant.id, tenant);
  }

  return {
    async getTenantById(tenantId) {
      return tenants.get(tenantId) ?? null;
    },
    async getTenantByPhone(phone) {
      const normalized = phone.replace(/[^\d]/g, "");
      for (const tenant of tenants.values()) {
        if (tenant.whatsappPhone.replace(/[^\d]/g, "") === normalized) {
          return tenant;
        }
      }
      return null;
    },
    async upsertTenant(tenant) {
      tenants.set(tenant.id, tenant);
    },
    async saveOrder(order) {
      orders.set(`${order.tenantId}::${order.id}`, order);
    },
    async getOrder(tenantId, orderId) {
      return orders.get(`${tenantId}::${orderId}`) ?? null;
    },
    async listOpenReceivables(tenantId) {
      return [...orders.values()].filter(
        (order) =>
          order.tenantId === tenantId &&
          order.invoicedAt !== null &&
          order.paymentStatus !== "paid" &&
          order.orderStatus !== "cancelled",
      );
    },
    async listTomorrowDeliveries(tenantId) {
      return [...orders.values()].filter(
        (order) =>
          order.tenantId === tenantId &&
          order.orderStatus === "confirmed" &&
          order.deliveryStatus === "pending" &&
          order.notes !== null &&
          /besok/i.test(order.notes),
      );
    },
    async upsertPrice(record) {
      prices.set(
        priceKey(
          record.tenantId,
          record.buyerId,
          record.normalizedItemName,
          record.normalizedUnit,
        ),
        record,
      );
    },
    async lookupPrice(tenantId, buyerId, normalizedItemName, normalizedUnit) {
      return (
        prices.get(
          priceKey(tenantId, buyerId, normalizedItemName, normalizedUnit),
        ) ?? null
      );
    },
    async rememberItemPrice(record) {
      if (!Number.isInteger(record.lastUnitPrice) || record.lastUnitPrice <= 0) {
        throw new Error("lastUnitPrice must be a positive integer");
      }
      itemPrices.set(itemPriceKey(record.tenantId, record.normalizedItemName), {
        ...record,
      });
    },
    async lookupItemPrice(tenantId, normalizedItemName) {
      return itemPrices.get(itemPriceKey(tenantId, normalizedItemName)) ?? null;
    },
    async getDailyOutboundCount(tenantId, dayKey) {
      return dailyOutbound.get(dailyKey(tenantId, dayKey)) ?? 0;
    },
    async incrementDailyOutboundCount(tenantId, dayKey) {
      const next = (dailyOutbound.get(dailyKey(tenantId, dayKey)) ?? 0) + 1;
      dailyOutbound.set(dailyKey(tenantId, dayKey), next);
      return next;
    },
  };
}
