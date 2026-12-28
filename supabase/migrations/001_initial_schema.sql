-- DealNota initial schema: multi-tenant orders, buyers, invoice credits, payments, webhook idempotency, and incoming message debounce buffer.
-- Apply with the Supabase SQL editor or `supabase db push` / migration runner.

create extension if not exists pgcrypto;

create type public.order_status as enum (
  'pending_check',
  'confirmed',
  'delivered',
  'invoiced',
  'partially_paid',
  'paid',
  'cancelled'
);

create type public.credit_entry_type as enum (
  'onboarding_bonus',
  'topup',
  'invoice_deduction',
  'manual_adjustment'
);

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  display_name text not null,
  whatsapp_phone text not null unique,
  credit_balance integer not null default 30,
  bank_name text,
  bank_account_number text,
  bank_account_holder text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenants_display_name_present check (char_length(trim(display_name)) > 0),
  constraint tenants_whatsapp_phone_present check (char_length(trim(whatsapp_phone)) > 0),
  constraint tenants_credit_balance_non_negative check (credit_balance >= 0)
);

create table public.buyers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  phone text,
  default_address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint buyers_name_present check (char_length(trim(name)) > 0)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  buyer_id uuid references public.buyers (id) on delete set null,
  status public.order_status not null default 'pending_check',
  buyer_name text,
  buyer_phone text,
  shipping_address text,
  shipping_notes text,
  is_preorder boolean not null default false,
  is_self_pickup boolean not null default false,
  subtotal_idr bigint not null default 0,
  shipping_idr bigint not null default 0,
  total_idr bigint not null default 0,
  paid_amount_idr bigint not null default 0,
  cancellation_reason text,
  delivery_proof_url text,
  invoice_pdf_url text,
  bot_reply_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_subtotal_idr_non_negative check (subtotal_idr >= 0),
  constraint orders_shipping_idr_non_negative check (shipping_idr >= 0),
  constraint orders_total_idr_non_negative check (total_idr >= 0),
  constraint orders_total_matches_parts check (total_idr = subtotal_idr + shipping_idr),
  constraint orders_paid_amount_idr_non_negative check (paid_amount_idr >= 0),
  constraint orders_paid_amount_idr_lte_total check (paid_amount_idr <= total_idr),
  constraint orders_bot_reply_count_capped check (bot_reply_count >= 0 and bot_reply_count <= 3),
  constraint orders_self_pickup_address check (
    is_self_pickup or shipping_address is null or char_length(trim(shipping_address)) > 0
  )
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  sku text,
  name text not null,
  unit text,
  quantity integer not null,
  unit_price_idr bigint not null,
  line_total_idr bigint not null,
  created_at timestamptz not null default now(),
  constraint order_items_name_present check (char_length(trim(name)) > 0),
  constraint order_items_quantity_positive check (quantity > 0),
  constraint order_items_unit_price_idr_non_negative check (unit_price_idr >= 0),
  constraint order_items_line_total_matches check (line_total_idr = quantity * unit_price_idr)
);

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  amount_idr bigint not null,
  payment_method text,
  note text,
  idempotency_key text not null unique,
  recorded_at timestamptz not null default now(),
  constraint order_payments_amount_idr_positive check (amount_idr > 0),
  constraint order_payments_idempotency_key_present check (char_length(trim(idempotency_key)) > 0)
);

create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  order_id uuid references public.orders (id) on delete restrict,
  entry_type public.credit_entry_type not null,
  amount integer not null,
  balance_after integer not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  constraint credit_ledger_amount_nonzero check (amount <> 0),
  constraint credit_ledger_balance_after_non_negative check (balance_after >= 0),
  constraint credit_ledger_idempotency_key_present check (char_length(trim(idempotency_key)) > 0),
  constraint credit_ledger_invoice_deduction_shape check (
    entry_type <> 'invoice_deduction'
    or (order_id is not null and amount = -1)
  )
);

create table public.webhook_events (
  meta_message_id text primary key,
  tenant_id uuid references public.tenants (id) on delete set null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint webhook_events_meta_message_id_present check (char_length(trim(meta_message_id)) > 0)
);

create table public.incoming_message_buffer (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  meta_message_id text not null unique,
  message_type text not null,
  body_text text,
  media_url text,
  received_at timestamptz not null default now(),
  flushed_at timestamptz
);

create index tenants_owner_user_id_idx on public.tenants (owner_user_id);
create index buyers_tenant_id_idx on public.buyers (tenant_id);
create unique index buyers_tenant_id_name_normalized_idx
  on public.buyers (tenant_id, (lower(trim(name))));
create index orders_tenant_id_idx on public.orders (tenant_id);
create index orders_buyer_id_idx on public.orders (buyer_id);
create index orders_tenant_status_created_idx on public.orders (tenant_id, status, created_at desc);
create index orders_tenant_open_piutang_idx on public.orders (tenant_id, created_at desc)
  where status in ('invoiced', 'partially_paid');
