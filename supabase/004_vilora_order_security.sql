
-- =========================================================
-- VILORA - ORDER & SLOT SECURITY HARDENING
-- Migration 004
-- Run AFTER migrations 001, 002 and 003.
-- This migration does not replace the original schema.
-- =========================================================

begin;

-- 1. ORDERS: block direct client-side writes.
drop policy if exists "Admins update orders" on public.orders;
revoke insert, update, delete on table public.orders
from public, anon, authenticated;
grant select on table public.orders to authenticated;

-- 2. ORDER ITEMS: create items only through the secure booking RPC.
drop policy if exists "Customers add items to pending orders" on public.order_items;
drop policy if exists "Customers add own pending order items" on public.order_items;
revoke insert, update, delete on table public.order_items
from public, anon, authenticated;
grant select on table public.order_items to authenticated;

-- 3. SERVICE SLOTS: providers may create slots and edit scheduling
-- fields, but cannot change reserved_count or delete slots directly.
revoke insert, update, delete on table public.service_slots
from public, anon, authenticated;

grant insert (service_id, starts_at, ends_at, capacity, status)
on table public.service_slots to authenticated;

grant update (starts_at, ends_at, capacity, status)
on table public.service_slots to authenticated;

grant select on table public.service_slots to anon, authenticated;

-- Existing row-level policies still restrict each provider to their own slots.
-- The application must omit reserved_count on INSERT so the database default
-- (0) is used; reserved_count is maintained only by trusted booking functions.

-- 4. PAYMENTS: all payment writes remain server-side.
revoke insert, update, delete on table public.payments
from public, anon, authenticated;
grant select on table public.payments to authenticated;

-- 5. LOYALTY: prevent client-side points manipulation.
revoke insert, update, delete on table public.loyalty_ledger
from public, anon, authenticated;
grant select on table public.loyalty_ledger to authenticated;

-- 6. AUDIT LOGS: prevent forged audit records.
revoke insert, update, delete on table public.audit_logs
from public, anon, authenticated;
grant select on table public.audit_logs to authenticated;

-- 7. Explicit booking RPC permissions.
revoke all on function public.create_vilora_order(
  text, date, text, text, integer, numeric, text, jsonb
) from public, anon;
grant execute on function public.create_vilora_order(
  text, date, text, text, integer, numeric, text, jsonb
) to authenticated;

revoke all on function public.set_vilora_order_deposit(uuid, numeric)
from public, anon;
grant execute on function public.set_vilora_order_deposit(uuid, numeric)
to authenticated;

revoke all on function public.confirm_vilora_booking(uuid)
from public, anon;
grant execute on function public.confirm_vilora_booking(uuid)
to authenticated;

revoke all on function public.cancel_vilora_booking(uuid, text)
from public, anon;
grant execute on function public.cancel_vilora_booking(uuid, text)
to authenticated;

commit;

-- =========================================================
-- END MIGRATION 004
-- =========================================================
