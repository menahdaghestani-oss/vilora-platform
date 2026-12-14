
-- =========================================================
-- VILORA - SECURE BOOKING UPGRADE
-- Migration 002 - Revised
-- Dependency: supabase/schema.sql
-- Do not execute until all database migrations are reviewed.
-- =========================================================

begin;

-- ---------------------------------------------------------
-- 1. Remove direct customer writes to orders and order_items
-- ---------------------------------------------------------

drop policy if exists "Customers create own requests" on public.orders;
drop policy if exists "Customers create own orders" on public.orders;
drop policy if exists "Customers create booking requests" on public.orders;
drop policy if exists "Customers can create own orders" on public.orders;

drop policy if exists "Customers add items to pending orders" on public.order_items;
drop policy if exists "Customers add own pending order items" on public.order_items;

-- ---------------------------------------------------------
-- 2. Secure order creation
--    Locks selected slots and services before reading prices.
-- ---------------------------------------------------------

create or replace function public.create_vilora_order(
  p_event_type text,
  p_event_date date,
  p_city text,
  p_neighborhood text,
  p_guest_count integer,
  p_budget numeric,
  p_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_profile public.profiles%rowtype;
  v_order_id uuid;
  v_item jsonb;
  v_service_id uuid;
  v_slot_id uuid;
  v_quantity integer;
  v_service_name text;
  v_unit_price numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_item_count integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select *
  into v_profile
  from public.profiles
  where id = v_user_id;

  if not found then
    raise exception 'Customer profile not found';
  end if;

  if length(trim(coalesce(v_profile.full_name, ''))) < 2
     or length(trim(coalesce(v_profile.phone, ''))) < 8 then
    raise exception 'Complete your profile before booking';
  end if;

  if p_event_type is null
     or length(trim(p_event_type)) < 2
     or length(trim(p_event_type)) > 100 then
    raise exception 'Invalid event type';
  end if;

  if p_event_date is null
     or p_event_date < (now() at time zone 'Asia/Riyadh')::date then
    raise exception 'Invalid event date';
  end if;

  if p_city is null
     or length(trim(p_city)) < 2
     or length(trim(p_city)) > 100 then
    raise exception 'Invalid city';
  end if;

  if p_neighborhood is not null
     and length(trim(p_neighborhood)) > 150 then
    raise exception 'Invalid neighborhood';
  end if;

  if p_notes is not null and length(p_notes) > 2000 then
    raise exception 'Notes are too long';
  end if;

  if p_guest_count is null
     or p_guest_count < 1
     or p_guest_count > 100000 then
    raise exception 'Invalid guest count';
  end if;

  if p_budget is not null
     and (p_budget < 0 or p_budget > 999999999) then
    raise exception 'Invalid budget';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid service selection';
  end if;

  v_item_count := jsonb_array_length(p_items);

  if v_item_count < 1 or v_item_count > 20 then
    raise exception 'Select between 1 and 20 services';
  end if;

  -- Validate item structure and quantities before locking records.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'service_id', '') = ''
       or coalesce(v_item ->> 'slot_id', '') = ''
       or coalesce(v_item ->> 'quantity', '') = '' then
      raise exception 'Invalid service item';
    end if;

    v_service_id := (v_item ->> 'service_id')::uuid;
    v_slot_id := (v_item ->> 'slot_id')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    if v_quantity < 1 or v_quantity > 50 then
      raise exception 'Invalid service quantity';
    end if;
  end loop;

  -- Lock all selected slots in a consistent order.
  perform sl.id
  from public.service_slots sl
  where sl.id in (
    select distinct (value ->> 'slot_id')::uuid
    from jsonb_array_elements(p_items)
  )
  order by sl.id
  for update of sl;

  -- Lock all selected services in a consistent order.
  perform s.id
  from public.services s
  where s.id in (
    select distinct (value ->> 'service_id')::uuid
    from jsonb_array_elements(p_items)
  )
  order by s.id
  for share of s;

  -- Validate every selection and calculate trusted prices.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_service_id := (v_item ->> 'service_id')::uuid;
    v_slot_id := (v_item ->> 'slot_id')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    select s.name, s.base_price
    into v_service_name, v_unit_price
    from public.services s
    join public.providers p on p.id = s.provider_id
    join public.service_slots sl on sl.service_id = s.id
    where s.id = v_service_id
      and sl.id = v_slot_id
      and s.is_published = true
      and s.is_demo = false
      and p.status = 'approved'
      and lower(trim(s.city)) = lower(trim(p_city))
      and sl.status = 'open'
      and sl.starts_at > now()
      and (sl.starts_at at time zone 'Asia/Riyadh')::date = p_event_date
      and sl.reserved_count < sl.capacity;

    if not found then
      raise exception 'A selected service or time slot is unavailable';
    end if;

    if v_unit_price is null or v_unit_price < 0 then
      raise exception 'Invalid service price';
    end if;

    v_subtotal := v_subtotal + (v_unit_price * v_quantity);
  end loop;

  if v_subtotal < 0 or v_subtotal > 999999999 then
    raise exception 'Invalid order total';
  end if;

  insert into public.orders (
    customer_id,
    customer_name,
    customer_phone,
    event_type,
    event_date,
    city,
    neighborhood,
    guest_count,
    budget,
    status,
    subtotal,
    deposit,
    notes
  )
  values (
    v_user_id,
    trim(v_profile.full_name),
    trim(v_profile.phone),
    trim(p_event_type),
    p_event_date,
    trim(p_city),
    nullif(trim(coalesce(p_neighborhood, '')), ''),
    p_guest_count,
    p_budget,
    'pending_review',
    v_subtotal,
    0,
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning id into v_order_id;

  -- Store trusted service names and price snapshots.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_service_id := (v_item ->> 'service_id')::uuid;
    v_slot_id := (v_item ->> 'slot_id')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    select s.name, s.base_price
    into v_service_name, v_unit_price
    from public.services s
    join public.providers p on p.id = s.provider_id
    join public.service_slots sl on sl.service_id = s.id
    where s.id = v_service_id
      and sl.id = v_slot_id
      and s.is_published = true
      and s.is_demo = false
      and p.status = 'approved'
      and lower(trim(s.city)) = lower(trim(p_city))
      and sl.status = 'open'
      and sl.starts_at > now()
      and (sl.starts_at at time zone 'Asia/Riyadh')::date = p_event_date;

    if not found then
      raise exception 'A selected service changed during order creation';
    end if;

    insert into public.order_items (
      order_id,
      service_id,
      service_name_snapshot,
      quantity,
      unit_price,
      options_snapshot,
      slot_id
    )
    values (
      v_order_id,
      v_service_id,
      v_service_name,
      v_quantity,
      v_unit_price,
      '{}'::jsonb,
      v_slot_id
    );
  end loop;

  return jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'status', 'pending_review',
    'subtotal', v_subtotal,
    'currency', 'SAR'
  );
