-- Phase 0 hardening: 3-axis order status, idempotent payments/top-ups, and unit-aware price memory.

create type public.order_lifecycle_status as enum (
  'draft',
  'awaiting_confirmation',
  'confirmed',
  'cancelled'
);

create type public.delivery_status as enum (
  'pending',
  'delivered'
);

create type public.payment_status as enum (
  'unpaid',
  'partial',
  'paid'
);

alter table public.tenants
  alter column credit_balance set default 15;

alter table public.orders
  add column order_status public.order_lifecycle_status not null default 'draft',
  add column delivery_status public.delivery_status not null default 'pending',
  add column payment_status public.payment_status not null default 'unpaid',
  add column invoiced_at timestamptz,
  add column order_version integer not null default 1,
  add column revision_count integer not null default 0,
  add column short_code text,
  add constraint orders_order_version_positive check (order_version >= 1),
  add constraint orders_revision_count_non_negative check (revision_count >= 0);

update public.orders
set
  order_status = case
    when status = 'cancelled' then 'cancelled'::public.order_lifecycle_status
    when status = 'pending_check' then 'awaiting_confirmation'::public.order_lifecycle_status
    else 'confirmed'::public.order_lifecycle_status
  end,
  delivery_status = case
    when status in ('delivered', 'invoiced', 'partially_paid', 'paid')
      then 'delivered'::public.delivery_status
    else 'pending'::public.delivery_status
  end,
  payment_status = case
    when status = 'paid' or (total_idr > 0 and paid_amount_idr = total_idr)
      then 'paid'::public.payment_status
    when paid_amount_idr > 0 then 'partial'::public.payment_status
    else 'unpaid'::public.payment_status
  end,
  invoiced_at = case
    when status in ('invoiced', 'partially_paid', 'paid') then updated_at
    else null
  end;

alter table public.order_payments
  add column wa_message_id text;

update public.order_payments
set wa_message_id = idempotency_key
where wa_message_id is null;

alter table public.order_payments
  alter column wa_message_id set not null,
  add constraint order_payments_wa_message_id_present
    check (char_length(trim(wa_message_id)) > 0);

create unique index order_payments_tenant_wa_message_uidx
  on public.order_payments (tenant_id, wa_message_id);

alter table public.credit_ledger
  add column external_payment_id text;

update public.credit_ledger
set external_payment_id = idempotency_key
where entry_type = 'topup'
  and external_payment_id is null;

create unique index credit_ledger_tenant_external_payment_uidx
  on public.credit_ledger (tenant_id, external_payment_id)
  where entry_type = 'topup' and external_payment_id is not null;

alter table public.item_price_memory
  add column normalized_unit text not null default '';

update public.item_price_memory
set normalized_unit = lower(trim(coalesce(unit_label, '')));

alter table public.item_price_memory
  add constraint item_price_memory_normalized_unit_trimmed
    check (normalized_unit = lower(trim(normalized_unit)));

drop index if exists public.item_price_memory_tenant_buyer_item_uidx;

create unique index item_price_memory_tenant_buyer_item_unit_uidx
  on public.item_price_memory (
    tenant_id,
    (coalesce(buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    normalized_item_name,
    normalized_unit
  );

create table public.signed_link_uses (
  token_hash text primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  order_version integer not null,
  used_at timestamptz not null default now(),
  constraint signed_link_uses_token_hash_present check (char_length(trim(token_hash)) > 0),
  constraint signed_link_uses_order_version_positive check (order_version >= 1)
);

create index signed_link_uses_tenant_id_idx on public.signed_link_uses (tenant_id);
create index signed_link_uses_order_id_idx on public.signed_link_uses (order_id);

alter table public.signed_link_uses enable row level security;
alter table public.signed_link_uses force row level security;

create policy signed_link_uses_owner_select
  on public.signed_link_uses
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

revoke all on table public.signed_link_uses from public, anon, authenticated;
grant select on table public.signed_link_uses to authenticated;
grant select, insert, update, delete on table public.signed_link_uses to service_role;

grant usage on type public.order_lifecycle_status to authenticated, service_role;
grant usage on type public.delivery_status to authenticated, service_role;
grant usage on type public.payment_status to authenticated, service_role;
