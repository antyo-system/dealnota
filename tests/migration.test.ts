import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("phase 0 migrations", () => {
  it("keeps item_price_memory tenant RLS from 002", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/002_item_price_memory.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("create table public.item_price_memory");
    expect(sql).toContain("force row level security");
  });

  it("adds 3-axis status, idempotent payment keys, and unit-aware price memory", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/003_phase0_hardening.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("order_lifecycle_status");
    expect(sql).toContain("delivery_status");
    expect(sql).toContain("payment_status");
    expect(sql).toContain("invoiced_at");
    expect(sql).toContain("order_version");
    expect(sql).toContain("revision_count");
    expect(sql).toContain("order_payments_tenant_wa_message_uidx");
    expect(sql).toContain("credit_ledger_tenant_external_payment_uidx");
    expect(sql).toContain("normalized_unit");
    expect(sql).toContain("item_price_memory_tenant_buyer_item_unit_uidx");
  });

  it("adds additive tenant last-price columns in 004", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/004_item_price_memory.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("last_unit_price");
    expect(sql).toContain("normalized_item_name");
    expect(sql).toContain("tenant_id");
    expect(sql).toContain("updated_at");
    expect(sql).toContain("force row level security");
  });
});
