
-- =========================================================
-- VILORA DATABASE - UNIFIED FOUNDATION
-- Saudi Events & Celebrations Platform
-- =========================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------
-- 1. ENUM TYPES
-- ---------------------------------------------------------

do $$
begin
  create type public.user_role as enum (
    'customer', 'provider', 'admin'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.order_status as enum (
    'new',
    'pending_review',
    'confirmed',
    'in_progress',
    'completed',
    'cancelled'
  );
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------
-- 2. PROFILES
-- ---------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  role public.user_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists updated_at timestamptz default now();

-- Create customer profile after registration.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.raw_user_meta_data ->> 'phone',
    'customer'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- ---------------------------------------------------------
-- 3. PROVIDERS
-- ---------------------------------------------------------

create table if not exists public.providers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null,
  business_name text not null,
  city text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'suspended')),
  documents jsonb not null default '[]',
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.providers
  add column if not exists approved_at timestamptz;

-- ---------------------------------------------------------
-- 4. SERVICES
-- ---------------------------------------------------------

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references public.providers(id) on delete restrict,
  name text not null,
  category text not null,
  description text,
  base_price numeric(12,2) not null check (base_price >= 0),
  city text not null,
  is_published boolean not null default false,
  is_demo boolean not null default true,
  pricing_rules jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 5. ORDERS
-- ---------------------------------------------------------

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  event_type text not null,
  event_date date not null,
  city text not null,
  neighborhood text,
  guest_count integer check (guest_count is null or guest_count > 0),
  budget numeric(12,2) check (budget is null or budget >= 0),
  status public.order_status not null default 'pending_review',
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  deposit numeric(12,2) not null default 0 check (deposit >= 0),
  notes text,
  confirmed_at timestamptz,
  reviewed_at timestamptz,
  cancellation_reason text,
  created_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists confirmed_at timestamptz,
  add column if not exists reviewed_at timestamptz,
  add column if not exists cancellation_reason text;

alter table public.orders
  alter column status set default 'pending_review';

-- ---------------------------------------------------------
-- 6. ORDER ITEMS
-- ---------------------------------------------------------

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  service_name_snapshot text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  options_snapshot jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.order_items
  add column if not exists slot_id uuid;

-- ---------------------------------------------------------
-- 7. SERVICE AVAILABILITY
-- ---------------------------------------------------------

create table if not exists public.service_slots (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null default 1 check (capacity > 0),
  reserved_count integer not null default 0
    check (reserved_count >= 0 and reserved_count <= capacity),
  status text not null default 'open'
    check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  constraint valid_slot_time check (ends_at > starts_at),
  unique (service_id, starts_at, ends_at)
);

alter table public.order_items
  drop constraint if exists order_items_slot_id_fkey;

alter table public.order_items
  add constraint order_items_slot_id_fkey
  foreign key (slot_id)
  references public.service_slots(id)
  on delete set null;

-- ---------------------------------------------------------
-- 8. PAYMENTS
-- ---------------------------------------------------------

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  customer_id uuid references public.profiles(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'SAR',
  payment_type text not null default 'deposit'
    check (payment_type in ('deposit', 'balance', 'full', 'refund')),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'paid', 'failed', 'refunded')),
  gateway text,
  gateway_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists payments_gateway_reference_unique
on public.payments(gateway, gateway_reference)
where gateway_reference is not null;

-- ---------------------------------------------------------
-- 9. LOYALTY
-- ---------------------------------------------------------

create table if not exists public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  points integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

-- One point per 15 SAR of eligible completed paid purchases.
-- Points must be issued by trusted server-side logic after payment
-- and order completion. Never issue points from the mobile client.

-- ---------------------------------------------------------
-- 10. NOTIFICATIONS
-- ---------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  type text not null default 'general',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 11. ADMIN AUDIT LOG
-- ---------------------------------------------------------

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 12. ADMIN PERMISSION FUNCTION
-- ---------------------------------------------------------

create or replace function public.is_vilora_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_vilora_admin() from public;
grant execute on function public.is_vilora_admin()
to authenticated;

-- ---------------------------------------------------------
-- 13. INDEXES
-- ---------------------------------------------------------

create index if not exists orders_customer_id_idx
on public.orders(customer_id);

create index if not exists orders_status_idx
on public.orders(status);

create index if not exists orders_event_date_idx
on public.orders(event_date);

create index if not exists order_items_order_id_idx
on public.order_items(order_id);

create index if not exists services_provider_id_idx
on public.services(provider_id);

create index if not exists service_slots_service_id_idx
on public.service_slots(service_id);

create index if not exists payments_order_id_idx
on public.payments(order_id);

