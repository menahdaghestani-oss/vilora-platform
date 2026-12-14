
-- =========================================================
-- VILORA - OCCASIONS & COMMUNICATION SYSTEM
-- Secure migration 001 - Revised
-- =========================================================

begin;

-- ---------------------------------------------------------
-- 1. CUSTOMER BIRTHDAY
-- ---------------------------------------------------------

alter table public.profiles
add column if not exists date_of_birth date;

-- ---------------------------------------------------------
-- 2. NOTIFICATION PREFERENCES
-- ---------------------------------------------------------

create table if not exists public.notification_preferences (
  user_id uuid primary key
    references public.profiles(id) on delete cascade,

  in_app_enabled boolean not null default true,
  push_enabled boolean not null default false,
  whatsapp_enabled boolean not null default false,

  birthday_greetings_enabled boolean not null default true,
  occasion_reminders_enabled boolean not null default true,

  in_app_marketing_consent boolean not null default false,
  push_marketing_consent boolean not null default false,
  whatsapp_marketing_consent boolean not null default false,

  whatsapp_consent_at timestamptz,
  whatsapp_consent_source text,
  whatsapp_consent_withdrawn_at timestamptz,

  updated_at timestamptz not null default now()
);

alter table public.notification_preferences
add column if not exists whatsapp_consent_withdrawn_at timestamptz;

insert into public.notification_preferences (user_id)
select id
from public.profiles
on conflict (user_id) do nothing;

-- Automatically create preferences for new profiles.

create or replace function public.create_vilora_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists create_vilora_notification_preferences_trigger
on public.profiles;

create trigger create_vilora_notification_preferences_trigger
after insert on public.profiles
for each row
execute procedure public.create_vilora_notification_preferences();

-- Protect WhatsApp marketing consent records.

create or replace function public.guard_vilora_whatsapp_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' then

    if new.whatsapp_marketing_consent = true
       and old.whatsapp_marketing_consent = false then
      raise exception 'WhatsApp marketing consent must be recorded through a trusted consent flow.';
    end if;

    if new.whatsapp_consent_at is distinct from old.whatsapp_consent_at
       or new.whatsapp_consent_source is distinct from old.whatsapp_consent_source
       or new.whatsapp_consent_withdrawn_at is distinct from old.whatsapp_consent_withdrawn_at then
      raise exception 'WhatsApp consent audit fields cannot be edited directly.';
    end if;

    if old.whatsapp_marketing_consent = true
       and new.whatsapp_marketing_consent = false then
      new.whatsapp_consent_withdrawn_at = now();
    end if;

  end if;

  return new;
end;
$$;

drop trigger if exists guard_vilora_whatsapp_consent_trigger
on public.notification_preferences;

create trigger guard_vilora_whatsapp_consent_trigger
before update on public.notification_preferences
for each row
execute procedure public.guard_vilora_whatsapp_consent();

-- ---------------------------------------------------------
-- 3. SAVED PERSONAL OCCASIONS
-- ---------------------------------------------------------

