
-- VILORA: Customer profiles and initial security policies

-- Create a customer profile automatically after signup.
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

-- Profiles: users can only read their own profile.
drop policy if exists "Users can read own profile"
on public.profiles;

create policy "Users can read own profile"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()));

-- Orders: customers can submit requests only for themselves.
drop policy if exists "Customers can create own orders"
on public.orders;

create policy "Customers can create own orders"
on public.orders
for insert
to authenticated
with check (customer_id = (select auth.uid()));

-- Customers can view only their own orders.
drop policy if exists "Customers can view own orders"
on public.orders;

create policy "Customers can view own orders"
on public.orders
for select
to authenticated
using (customer_id = (select auth.uid()));

-- Public service browsing: only approved providers' published services.
drop policy if exists "Anyone can view approved published services"
on public.services;

create policy "Anyone can view approved published services"
on public.services
for select
to anon, authenticated
using (
  is_published = true
  and is_demo = false
  and exists (
    select 1
    from public.providers
    where providers.id = services.provider_id
      and providers.status = 'approved'
  )
);
