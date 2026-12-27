-- VILORA private payment receipt storage
-- Applied to Supabase project mnbdgtkpjtlfuqmjbymx on 2026-12-27.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vilora-payment-receipts',
  'vilora-payment-receipts',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "vilora_receipts_customer_upload"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'vilora-payment-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and storage.filename(name) = 'receipt'
  and exists (
    select 1 from public.orders o
    where o.id::text = (storage.foldername(name))[2]
      and o.customer_id = (select auth.uid())
      and o.hold_status = 'awaiting_deposit'
      and o.capacity_reserved is true
      and o.hold_expires_at > now()
  )
);

create policy "vilora_receipts_customer_or_admin_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'vilora-payment-receipts'
  and (
    public.is_vilora_admin()
    or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and exists (
        select 1 from public.orders o
        where o.id::text = (storage.foldername(name))[2]
          and o.customer_id = (select auth.uid())
      )
    )
  )
);

create policy "vilora_receipts_customer_replace_before_review"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'vilora-payment-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and storage.filename(name) = 'receipt'
  and exists (
    select 1 from public.orders o
    where o.id::text = (storage.foldername(name))[2]
      and o.customer_id = (select auth.uid())
      and o.hold_status = 'awaiting_deposit'
      and o.capacity_reserved is true
      and o.hold_expires_at > now()
  )
);