create index if not exists notifications_user_id_idx
on public.notifications(user_id);

-- ---------------------------------------------------------
-- 14. ENABLE ROW LEVEL SECURITY
-- ---------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.providers enable row level security;
alter table public.services enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.service_slots enable row level security;
alter table public.payments enable row level security;
alter table public.loyalty_ledger enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------
-- 15. PROFILES POLICIES
-- ---------------------------------------------------------

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile"
on public.profiles for select
to authenticated
using (id = (select auth.uid()) or public.is_vilora_admin());

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
on public.profiles for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()) and role = 'customer');

-- ---------------------------------------------------------
-- 16. PROVIDER POLICIES
-- ---------------------------------------------------------

drop policy if exists "Approved providers are public" on public.providers;
create policy "Approved providers are public"
on public.providers for select
to anon, authenticated
using (status = 'approved');

drop policy if exists "Provider owner reads own record" on public.providers;
create policy "Provider owner reads own record"
on public.providers for select
to authenticated
using (owner_id = (select auth.uid()) or public.is_vilora_admin());

drop policy if exists "Provider applies for account" on public.providers;
create policy "Provider applies for account"
on public.providers for insert
to authenticated
with check (
  owner_id = (select auth.uid())
  and status = 'pending'
);

-- ---------------------------------------------------------
-- 17. SERVICE POLICIES
-- ---------------------------------------------------------

drop policy if exists "Published approved services are public"
on public.services;

create policy "Published approved services are public"
on public.services for select
to anon, authenticated
using (
  is_published = true
  and is_demo = false
  and exists (
    select 1 from public.providers p
    where p.id = services.provider_id
      and p.status = 'approved'
  )
);

drop policy if exists "Provider reads own services" on public.services;
create policy "Provider reads own services"
on public.services for select
to authenticated
using (
  exists (
    select 1 from public.providers p
    where p.id = services.provider_id
      and p.owner_id = (select auth.uid())
  )
  or public.is_vilora_admin()
);

drop policy if exists "Provider adds own services" on public.services;
create policy "Provider adds own services"
on public.services for insert
to authenticated
with check (
  exists (
    select 1 from public.providers p
    where p.id = services.provider_id
      and p.owner_id = (select auth.uid())
      and p.status = 'approved'
  )
);

-- ---------------------------------------------------------
-- 18. ORDER POLICIES
-- ---------------------------------------------------------

drop policy if exists "Customers create own requests" on public.orders;
create policy "Customers create own requests"
on public.orders for insert
to authenticated
with check (
  customer_id = (select auth.uid())
  and status = 'pending_review'
);

drop policy if exists "Customers and admins read orders" on public.orders;
create policy "Customers and admins read orders"
on public.orders for select
to authenticated
using (
  customer_id = (select auth.uid())
  or public.is_vilora_admin()
);

drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders"
on public.orders for update
to authenticated
using (public.is_vilora_admin())
with check (public.is_vilora_admin());

-- ---------------------------------------------------------
-- 19. ORDER ITEM POLICIES
-- ---------------------------------------------------------

drop policy if exists "Customers read own order items"
on public.order_items;

create policy "Customers read own order items"
on public.order_items for select
to authenticated
using (
  exists (
    select 1 from public.orders o
    where o.id = order_items.order_id
      and (
        o.customer_id = (select auth.uid())
        or public.is_vilora_admin()
      )
  )
);

drop policy if exists "Customers add items to pending orders"
on public.order_items;

create policy "Customers add items to pending orders"
on public.order_items for insert
to authenticated
with check (
  exists (
    select 1 from public.orders o
    where o.id = order_items.order_id
      and o.customer_id = (select auth.uid())
      and o.status = 'pending_review'
  )
);

-- ---------------------------------------------------------
-- 20. SLOT POLICIES
-- ---------------------------------------------------------

drop policy if exists "Public reads open slots" on public.service_slots;
create policy "Public reads open slots"
on public.service_slots for select
to anon, authenticated
using (
  status = 'open'
  and exists (
    select 1
    from public.services s
    join public.providers p on p.id = s.provider_id
    where s.id = service_slots.service_id
      and s.is_published = true
      and s.is_demo = false
      and p.status = 'approved'
  )
);

drop policy if exists "Providers manage own slots" on public.service_slots;
create policy "Providers manage own slots"
on public.service_slots for all
to authenticated
using (
  exists (
    select 1
    from public.services s
    join public.providers p on p.id = s.provider_id
    where s.id = service_slots.service_id
      and p.owner_id = (select auth.uid())
      and p.status = 'approved'
  )
  or public.is_vilora_admin()
)
with check (
  exists (
    select 1
    from public.services s
    join public.providers p on p.id = s.provider_id
    where s.id = service_slots.service_id
      and p.owner_id = (select auth.uid())
      and p.status = 'approved'
  )
  or public.is_vilora_admin()
);

