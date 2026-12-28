import type { PriceMemoryRecord } from "../domain/price-memory";
import type { AppStore, StoredOrder, TenantRecord } from "./store";

function priceKey(
  tenantId: string,
  buyerId: string | null,
  name: string,
  unit: string,
): string {
  return `${tenantId}::${buyerId ?? "none"}::${name}::${unit}`;
}

export function createInMemoryStore(
  seedTenants: TenantRecord[] = [],
): AppStore {
  const tenants = new Map<string, TenantRecord>();
  const orders = new Map<string, StoredOrder>();
  const prices = new Map<string, PriceMemoryRecord>();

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
  };
}