end;
$$;

revoke all on function public.create_vilora_order(
  text, date, text, text, integer, numeric, text, jsonb
) from public, anon;

grant execute on function public.create_vilora_order(
  text, date, text, text, integer, numeric, text, jsonb
) to authenticated;

-- ---------------------------------------------------------
-- 3. Admin-only deposit setting
--    This sets the required deposit; it does not collect money.
-- ---------------------------------------------------------

create or replace function public.set_vilora_order_deposit(
  p_order_id uuid,
  p_deposit numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized';
  end if;

  if p_deposit is null or p_deposit <= 0 then
    raise exception 'Deposit must be greater than zero';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status <> 'pending_review' then
    raise exception 'Only requests awaiting review can be quoted';
  end if;

  if p_deposit > v_order.subtotal then
    raise exception 'Deposit cannot exceed the order subtotal';
  end if;

  update public.orders
  set deposit = round(p_deposit, 2),
      reviewed_at = now()
  where id = p_order_id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    auth.uid(),
    'set_order_deposit',
    'order',
    p_order_id,
    jsonb_build_object(
      'deposit', round(p_deposit, 2),
      'currency', 'SAR'
    )
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'deposit', round(p_deposit, 2),
    'currency', 'SAR',
    'status', 'pending_review'
  );
end;
$$;

revoke all on function public.set_vilora_order_deposit(uuid, numeric)
from public, anon;

grant execute on function public.set_vilora_order_deposit(uuid, numeric)
to authenticated;

-- ---------------------------------------------------------
-- 4. Secure booking confirmation
--    Requires a verified payment recorded by trusted backend.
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
  v_slot_id uuid;
  v_slot public.service_slots%rowtype;
  v_required_quantity integer;
  v_paid_amount numeric(12,2);
begin
  if auth.uid() is null or not public.is_vilora_admin() then
    raise exception 'Not authorized';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status <> 'pending_review' then
    raise exception 'Order is not awaiting review';
  end if;

  if v_order.deposit <= 0 then
    raise exception 'A deposit must be set before confirmation';
  end if;

  select coalesce(sum(amount), 0)
  into v_paid_amount
  from public.payments
  where order_id = p_order_id
    and customer_id = v_order.customer_id
    and currency = 'SAR'
    and status = 'paid'
    and payment_type in ('deposit', 'full');

  if v_paid_amount < v_order.deposit then
    raise exception 'Verified deposit payment is required';
  end if;

  if not exists (
    select 1
    from public.order_items
    where order_id = p_order_id
  ) then
    raise exception 'Order has no services';
  end if;

  -- Lock every distinct slot in a consistent order.
  for v_slot_id in
    select distinct slot_id
    from public.order_items
    where order_id = p_order_id
    order by slot_id
  loop
    if v_slot_id is null then
      raise exception 'Every service requires a time slot';
    end if;

    select *
    into v_slot
    from public.service_slots
    where id = v_slot_id
    for update;

    if not found then
      raise exception 'Selected time slot not found';
    end if;

    select coalesce(sum(quantity), 0)::integer
    into v_required_quantity
    from public.order_items
    where order_id = p_order_id
      and slot_id = v_slot_id;

    if v_slot.status <> 'open'
       or v_slot.starts_at <= now()
       or v_slot.reserved_count + v_required_quantity > v_slot.capacity then
      raise exception 'Selected time slot is no longer available';
    end if;

    if not exists (
      select 1
      from public.order_items oi
      join public.services s on s.id = oi.service_id
      join public.providers p on p.id = s.provider_id
      where oi.order_id = p_order_id
        and oi.slot_id = v_slot_id
        and s.id = v_slot.service_id
        and s.is_published = true
        and s.is_demo = false
        and p.status = 'approved'
    ) then
      raise exception 'Service or provider is no longer approved';
    end if;
  end loop;

  -- Reserve capacity after every slot has passed validation.
  for v_slot_id in
    select distinct slot_id
    from public.order_items
    where order_id = p_order_id
    order by slot_id
  loop
    select coalesce(sum(quantity), 0)::integer
    into v_required_quantity
    from public.order_items
    where order_id = p_order_id
      and slot_id = v_slot_id;

    update public.service_slots
    set reserved_count = reserved_count + v_required_quantity
    where id = v_slot_id;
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

commit;

-- =========================================================
-- END MIGRATION 002
-- =========================================================
