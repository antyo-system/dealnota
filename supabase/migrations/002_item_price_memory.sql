-- Passive last-price memory per tenant, with optional buyer-specific overrides.

create table public.item_price_memory (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  buyer_id uuid references public.buyers (id) on delete cascade,
  normalized_item_name text not null,
  last_unit_price_idr bigint not null,
  unit_label text,
  updated_at timestamptz not null default now(),
  constraint item_price_memory_normalized_item_name_present
    check (char_length(trim(normalized_item_name)) > 0),
  constraint item_price_memory_last_unit_price_idr_positive
    check (last_unit_price_idr > 0),
  constraint item_price_memory_unit_label_present
    check (unit_label is null or char_length(trim(unit_label)) > 0)
);

create index item_price_memory_tenant_id_idx
  on public.item_price_memory (tenant_id);
create index item_price_memory_buyer_id_idx
  on public.item_price_memory (buyer_id);
create unique index item_price_memory_tenant_buyer_item_uidx
  on public.item_price_memory (
    tenant_id,
    (coalesce(buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    normalized_item_name
  );

create trigger item_price_memory_set_updated_at
before update on public.item_price_memory
for each row
execute procedure public.set_updated_at();

create or replace function public.enforce_item_price_memory_buyer_tenant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_buyer_tenant_id uuid;
begin
  if new.buyer_id is null then
    return new;
  end if;

  select b.tenant_id
    into v_buyer_tenant_id
  from public.buyers b
  where b.id = new.buyer_id;

  if v_buyer_tenant_id is null then
    raise exception 'buyer % not found', new.buyer_id;
  end if;

  if new.tenant_id <> v_buyer_tenant_id then
    raise exception 'item_price_memory.buyer_id must belong to the same tenant';
  end if;

  return new;
end;
$$;

create trigger item_price_memory_enforce_buyer_tenant
before insert or update on public.item_price_memory
for each row
execute procedure public.enforce_item_price_memory_buyer_tenant();

revoke all on function public.enforce_item_price_memory_buyer_tenant() from public, anon, authenticated;

alter table public.item_price_memory enable row level security;
alter table public.item_price_memory force row level security;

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

create policy item_price_memory_owner_insert
  on public.item_price_memory
  for insert
  to authenticated
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy item_price_memory_owner_update
  on public.item_price_memory
  for update
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  )
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

revoke all on table public.item_price_memory from public, anon, authenticated;
grant select, insert, update on table public.item_price_memory to authenticated;
grant select, insert, update, delete on table public.item_price_memory to service_role;