-- ---------------------------------------------------------
-- 21. PAYMENT, LOYALTY, NOTIFICATION AND AUDIT POLICIES
-- ---------------------------------------------------------

drop policy if exists "Customers read own payments" on public.payments;
create policy "Customers read own payments"
on public.payments for select
to authenticated
using (
  customer_id = (select auth.uid())
  or public.is_vilora_admin()
);

drop policy if exists "Customers read own loyalty" on public.loyalty_ledger;
create policy "Customers read own loyalty"
on public.loyalty_ledger for select
to authenticated
using (
  customer_id = (select auth.uid())
  or public.is_vilora_admin()
);

drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications"
on public.notifications for select
to authenticated
using (
  user_id = (select auth.uid())
  or public.is_vilora_admin()
);

drop policy if exists "Users update own notifications" on public.notifications;
create policy "Users update own notifications"
on public.notifications for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Admins read audit logs" on public.audit_logs;
create policy "Admins read audit logs"
on public.audit_logs for select
to authenticated
using (public.is_vilora_admin());

-- ---------------------------------------------------------
-- 22. ATOMIC BOOKING CONFIRMATION
-- ---------------------------------------------------------

create or replace function public.confirm_vilora_booking(
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_slot public.service_slots%rowtype;
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found or v_order.status <> 'pending_review' then
    raise exception 'Order is not awaiting review';
  end if;

  if not exists (
    select 1 from public.order_items
    where order_id = p_order_id
  ) then
    raise exception 'Order has no services';
  end if;

  -- Check and lock each unique slot before reserving any capacity.
  for v_item in
    select slot_id, sum(quantity)::integer as total_quantity
    from public.order_items
    where order_id = p_order_id
    group by slot_id
    order by slot_id
  loop
    if v_item.slot_id is null then
      raise exception 'Every service requires a time slot';
    end if;

    select * into v_slot
    from public.service_slots
    where id = v_item.slot_id
    for update;

    if not found
       or v_slot.status <> 'open'
       or v_slot.reserved_count + v_item.total_quantity > v_slot.capacity
    then
      raise exception 'Selected time slot is unavailable';
    end if;

    if not exists (
      select 1
      from public.order_items oi
      join public.services s on s.id = oi.service_id
      join public.providers p on p.id = s.provider_id
      where oi.order_id = p_order_id
        and oi.slot_id = v_item.slot_id
        and s.id = v_slot.service_id
        and s.is_published = true
        and s.is_demo = false
        and p.status = 'approved'
    ) then
      raise exception 'Service or provider is not approved';
    end if;
  end loop;

  -- Reserve capacity only after every slot has passed validation.
  for v_item in
    select slot_id, sum(quantity)::integer as total_quantity
    from public.order_items
    where order_id = p_order_id
    group by slot_id
    order by slot_id
  loop
    update public.service_slots
    set reserved_count = reserved_count + v_item.total_quantity
    where id = v_item.slot_id;
  end loop;

  update public.orders
  set status = 'confirmed',
      confirmed_at = now(),
      reviewed_at = now()
  where id = p_order_id;

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'confirmed'
  );
end;
$$;

revoke all on function public.confirm_vilora_booking(uuid)
from public, anon;

grant execute on function public.confirm_vilora_booking(uuid)
to authenticated;

-- ---------------------------------------------------------
-- 23. ATOMIC BOOKING CANCELLATION
-- ---------------------------------------------------------

create or replace function public.cancel_vilora_booking(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status = 'cancelled'
     or v_order.status = 'completed' then
    raise exception 'Order cannot be cancelled';
  end if;

  if v_order.status in ('confirmed', 'in_progress') then
    for v_item in
      select slot_id, sum(quantity)::integer as total_quantity
      from public.order_items
      where order_id = p_order_id
        and slot_id is not null
      group by slot_id
      order by slot_id
    loop
      update public.service_slots
      set reserved_count = greatest(
        0,
        reserved_count - v_item.total_quantity
      )
      where id = v_item.slot_id;
    end loop;
  end if;

  update public.orders
  set status = 'cancelled',
      cancellation_reason = p_reason
  where id = p_order_id;

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'cancelled'
  );
end;
$$;

revoke all on function public.cancel_vilora_booking(uuid, text)
from public, anon;

grant execute on function public.cancel_vilora_booking(uuid, text)
to authenticated;

-- =========================================================
-- END OF VILORA UNIFIED DATABASE FOUNDATION
-- =========================================================
