-- Additive tenant-level last-price memory for Phase 0 auto-fill.
-- Safe after 002/003: creates the simpler table only when missing, then
-- ensures last_unit_price exists on the richer item_price_memory table.

create table if not exists public.item_price_memory (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  normalized_item_name text not null,
  last_unit_price bigint not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, normalized_item_name),
  constraint item_price_memory_simple_normalized_item_name_present
    check (char_length(trim(normalized_item_name)) > 0),
  constraint item_price_memory_simple_last_unit_price_positive
    check (last_unit_price > 0)
);

alter table public.item_price_memory
  add column if not exists last_unit_price bigint;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'item_price_memory'
      and column_name = 'last_unit_price_idr'
  ) then
    update public.item_price_memory
    set last_unit_price = last_unit_price_idr
    where last_unit_price is null
      and last_unit_price_idr is not null;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'item_price_memory_last_unit_price_positive'
      and conrelid = 'public.item_price_memory'::regclass
  ) then
    alter table public.item_price_memory
      add constraint item_price_memory_last_unit_price_positive
      check (last_unit_price is null or last_unit_price > 0);
  end if;
end $$;

create index if not exists item_price_memory_tenant_item_name_idx
  on public.item_price_memory (tenant_id, normalized_item_name);

alter table public.item_price_memory enable row level security;
alter table public.item_price_memory force row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'item_price_memory'
      and policyname = 'item_price_memory_owner_select'
  ) then
    create policy item_price_memory_owner_select
      on public.item_price_memory
      for select
      to authenticated
      using (
        tenant_id in (
          select t.id
          from public.tenants t
          where t.owner_user_id = (select auth.uid())
        )
      );
  end if;
end $$;

revoke all on table public.item_price_memory from public, anon, authenticated;
grant select, insert, update on table public.item_price_memory to authenticated;
grant select, insert, update, delete on table public.item_price_memory to service_role;
