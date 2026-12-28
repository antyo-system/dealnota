import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("item_price_memory migration", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/002_item_price_memory.sql", import.meta.url),
    "utf8",
  );

  it("creates item_price_memory with tenant RLS and the coalesced unique index", () => {
    expect(sql).toContain("create table public.item_price_memory");
    expect(sql).toContain("tenant_id uuid not null references public.tenants");
    expect(sql).toContain("buyer_id uuid references public.buyers");
    expect(sql).toContain("normalized_item_name text not null");
    expect(sql).toContain("last_unit_price_idr bigint not null");
    expect(sql).toContain("unit_label text");
    expect(sql).toContain("updated_at timestamptz not null default now()");
    expect(sql).toContain("check (last_unit_price_idr > 0)");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("force row level security");
    expect(sql).toContain("item_price_memory_owner_select");
    expect(sql).toContain(
      "coalesce(buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)",
    );
  });
});