create table if not exists public.saved_occasions (
  id uuid primary key default gen_random_uuid(),

  owner_id uuid not null
    references public.profiles(id) on delete cascade,

  person_name text not null
    check (length(trim(person_name)) between 1 and 100),

  occasion_type text not null
    check (occasion_type in (
      'birthday',
      'anniversary',
      'graduation',
      'other'
    )),

  occasion_date date not null,

  relationship text
    check (relationship is null or length(relationship) <= 60),

  repeats_annually boolean not null default true,

  remind_in_app boolean not null default true,
  remind_push boolean not null default false,
  remind_whatsapp boolean not null default false,

  reminder_days_before integer not null default 1
    check (reminder_days_before between 0 and 30),

  is_active boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 4. OFFICIAL OCCASION CALENDAR
-- ---------------------------------------------------------

create table if not exists public.occasion_calendar (
  id uuid primary key default gen_random_uuid(),

  name_ar text not null,
  name_en text,

  occasion_type text not null
    check (occasion_type in (
      'national',
      'international',
      'religious',
      'seasonal',
      'other'
    )),

  occasion_date date not null,
  repeats_annually boolean not null default false,

  is_active boolean not null default true,
  description text,

  created_by uuid references public.profiles(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Hijri-based dates must use the confirmed Saudi calendar.

-- ---------------------------------------------------------
-- 5. NOTIFICATION CAMPAIGNS
-- ---------------------------------------------------------

create table if not exists public.notification_campaigns (
  id uuid primary key default gen_random_uuid(),

  title text not null,
  message text not null,

  occasion_id uuid
    references public.occasion_calendar(id) on delete set null,

  channel text not null
    check (channel in ('in_app', 'push', 'whatsapp')),

  audience text not null default 'all_customers'
    check (audience in (
      'all_customers',
      'birthday_customers',
      'occasion_customers'
    )),

  scheduled_at timestamptz,

  status text not null default 'draft'
    check (status in (
      'draft',
      'scheduled',
      'processing',
      'completed',
      'cancelled',
      'failed'
    )),

  created_by uuid references public.profiles(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 6. MESSAGE DELIVERY LOG
-- ---------------------------------------------------------

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),

  campaign_id uuid
    references public.notification_campaigns(id) on delete set null,

  recipient_user_id uuid not null
    references public.profiles(id) on delete cascade,

  channel text not null
    check (channel in ('in_app', 'push', 'whatsapp')),

  message_type text not null default 'marketing'
    check (message_type in (
      'transactional',
      'birthday',
      'occasion_reminder',
      'marketing'
    )),

  source_key text not null,

  status text not null default 'pending'
    check (status in (
      'pending',
      'sent',
      'delivered',
      'failed',
      'skipped'
    )),

  provider_reference text,
  error_message text,

  scheduled_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,

  created_at timestamptz not null default now(),

  constraint notification_delivery_once
    unique (recipient_user_id, channel, source_key)
);

-- ---------------------------------------------------------
-- 7. REGISTERED CUSTOMER DEVICES
-- ---------------------------------------------------------

create table if not exists public.customer_devices (
  id uuid primary key default gen_random_uuid(),

  user_id uuid not null
    references public.profiles(id) on delete cascade,

  push_token text not null unique,

  platform text not null
    check (platform in ('ios', 'android', 'web')),

  is_active boolean not null default true,

  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 8. INDEXES
-- ---------------------------------------------------------

create index if not exists saved_occasions_owner_date_idx
on public.saved_occasions(owner_id, occasion_date);

create index if not exists occasion_calendar_date_idx
on public.occasion_calendar(occasion_date);

create index if not exists campaigns_schedule_idx
on public.notification_campaigns(status, scheduled_at);

create index if not exists deliveries_recipient_idx
on public.notification_deliveries(recipient_user_id, created_at desc);

create index if not exists deliveries_schedule_idx
on public.notification_deliveries(status, scheduled_at);

create index if not exists customer_devices_user_idx
on public.customer_devices(user_id);

-- ---------------------------------------------------------
-- 9. ROW LEVEL SECURITY
-- ---------------------------------------------------------

alter table public.notification_preferences enable row level security;
alter table public.saved_occasions enable row level security;
alter table public.occasion_calendar enable row level security;
alter table public.notification_campaigns enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.customer_devices enable row level security;

-- ---------------------------------------------------------
-- 10. NOTIFICATION PREFERENCE POLICIES
-- ---------------------------------------------------------

drop policy if exists "Users read own notification preferences"
on public.notification_preferences;

create policy "Users read own notification preferences"
on public.notification_preferences
for select to authenticated
using (
  user_id = (select auth.uid())
  or public.is_vilora_admin()
);

drop policy if exists "Users update own notification preferences"
on public.notification_preferences;

create policy "Users update own notification preferences"
on public.notification_preferences
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------
-- 11. SAVED OCCASION POLICIES
-- ---------------------------------------------------------

drop policy if exists "Users manage own saved occasions"
on public.saved_occasions;

create policy "Users manage own saved occasions"
on public.saved_occasions
for all to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------
-- 12. OCCASION CALENDAR POLICIES
-- ---------------------------------------------------------

drop policy if exists "Customers read active occasions"
on public.occasion_calendar;

create policy "Customers read active occasions"
on public.occasion_calendar
for select to authenticated
using (
  is_active = true
  or public.is_vilora_admin()
);

drop policy if exists "Admins manage occasion calendar"
on public.occasion_calendar;

create policy "Admins manage occasion calendar"
on public.occasion_calendar
for all to authenticated
using (public.is_vilora_admin())
with check (public.is_vilora_admin());

-- ---------------------------------------------------------
-- 13. CAMPAIGN POLICIES
-- ---------------------------------------------------------

drop policy if exists "Admins manage notification campaigns"
on public.notification_campaigns;

create policy "Admins manage notification campaigns"
on public.notification_campaigns
for all to authenticated
using (public.is_vilora_admin())
with check (public.is_vilora_admin());

-- ---------------------------------------------------------
-- 14. DELIVERY POLICIES
-- ---------------------------------------------------------

drop policy if exists "Users read own notification deliveries"
on public.notification_deliveries;

create policy "Users read own notification deliveries"
on public.notification_deliveries
for select to authenticated
using (
  recipient_user_id = (select auth.uid())
  or public.is_vilora_admin()
);

-- Trusted server processes manage delivery records.

-- ---------------------------------------------------------
-- 15. DEVICE POLICIES
-- ---------------------------------------------------------

drop policy if exists "Users manage own devices"
on public.customer_devices;

create policy "Users manage own devices"
on public.customer_devices
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------
-- 16. UPDATED_AT FUNCTION AND TRIGGERS
-- ---------------------------------------------------------

create or replace function public.set_vilora_occasions_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists saved_occasions_updated_at
on public.saved_occasions;

create trigger saved_occasions_updated_at
before update on public.saved_occasions
for each row
execute procedure public.set_vilora_occasions_updated_at();

drop trigger if exists notification_preferences_updated_at
on public.notification_preferences;

create trigger notification_preferences_updated_at
before update on public.notification_preferences
for each row
execute procedure public.set_vilora_occasions_updated_at();

drop trigger if exists occasion_calendar_updated_at
on public.occasion_calendar;

create trigger occasion_calendar_updated_at
before update on public.occasion_calendar
for each row
execute procedure public.set_vilora_occasions_updated_at();

drop trigger if exists notification_campaigns_updated_at
on public.notification_campaigns;

create trigger notification_campaigns_updated_at
before update on public.notification_campaigns
for each row
execute procedure public.set_vilora_occasions_updated_at();

-- ---------------------------------------------------------
-- 17. TABLE ACCESS
-- ---------------------------------------------------------

grant select, insert, update, delete
on public.notification_preferences,
   public.saved_occasions,
   public.occasion_calendar,
   public.notification_campaigns,
   public.notification_deliveries,
   public.customer_devices
to authenticated;

-- ---------------------------------------------------------
-- 18. NOTIFICATION UPDATE SECURITY
-- Customers may only change is_read on their own notifications.
-- ---------------------------------------------------------

drop policy if exists
  "Users update own notifications"
on public.notifications;

drop policy if exists
  "Users update notification read status only"
on public.notifications;

create policy "Users update notification read status only"
on public.notifications
for update
to authenticated
using (
  user_id = (select auth.uid())
)
with check (
  user_id = (select auth.uid())
);

-- Remove broad table-level update permission.
revoke update
on public.notifications
from public, anon, authenticated;

-- Permit updates to the read-status column only.
grant update (is_read)
on public.notifications
to authenticated;

-- Clients cannot create or delete notification records.
revoke insert, delete
on public.notifications
from public, anon, authenticated;

commit;

-- =========================================================
-- END OF VILORA OCCASIONS & COMMUNICATION SYSTEM
-- =========================================================
