import pg from "pg";
import type { PriceMemoryRecord } from "../domain/price-memory";
import type {
  AppStore,
  ItemPriceMemoryRecord,
  StoredOrder,
  TenantRecord,
} from "./store";

function mapTenant(row: Record<string, unknown>): TenantRecord {
  return {
    id: String(row.id),
    displayName: String(row.display_name),
    whatsappPhone: String(row.whatsapp_phone),
    creditBalance: Number(row.credit_balance),
    bankName: row.bank_name === null ? null : String(row.bank_name),
    bankAccountNumber:
      row.bank_account_number === null ? null : String(row.bank_account_number),
    bankAccountHolder:
      row.bank_account_holder === null ? null : String(row.bank_account_holder),
  };
}

export function createPostgresStore(connectionString: string): AppStore {
  const pool = new pg.Pool({ connectionString });
  const dailyOutbound = new Map<string, number>();

  function dailyKey(tenantId: string, dayKey: string): string {
    return `${tenantId}::${dayKey}`;
  }

  return {
    async getTenantById(tenantId) {
      const result = await pool.query(
        "select * from public.tenants where id = $1",
        [tenantId],
      );
      const row = result.rows[0] as Record<string, unknown> | undefined;
      return row === undefined ? null : mapTenant(row);
    },
    async getTenantByPhone(phone) {
      const result = await pool.query(
        "select * from public.tenants where whatsapp_phone = $1",
        [phone],
      );
      const row = result.rows[0] as Record<string, unknown> | undefined;
      return row === undefined ? null : mapTenant(row);
    },
    async upsertTenant(tenant) {
      await pool.query(
        `insert into public.tenants (
           id, owner_user_id, display_name, whatsapp_phone, credit_balance,
           bank_name, bank_account_number, bank_account_holder
         ) values ($1, $1, $2, $3, $4, $5, $6, $7)
         on conflict (id) do update set
           display_name = excluded.display_name,
           whatsapp_phone = excluded.whatsapp_phone,
           credit_balance = excluded.credit_balance,
           bank_name = excluded.bank_name,
           bank_account_number = excluded.bank_account_number,
           bank_account_holder = excluded.bank_account_holder`,
        [
          tenant.id,
          tenant.displayName,
          tenant.whatsappPhone,
          tenant.creditBalance,
          tenant.bankName,
          tenant.bankAccountNumber,
          tenant.bankAccountHolder,
        ],
      );
    },
    async saveOrder(order: StoredOrder) {
      await pool.query(
        `insert into public.orders (
           id, tenant_id, order_status, delivery_status, payment_status,
           invoiced_at, order_version, revision_count, buyer_name, shipping_notes,
           is_preorder, subtotal_idr, shipping_idr, total_idr, paid_amount_idr,
           cancellation_reason, short_code
         ) values (
           $1,$2,$3,$4,$5,to_timestamp($6 / 1000.0),$7,$8,$9,$10,$11,$12,0,$12,$13,$14,$15
         )
         on conflict (id) do update set
           order_status = excluded.order_status,
           delivery_status = excluded.delivery_status,
           payment_status = excluded.payment_status,
           invoiced_at = excluded.invoiced_at,
           order_version = excluded.order_version,
           revision_count = excluded.revision_count,
           paid_amount_idr = excluded.paid_amount_idr,
           cancellation_reason = excluded.cancellation_reason`,
        [
          order.id,
          order.tenantId,
          order.orderStatus,
          order.deliveryStatus,
          order.paymentStatus,
          order.invoicedAt,
          order.orderVersion,
          order.revisionCount,
          order.buyerName,
          order.notes,
          order.isPreorder,
          order.totalIdr,
          order.paidAmountIdr,
          order.cancellationReason,
          order.shortCode,
        ],
      );
    },
    async getOrder(tenantId, orderId) {
      const result = await pool.query(
        "select * from public.orders where tenant_id = $1 and id = $2",
        [tenantId, orderId],
      );
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (row === undefined) {
        return null;
      }
      return {
        id: String(row.id),
        tenantId: String(row.tenant_id),
        orderStatus: row.order_status as StoredOrder["orderStatus"],
        deliveryStatus: row.delivery_status as StoredOrder["deliveryStatus"],
        paymentStatus: row.payment_status as StoredOrder["paymentStatus"],
        invoicedAt:
          row.invoiced_at === null
            ? null
            : new Date(String(row.invoiced_at)).getTime(),
        orderVersion: Number(row.order_version),
        revisionCount: Number(row.revision_count),
        isPreorder: Boolean(row.is_preorder),
        totalIdr: Number(row.total_idr),
        paidAmountIdr: Number(row.paid_amount_idr),
        cancellationReason:
          row.cancellation_reason === null
            ? null
            : String(row.cancellation_reason),
        shortCode: row.short_code === null ? "#000" : String(row.short_code),
        buyerName: row.buyer_name === null ? null : String(row.buyer_name),
        items: [],
        notes: row.shipping_notes === null ? null : String(row.shipping_notes),
        payments: [],
      };
    },
    async listOpenReceivables(tenantId) {
      const result = await pool.query(
        `select id from public.orders
         where tenant_id = $1
           and invoiced_at is not null
           and payment_status <> 'paid'
           and order_status <> 'cancelled'`,
        [tenantId],
      );
      const orders: StoredOrder[] = [];
      for (const row of result.rows as Array<{ id: string }>) {
        const order = await this.getOrder(tenantId, row.id);
        if (order !== null) {
          orders.push(order);
        }
      }
      return orders;
    },
    async listTomorrowDeliveries(tenantId) {
      const result = await pool.query(
        `select id from public.orders
         where tenant_id = $1
           and order_status = 'confirmed'
           and delivery_status = 'pending'`,
        [tenantId],
      );
      const orders: StoredOrder[] = [];
      for (const row of result.rows as Array<{ id: string }>) {
        const order = await this.getOrder(tenantId, row.id);
        if (order !== null) {
          orders.push(order);
        }
      }
      return orders;
    },
    async upsertPrice(record: PriceMemoryRecord) {
      await pool.query(
        `insert into public.item_price_memory (
           tenant_id, buyer_id, normalized_item_name, normalized_unit,
           last_unit_price_idr, last_unit_price, unit_label
         ) values ($1,$2,$3,$4,$5,$5,$6)
         on conflict (
           tenant_id,
           (coalesce(buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)),
           normalized_item_name,
           normalized_unit
         ) do update set
           last_unit_price_idr = excluded.last_unit_price_idr,
           last_unit_price = excluded.last_unit_price,
           unit_label = excluded.unit_label,
           updated_at = now()`,
        [
          record.tenantId,
          record.buyerId,
          record.normalizedItemName,
          record.normalizedUnit,
          record.lastUnitPriceIdr,
          record.unitLabel,
        ],
      );
    },
    async lookupPrice(tenantId, buyerId, normalizedItemName, normalizedUnit) {
      const result = await pool.query(
        `select * from public.item_price_memory
         where tenant_id = $1
           and buyer_id is not distinct from $2
           and normalized_item_name = $3
           and normalized_unit = $4`,
        [tenantId, buyerId, normalizedItemName, normalizedUnit],
      );
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (row === undefined) {
        return null;
      }
      return {
        tenantId: String(row.tenant_id),
        buyerId: row.buyer_id === null ? null : String(row.buyer_id),
        normalizedItemName: String(row.normalized_item_name),
        normalizedUnit: String(row.normalized_unit),
        lastUnitPriceIdr: Number(row.last_unit_price_idr),
        unitLabel: row.unit_label === null ? null : String(row.unit_label),
      };
    },
    async rememberItemPrice(record: ItemPriceMemoryRecord) {
      if (!Number.isInteger(record.lastUnitPrice) || record.lastUnitPrice <= 0) {
        throw new Error("lastUnitPrice must be a positive integer");
      }
      await pool.query(
        `insert into public.item_price_memory (
           tenant_id, buyer_id, normalized_item_name, normalized_unit,
           last_unit_price_idr, last_unit_price, unit_label, updated_at
         ) values ($1, null, $2, '', $3, $3, null, to_timestamp($4 / 1000.0))
         on conflict (
           tenant_id,
           (coalesce(buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)),
           normalized_item_name,
           normalized_unit
         ) do update set
           last_unit_price_idr = excluded.last_unit_price_idr,
           last_unit_price = excluded.last_unit_price,
           updated_at = excluded.updated_at`,
        [
          record.tenantId,
          record.normalizedItemName,
          record.lastUnitPrice,
          record.updatedAt,
        ],
      );
    },
    async lookupItemPrice(tenantId, normalizedItemName) {
      const result = await pool.query(
        `select tenant_id, normalized_item_name,
                coalesce(last_unit_price, last_unit_price_idr) as last_unit_price,
                updated_at
         from public.item_price_memory
         where tenant_id = $1
           and normalized_item_name = $2
           and buyer_id is null
         order by updated_at desc
         limit 1`,
        [tenantId, normalizedItemName],
      );
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (row === undefined) {
        return null;
      }
      return {
        tenantId: String(row.tenant_id),
        normalizedItemName: String(row.normalized_item_name),
        lastUnitPrice: Number(row.last_unit_price),
        updatedAt: new Date(String(row.updated_at)).getTime(),
      };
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
