
-- VILORA: Real booking and availability system
-- Requires the base schema.sql to be applied first.

-- 1. Provider approval
alter table public.providers
add column if not exists approved_at timestamptz;

-- 2. Service availability slots
create table if not exists public.service_slots (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null default 1,
  reserved_count integer not null default 0,
  status text not null default 'open'
    check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),

  constraint valid_slot_time check (ends_at > starts_at),
  constraint valid_capacity check (
    capacity > 0
    and reserved_count >= 0
    and reserved_count <= capacity
  ),

  unique (service_id, starts_at, ends_at)
);

-- 3. Connect each requested service to its selected slot
alter table public.order_items
add column if not exists slot_id uuid
references public.service_slots(id);

-- 4. Booking audit timestamps
alter table public.orders
add column if not exists confirmed_at timestamptz;

alter table public.orders
add column if not exists reviewed_at timestamptz;

alter table public.orders
add column if not exists cancellation_reason text;

-- 5. Admin permission helper
create or replace function public.is_vilora_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 6. Enable row-level security
alter table public.service_slots enable row level security;

-- Public can see open slots for published services
drop policy if exists "Public can view available slots"
on public.service_slots;

create policy "Public can view available slots"
on public.service_slots
for select
to anon, authenticated
using (
  status = 'open'
  and exists (
    select 1
    from public.services s
    join public.providers p
      on p.id = s.provider_id
    where s.id = service_slots.service_id
      and s.is_published = true
      and p.status = 'approved'
  )
);

-- Providers can create slots for their own services
drop policy if exists "Providers manage their slots"
on public.service_slots;

create policy "Providers manage their slots"
on public.service_slots
for all
to authenticated
using (
  exists (
    select 1
    from public.services s
    join public.providers p
      on p.id = s.provider_id
    where s.id = service_slots.service_id
      and p.owner_id = auth.uid()
  )
  or public.is_vilora_admin()
)
with check (
  exists (
    select 1
    from public.services s
    join public.providers p
      on p.id = s.provider_id
    where s.id = service_slots.service_id
      and p.owner_id = auth.uid()
  )
  or public.is_vilora_admin()
);

-- 7. Customer can view their own orders
drop policy if exists "Customers view own orders"
on public.orders;

create policy "Customers view own orders"
on public.orders
for select
to authenticated
using (
  customer_id = auth.uid()
  or public.is_vilora_admin()
);

-- 8. Customer can create their own booking request
drop policy if exists "Customers create booking requests"
on public.orders;

create policy "Customers create booking requests"
on public.orders
for insert
to authenticated
with check (
  customer_id = auth.uid()
  and status = 'pending_review'
);

-- 9. Admin can update bookings
drop policy if exists "Admins manage orders"
on public.orders;

create policy "Admins manage orders"
on public.orders
for all
to authenticated
using (public.is_vilora_admin())
with check (public.is_vilora_admin());

-- 10. Customer can view items belonging to their orders
drop policy if exists "Customers view own order items"
on public.order_items;

create policy "Customers view own order items"
on public.order_items
for select
to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_items.order_id
      and (
        o.customer_id = auth.uid()
        or public.is_vilora_admin()
      )
  )
);

-- 11. Customer can add items to their own pending order
drop policy if exists "Customers add own pending order items"
on public.order_items;

create policy "Customers add own pending order items"
on public.order_items
for insert
to authenticated
with check (
  exists (
    select 1
    from public.orders o
    where o.id = order_items.order_id
      and o.customer_id = auth.uid()
      and o.status = 'pending_review'
  )
);

-- 12. Atomic booking confirmation
-- Only an administrator can confirm.
-- Every requested slot is locked and checked before confirmation.
create or replace function public.confirm_vilora_booking(
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_slot public.service_slots%rowtype;
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized to confirm bookings';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_order.status <> 'pending_review' then
    raise exception 'Booking is not awaiting review';
  end if;

  if not exists (
    select 1
    from public.order_items
    where order_id = p_order_id
  ) then
    raise exception 'Booking has no services';
  end if;

  for v_item in
    select *
    from public.order_items
    where order_id = p_order_id
    order by slot_id
  loop

    if v_item.slot_id is null then
      raise exception 'Every service needs an approved time slot';
    end if;

    select *
    into v_slot
    from public.service_slots
    where id = v_item.slot_id
    for update;

    if not found then
      raise exception 'Selected time slot does not exist';
    end if;

    if v_slot.status <> 'open'
       or v_slot.reserved_count + v_item.quantity > v_slot.capacity
    then
      raise exception 'Selected time slot is no longer available';
    end if;

    if not exists (
      select 1
      from public.services s
      join public.providers p
        on p.id = s.provider_id
      where s.id = v_item.service_id
        and s.id = v_slot.service_id
        and s.is_published = true
        and p.status = 'approved'
    ) then
      raise exception 'Service or provider is not approved';
    end if;

    update public.service_slots
    set reserved_count = reserved_count + v_item.quantity
    where id = v_slot.id;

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

-- 13. Release reserved capacity when admin cancels a confirmed order
create or replace function public.cancel_vilora_booking(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized to cancel bookings';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Booking already cancelled';
  end if;

  if v_order.status = 'confirmed'
     or v_order.status = 'in_progress' then

    for v_item in
      select *
      from public.order_items
      where order_id = p_order_id
      order by slot_id
    loop
      if v_item.slot_id is not null then
        update public.service_slots
        set reserved_count = greatest(
          0,
          reserved_count - v_item.quantity
        )
        where id = v_item.slot_id;
      end if;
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
