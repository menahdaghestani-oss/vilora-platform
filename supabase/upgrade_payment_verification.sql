
-- =========================================================
-- VILORA - PAYMENT VERIFICATION HARDENING
-- Migration 003
-- Run only after schema.sql and previous reviewed migrations.
-- =========================================================

begin;

-- ---------------------------------------------------------
-- 1. Prevent direct client writes to payment records.
-- Trusted payment backend/webhooks must manage payment rows.
-- ---------------------------------------------------------

revoke insert, update, delete
on public.payments
from anon, authenticated;

grant select
on public.payments
to authenticated;

-- Prevent duplicate gateway transaction references.
create unique index if not exists
payments_gateway_reference_unique
on public.payments(gateway, gateway_reference)
where gateway is not null
  and gateway_reference is not null
  and trim(gateway_reference) <> '';

-- ---------------------------------------------------------
-- 2. Secure booking confirmation
-- Requires a real recorded gateway payment.
-- Refunds reduce the net amount paid.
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
  v_net_paid numeric(12,2);
begin
  if auth.uid() is null
     or not public.is_vilora_admin() then
    raise exception 'Not authorized';
  end if;

  -- Lock the order to prevent simultaneous confirmation.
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

  if v_order.deposit is null
     or v_order.deposit <= 0
     or v_order.deposit > v_order.subtotal then
    raise exception 'A valid deposit must be set before confirmation';
  end if;

  -- Calculate verified net payments.
  -- Refund transactions are deducted from successful payments.
  select coalesce(
    sum(
      case
        when payment_type in ('deposit', 'full')
             and status = 'paid'
          then amount

        when payment_type = 'refund'
             and status = 'paid'
          then -amount

        else 0
      end
    ),
    0
  )
  into v_net_paid
  from public.payments
  where order_id = p_order_id
    and customer_id = v_order.customer_id
    and currency = 'SAR'
    and gateway is not null
    and trim(gateway) <> ''
    and gateway_reference is not null
    and trim(gateway_reference) <> ''
    and paid_at is not null;

  if v_net_paid < v_order.deposit then
    raise exception 'Verified net deposit payment is required';
  end if;

  if not exists (
    select 1
    from public.order_items
    where order_id = p_order_id
  ) then
    raise exception 'Order has no services';
  end if;

  -- Lock all selected slots in a consistent order.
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

    -- Every item in this slot must still have an approved,
    -- published, non-demo service and approved provider.
    if exists (
      select 1
      from public.order_items oi
      left join public.services s on s.id = oi.service_id
      left join public.providers p on p.id = s.provider_id
      where oi.order_id = p_order_id
        and oi.slot_id = v_slot_id
        and (
          s.id is null
          or s.is_published is not true
          or s.is_demo is not false
          or p.id is null
          or p.status <> 'approved'
          or s.id <> v_slot.service_id
        )
    ) then
      raise exception 'Service or provider is no longer approved';
    end if;
  end loop;

  -- Reserve capacity only after all slots pass validation.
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
    'status', 'confirmed',
    'verified_net_payment', v_net_paid,
    'currency', 'SAR'
  );
end;
$$;

revoke all
on function public.confirm_vilora_booking(uuid)
from public, anon;

grant execute
on function public.confirm_vilora_booking(uuid)
to authenticated;

commit;

-- =========================================================
-- END MIGRATION 003
-- =========================================================