create index order_items_tenant_id_idx on public.order_items (tenant_id);
create index order_items_order_id_idx on public.order_items (order_id);
create index order_payments_tenant_id_idx on public.order_payments (tenant_id);
create index order_payments_order_id_idx on public.order_payments (order_id);
create index credit_ledger_tenant_id_created_idx on public.credit_ledger (tenant_id, created_at desc);
create index credit_ledger_order_id_idx on public.credit_ledger (order_id);
create unique index credit_ledger_one_invoice_deduction_per_order_idx
  on public.credit_ledger (order_id)
  where entry_type = 'invoice_deduction' and order_id is not null;
create index webhook_events_tenant_id_idx on public.webhook_events (tenant_id);
create index webhook_events_unprocessed_idx on public.webhook_events (created_at)
  where processed_at is null;
create index incoming_message_buffer_tenant_id_idx on public.incoming_message_buffer (tenant_id);
create index incoming_message_buffer_unflushed_idx
  on public.incoming_message_buffer (tenant_id, received_at asc)
  where flushed_at is null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tenants_set_updated_at
before update on public.tenants
for each row
execute procedure public.set_updated_at();

create trigger buyers_set_updated_at
before update on public.buyers
for each row
execute procedure public.set_updated_at();

create trigger orders_set_updated_at
before update on public.orders
for each row
execute procedure public.set_updated_at();

create or replace function public.enforce_order_item_tenant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order_tenant_id uuid;
begin
  select o.tenant_id
    into v_order_tenant_id
  from public.orders o
  where o.id = new.order_id;

  if v_order_tenant_id is null then
    raise exception 'order % not found', new.order_id;
  end if;

  if new.tenant_id <> v_order_tenant_id then
    raise exception 'order_items.tenant_id must match orders.tenant_id';
  end if;

  return new;
end;
$$;

create trigger order_items_enforce_tenant
before insert or update on public.order_items
for each row
execute procedure public.enforce_order_item_tenant();

create or replace function public.enforce_order_buyer_tenant()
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
    raise exception 'orders.buyer_id must belong to the same tenant';
  end if;

  return new;
end;
$$;

create trigger orders_enforce_buyer_tenant
before insert or update on public.orders
for each row
execute procedure public.enforce_order_buyer_tenant();

create or replace function public.enforce_order_payment_tenant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order_tenant_id uuid;
begin
  select o.tenant_id
    into v_order_tenant_id
  from public.orders o
  where o.id = new.order_id;

  if v_order_tenant_id is null then
    raise exception 'order % not found', new.order_id;
  end if;

  if new.tenant_id <> v_order_tenant_id then
    raise exception 'order_payments.tenant_id must match orders.tenant_id';
  end if;

  return new;
end;
$$;

create trigger order_payments_enforce_tenant
before insert or update on public.order_payments
for each row
execute procedure public.enforce_order_payment_tenant();

create or replace function public.record_onboarding_bonus()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.credit_balance > 0 then
    insert into public.credit_ledger (
      tenant_id,
      entry_type,
      amount,
      balance_after,
      idempotency_key
    ) values (
      new.id,
      'onboarding_bonus',
      new.credit_balance,
      new.credit_balance,
      'onboarding:' || new.id::text
    );
  end if;

  return new;
end;
$$;

create trigger tenants_record_onboarding_bonus
after insert on public.tenants
for each row
execute procedure public.record_onboarding_bonus();

