
-- =========================================================
-- VILORA - CUSTOMER CANCELLATION WITHOUT REFUND
-- Migration 005
-- Run AFTER migrations 001, 002, 003 and 004.
-- =========================================================

begin;

create or replace function public.cancel_vilora_booking(
  p_order_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_is_admin boolean;
  v_order public.orders%rowtype;
  v_item record;
  v_slot public.service_slots%rowtype;
  v_paid_amount numeric(12,2) := 0;
  v_reason text;
  v_capacity_released boolean := false;
begin
  v_actor_id := auth.uid();

  if v_actor_id is null then
    raise exception 'Authentication required';
  end if;

  v_is_admin := public.is_vilora_admin();

  -- Lock the order to prevent simultaneous cancellation.
  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  -- Customers may cancel only their own orders.
  -- Administrators retain their cancellation permission.
  if v_order.customer_id is distinct from v_actor_id
     and not v_is_admin then
    raise exception 'Not authorized to cancel this order';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Order is already cancelled';
  end if;

  if v_order.status = 'completed' then
    raise exception 'Completed orders cannot be cancelled';
  end if;

  if v_order.status not in (
    'new',
    'pending_review',
    'confirmed',
    'in_progress'
  ) then
    raise exception 'Order cannot be cancelled in its current status';
  end if;

  v_reason := coalesce(
    nullif(left(trim(coalesce(p_reason, '')), 500), ''),
    case
      when v_is_admin then 'Cancelled by administrator'
      else 'Cancelled by customer'
    end
  );

  -- Calculate verified successful payments for the audit record.
  -- This does NOT create a refund or modify payment records.
  select coalesce(sum(amount), 0)
  into v_paid_amount
  from public.payments
  where order_id = p_order_id
    and customer_id = v_order.customer_id
    and currency = 'SAR'
    and payment_type in ('deposit', 'balance', 'full')
    and status = 'paid'
    and gateway is not null
    and trim(gateway) <> ''
    and gateway_reference is not null
    and trim(gateway_reference) <> ''
    and paid_at is not null;

  -- Release reserved capacity only for bookings
  -- that had already been confirmed or started.
  if v_order.status in ('confirmed', 'in_progress') then

    for v_item in
      select
        slot_id,
        sum(quantity)::integer as total_quantity
      from public.order_items
      where order_id = p_order_id
        and slot_id is not null
      group by slot_id
      order by slot_id
    loop

      -- Lock each slot before changing its capacity.
      select *
      into v_slot
      from public.service_slots
      where id = v_item.slot_id
      for update;

      -- A deleted slot has no remaining capacity to release.
      if not found then
        continue;
      end if;

      -- Never allow reserved_count to become negative.
      if v_slot.reserved_count < v_item.total_quantity then
        raise exception
          'Slot reservation count is inconsistent; cancellation rolled back';
      end if;

      update public.service_slots
      set reserved_count =
        reserved_count - v_item.total_quantity
      where id = v_item.slot_id;

      v_capacity_released := true;
    end loop;
  end if;

  -- Cancel the order. Payment records remain untouched.
  update public.orders
  set status = 'cancelled',
      cancellation_reason = v_reason
  where id = p_order_id;

  -- Keep an audit record of the cancellation and non-refunded amount.
  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    v_actor_id,
    'cancel_booking_no_refund',
    'order',
    p_order_id,
    jsonb_build_object(
      'previous_status', v_order.status,
      'new_status', 'cancelled',
      'cancellation_reason', v_reason,
      'verified_paid_amount_not_refunded', v_paid_amount,
      'currency', 'SAR',
      'refund_issued', false,
      'capacity_released', v_capacity_released
    )
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'cancelled',
    'refund_issued', false,
    'verified_paid_amount_not_refunded', v_paid_amount,
    'currency', 'SAR',
    'capacity_released', v_capacity_released
  );
end;
$$;

-- Restrict execution to authenticated users.
revoke all on function public.cancel_vilora_booking(uuid, text)
from public, anon;

grant execute on function public.cancel_vilora_booking(uuid, text)
to authenticated;

commit;

-- =========================================================
-- END MIGRATION 005
-- =========================================================
