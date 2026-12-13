
create extension if not exists pgcrypto;

create type public.user_role as enum (
  'customer',
  'provider',
  'admin'
);

create type public.order_status as enum (
  'new',
  'pending_review',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  role public.user_role not null default 'customer',
  created_at timestamptz default now()
);

create table public.providers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id),
  business_name text not null,
  city text not null,
  status text not null default 'pending',
  documents jsonb default '[]',
  created_at timestamptz default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references public.providers(id),
  name text not null,
  category text not null,
  description text,
  base_price numeric(12,2) not null,
  city text not null,
  is_published boolean default false,
  is_demo boolean default true,
  pricing_rules jsonb default '[]',
  created_at timestamptz default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.profiles(id),
  customer_name text not null,
  customer_phone text not null,
  event_type text not null,
  event_date date not null,
  city text not null,
  neighborhood text,
  guest_count integer,
  budget numeric(12,2),
  status public.order_status default 'new',
  subtotal numeric(12,2) default 0,
  deposit numeric(12,2) default 0,
  notes text,
  created_at timestamptz default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  service_id uuid references public.services(id),
  service_name_snapshot text not null,
  quantity integer default 1,
  unit_price numeric(12,2) not null,
  options_snapshot jsonb default '{}'
);

create table public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.profiles(id),
  order_id uuid references public.orders(id),
  points integer not null,
  reason text not null,
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;
alter table public.providers enable row level security;
alter table public.services enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.loyalty_ledger enable row level security;
