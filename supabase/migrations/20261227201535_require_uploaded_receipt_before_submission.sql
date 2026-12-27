-- Require a stored private receipt object before the customer can start review.
create or replace function public.submit_vilora_receipt(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_received_at timestamptz := now();
  v_deadline timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and customer_id = auth.uid()
  for update;

  if not found then
    raise exception 'Order not found or not owned by current user';
  end if;

  if v_order.hold_status <> 'awaiting_deposit'
     or v_order.capacity_reserved is not true
     or v_order.hold_expires_at is null
     or v_order.hold_expires_at <= v_received_at then
    raise exception 'Booking is not eligible for receipt submission';
  end if;

  if not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'vilora-payment-receipts'
      and so.name = auth.uid()::text || '/' || p_order_id::text || '/receipt'
  ) then
    raise exception 'Upload the receipt image before submitting it';
  end if;

  v_deadline := v_received_at + interval '24 hours';

  update public.orders
  set receipt_received_at = v_received_at,
      review_deadline_at = v_deadline,
      hold_status = 'receipt_submitted'
  where id = p_order_id;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(), 'customer_submitted_deposit_receipt_in_app', 'order', p_order_id,
    jsonb_build_object(
      'receipt_received_at', v_received_at,
      'review_deadline_at', v_deadline,
      'receipt_channel', 'in_app_storage'
    )
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'hold_status', 'receipt_submitted',
    'receipt_received_at', v_received_at,
    'review_deadline_at', v_deadline
  );
end;
$function$;

revoke all on function public.submit_vilora_receipt(uuid) from public, anon;
grant execute on function public.submit_vilora_receipt(uuid) to authenticated;