create or replace function public.deduct_invoice_credit(
  p_tenant_id uuid,
  p_order_id uuid,
  p_idempotency_key text
)
returns table (
  ledger_id uuid,
  tenant_id uuid,
  order_id uuid,
  credit_balance integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.credit_ledger%rowtype;
  v_balance integer;
  v_order public.orders%rowtype;
  v_ledger_id uuid;
begin
  if p_tenant_id is null or p_order_id is null then
    raise exception 'tenant_id and order_id are required';
  end if;

  if p_idempotency_key is null or char_length(trim(p_idempotency_key)) = 0 then
    raise exception 'idempotency_key is required';
  end if;

  select t.credit_balance
    into v_balance
  from public.tenants t
  where t.id = p_tenant_id
  for update;

  if not found then
    raise exception 'tenant not found';
  end if;

  select cl.*
    into v_existing
  from public.credit_ledger cl
  where cl.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.tenant_id <> p_tenant_id
      or v_existing.order_id is distinct from p_order_id
      or v_existing.entry_type <> 'invoice_deduction' then
      raise exception 'idempotency_key already used for a different operation';
    end if;

    ledger_id := v_existing.id;
    tenant_id := v_existing.tenant_id;
    order_id := v_existing.order_id;
    credit_balance := v_existing.balance_after;
    already_processed := true;
    return next;
    return;
  end if;

  select o.*
    into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'order not found';
  end if;

  if v_order.tenant_id <> p_tenant_id then
    raise exception 'order does not belong to tenant';
  end if;

  if v_order.status <> 'invoiced'
    and v_order.status <> 'partially_paid'
    and v_order.status <> 'paid' then
    raise exception 'invoice credit can be deducted only after the order is invoiced';
  end if;

  select cl.*
    into v_existing
  from public.credit_ledger cl
  where cl.order_id = p_order_id
    and cl.entry_type = 'invoice_deduction';

  if found then
    ledger_id := v_existing.id;
    tenant_id := v_existing.tenant_id;
    order_id := v_existing.order_id;
    credit_balance := v_existing.balance_after;
    already_processed := true;
    return next;
    return;
  end if;

  if v_balance < 1 then
    raise exception 'insufficient credits';
  end if;

  update public.tenants t
    set credit_balance = t.credit_balance - 1
  where t.id = p_tenant_id
  returning t.credit_balance into v_balance;

  insert into public.credit_ledger (
    tenant_id,
    order_id,
    entry_type,
    amount,
    balance_after,
    idempotency_key
  ) values (
    p_tenant_id,
    p_order_id,
    'invoice_deduction',
    -1,
    v_balance,
    p_idempotency_key
  )
  returning id into v_ledger_id;

  ledger_id := v_ledger_id;
  tenant_id := p_tenant_id;
  order_id := p_order_id;
  credit_balance := v_balance;
  already_processed := false;
  return next;
end;
$$;

create or replace function public.record_order_payment(
  p_tenant_id uuid,
  p_order_id uuid,
  p_amount_idr bigint,
  p_idempotency_key text,
  p_payment_method text default null,
  p_note text default null
)
returns table (
  payment_id uuid,
  tenant_id uuid,
  order_id uuid,
  paid_amount_idr bigint,
  remaining_idr bigint,
  status public.order_status,
  already_processed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.order_payments%rowtype;
  v_order public.orders%rowtype;
  v_payment_id uuid;
  v_paid_amount_idr bigint;
  v_status public.order_status;
begin
  if p_tenant_id is null or p_order_id is null then
    raise exception 'tenant_id and order_id are required';
  end if;

  if p_amount_idr is null or p_amount_idr <= 0 then
    raise exception 'amount_idr must be a positive integer';
  end if;

  if p_idempotency_key is null or char_length(trim(p_idempotency_key)) = 0 then
    raise exception 'idempotency_key is required';
  end if;

  select op.*
    into v_existing
  from public.order_payments op
  where op.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.tenant_id <> p_tenant_id
      or v_existing.order_id <> p_order_id
      or v_existing.amount_idr <> p_amount_idr then
      raise exception 'idempotency_key already used for a different operation';
    end if;

    select o.*
      into v_order
    from public.orders o
    where o.id = v_existing.order_id;

    payment_id := v_existing.id;
    tenant_id := v_existing.tenant_id;
    order_id := v_existing.order_id;
    paid_amount_idr := v_order.paid_amount_idr;
    remaining_idr := v_order.total_idr - v_order.paid_amount_idr;
    status := v_order.status;
    already_processed := true;
    return next;
    return;
  end if;

  select o.*
    into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'order not found';
  end if;

  if v_order.tenant_id <> p_tenant_id then
    raise exception 'order does not belong to tenant';
  end if;

  select op.*
    into v_existing
  from public.order_payments op
  where op.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.tenant_id <> p_tenant_id
      or v_existing.order_id <> p_order_id
      or v_existing.amount_idr <> p_amount_idr then
      raise exception 'idempotency_key already used for a different operation';
    end if;

    payment_id := v_existing.id;
    tenant_id := v_existing.tenant_id;
    order_id := v_existing.order_id;
    paid_amount_idr := v_order.paid_amount_idr;
    remaining_idr := v_order.total_idr - v_order.paid_amount_idr;
    status := v_order.status;
    already_processed := true;
    return next;
    return;
  end if;

  if v_order.status = 'cancelled' or v_order.status = 'paid' then
    raise exception 'payments cannot be recorded for cancelled or paid orders';
  end if;

  if v_order.paid_amount_idr + p_amount_idr > v_order.total_idr then
    raise exception 'payment exceeds remaining order balance';
  end if;

  insert into public.order_payments (
    tenant_id,
    order_id,
    amount_idr,
    payment_method,
    note,
    idempotency_key
  ) values (
    p_tenant_id,
    p_order_id,
    p_amount_idr,
    p_payment_method,
    p_note,
    p_idempotency_key
  )
  returning id into v_payment_id;

  v_paid_amount_idr := v_order.paid_amount_idr + p_amount_idr;
  v_status := v_order.status;

  if v_order.status in ('invoiced', 'partially_paid') then
    if v_paid_amount_idr = v_order.total_idr then
      v_status := 'paid';
    else
      v_status := 'partially_paid';
    end if;
  end if;

  update public.orders o
    set
      paid_amount_idr = v_paid_amount_idr,
      status = v_status
  where o.id = p_order_id;

  payment_id := v_payment_id;
  tenant_id := p_tenant_id;
  order_id := p_order_id;
  paid_amount_idr := v_paid_amount_idr;
  remaining_idr := v_order.total_idr - v_paid_amount_idr;
  status := v_status;
  already_processed := false;
  return next;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.enforce_order_item_tenant() from public, anon, authenticated;
revoke all on function public.enforce_order_buyer_tenant() from public, anon, authenticated;
revoke all on function public.enforce_order_payment_tenant() from public, anon, authenticated;
revoke all on function public.record_onboarding_bonus() from public, anon, authenticated;
revoke all on function public.deduct_invoice_credit(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.record_order_payment(uuid, uuid, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.deduct_invoice_credit(uuid, uuid, text) to service_role;
grant execute on function public.record_order_payment(uuid, uuid, bigint, text, text, text) to service_role;

alter table public.tenants enable row level security;
alter table public.buyers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_payments enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.webhook_events enable row level security;
alter table public.incoming_message_buffer enable row level security;

alter table public.tenants force row level security;
alter table public.buyers force row level security;
alter table public.orders force row level security;
alter table public.order_items force row level security;
alter table public.order_payments force row level security;
alter table public.credit_ledger force row level security;
alter table public.webhook_events force row level security;
alter table public.incoming_message_buffer force row level security;

create policy tenants_owner_select
  on public.tenants
  for select
  to authenticated
  using ((select auth.uid()) = owner_user_id);

create policy tenants_owner_update
  on public.tenants
  for update
  to authenticated
  using ((select auth.uid()) = owner_user_id)
  with check ((select auth.uid()) = owner_user_id);

create policy buyers_owner_select
  on public.buyers
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy buyers_owner_insert
  on public.buyers
  for insert
  to authenticated
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy buyers_owner_update
  on public.buyers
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

create policy orders_owner_select
  on public.orders
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy orders_owner_insert
  on public.orders
  for insert
  to authenticated
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy orders_owner_update
  on public.orders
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

create policy order_items_owner_select
  on public.order_items
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy order_items_owner_insert
  on public.order_items
  for insert
  to authenticated
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy order_items_owner_update
  on public.order_items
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

create policy order_payments_owner_select
  on public.order_payments
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy order_payments_owner_insert
  on public.order_payments
  for insert
  to authenticated
  with check (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy credit_ledger_owner_select
  on public.credit_ledger
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy webhook_events_owner_select
  on public.webhook_events
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

create policy incoming_message_buffer_owner_select
  on public.incoming_message_buffer
  for select
  to authenticated
  using (
    tenant_id in (
      select t.id
      from public.tenants t
      where t.owner_user_id = (select auth.uid())
    )
  );

revoke all on table public.tenants from public, anon, authenticated;
revoke all on table public.buyers from public, anon, authenticated;
revoke all on table public.orders from public, anon, authenticated;
revoke all on table public.order_items from public, anon, authenticated;
revoke all on table public.order_payments from public, anon, authenticated;
revoke all on table public.credit_ledger from public, anon, authenticated;
revoke all on table public.webhook_events from public, anon, authenticated;
revoke all on table public.incoming_message_buffer from public, anon, authenticated;

grant select on table public.tenants to authenticated;
grant update (
  display_name,
  bank_name,
  bank_account_number,
  bank_account_holder
) on table public.tenants to authenticated;
grant select, insert, update on table public.buyers to authenticated;
grant select, insert, update on table public.orders to authenticated;
grant select, insert, update on table public.order_items to authenticated;
grant select, insert on table public.order_payments to authenticated;
grant select on table public.credit_ledger to authenticated;
grant select on table public.webhook_events to authenticated;
grant select on table public.incoming_message_buffer to authenticated;

grant select, insert, update, delete on table public.tenants to service_role;
grant select, insert, update, delete on table public.buyers to service_role;
grant select, insert, update, delete on table public.orders to service_role;
grant select, insert, update, delete on table public.order_items to service_role;
grant select, insert, update, delete on table public.order_payments to service_role;
grant select, insert, update, delete on table public.credit_ledger to service_role;
grant select, insert, update, delete on table public.webhook_events to service_role;
grant select, insert, update, delete on table public.incoming_message_buffer to service_role;

grant usage on type public.order_status to authenticated, service_role;
grant usage on type public.credit_entry_type to authenticated, service_role;
