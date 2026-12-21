-- Delivery receipts for the daily Shachris reminder.
--
-- The push service accepting a reminder doesn't mean the phone showed it:
-- Android can hold it back or drop it when it puts Chrome to sleep. So every
-- push now carries a one-time token inside its encrypted payload, and the
-- service worker posts it back the moment the phone shows the notification.
-- That tells us, per device, whether and when each reminder really arrived,
-- lets the sender try again when one goes missing, and lets the app warn the
-- user when their phone is blocking reminders.

create table if not exists public.shkia_push_sends (
    id           bigint generated always as identity primary key,
    endpoint     text not null references public.shkia_push_subscriptions (endpoint) on delete cascade,
    kind         text not null check (kind in ('reminder', 'test')),
    -- The shkia a reminder was for; null for tests.
    shkia        timestamptz,
    -- Random, and only ever sent inside the encrypted push, so a receipt can
    -- only come from the device that got it.
    token        text not null,
    created_at   timestamptz not null default now(),
    sent_at      timestamptz,
    push_status  integer,
    delivered_at timestamptz
);

create index if not exists shkia_push_sends_endpoint_created
    on public.shkia_push_sends (endpoint, created_at desc);

alter table public.shkia_push_sends enable row level security;
revoke all on table public.shkia_push_sends from anon, authenticated;

alter table public.shkia_push_subscriptions
    -- A test reminder the user asked for, to go out at this time.
    add column if not exists test_due_at timestamptz,
    -- Last receipt from this device. Set means its service worker sends
    -- receipts, so a missing one really means the reminder didn't arrive.
    add column if not exists last_delivered_at timestamptz;

-- Called by the service worker (through the app's API) when a push is shown.
create or replace function public.shkia_mark_delivered(p_id bigint, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_endpoint text;
begin
    update public.shkia_push_sends
       set delivered_at = coalesce(delivered_at, now())
     where id = p_id and token = p_token
    returning endpoint into v_endpoint;
    if v_endpoint is not null then
        update public.shkia_push_subscriptions set last_delivered_at = now() where endpoint = v_endpoint;
    end if;
end;
$$;

-- Schedules a test reminder a minute from now, so the user can lock their
-- phone and see whether it gets through. At most one a minute per device.
create or replace function public.shkia_request_test(p_endpoint text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_due timestamptz;
begin
    update public.shkia_push_subscriptions
       set test_due_at = now() + interval '1 minute'
     where endpoint = p_endpoint
       and (test_due_at is null or test_due_at < now() - interval '5 minutes')
       and not exists (
           select 1 from public.shkia_push_sends
            where endpoint = p_endpoint and kind = 'test' and created_at > now() - interval '1 minute')
    returning test_due_at into v_due;
    return v_due;
end;
$$;

-- What the app shows about this device: its latest daily reminder and test.
create or replace function public.shkia_delivery_status(p_endpoint text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object(
        'subscribed', true,
        'receipts', s.last_delivered_at is not null,
        'testDueAt', s.test_due_at,
        'reminder', (
            select jsonb_build_object(
                'shkia', r.shkia,
                'firstSentAt', min(r.sent_at),
                'deliveredAt', min(r.delivered_at),
                'attempts', count(*))
              from public.shkia_push_sends r
             where r.endpoint = s.endpoint and r.kind = 'reminder'
               and r.shkia = (select max(shkia) from public.shkia_push_sends
                               where endpoint = s.endpoint and kind = 'reminder')
             group by r.shkia),
        'test', (
            select jsonb_build_object('sentAt', t.sent_at, 'deliveredAt', t.delivered_at)
              from public.shkia_push_sends t
             where t.endpoint = s.endpoint and t.kind = 'test'
             order by t.created_at desc
             limit 1))
      from public.shkia_push_subscriptions s
     where s.endpoint = p_endpoint;
$$;

revoke all on function public.shkia_mark_delivered(bigint, text) from public, anon, authenticated;
revoke all on function public.shkia_request_test(text) from public, anon, authenticated;
revoke all on function public.shkia_delivery_status(text) from public, anon, authenticated;
grant execute on function public.shkia_mark_delivered(bigint, text) to anon;
grant execute on function public.shkia_request_test(text) to anon;
grant execute on function public.shkia_delivery_status(text) to anon;

-- Run the sender every minute instead of every five, so a reminder goes out
-- within a minute of when it's due and a missing one can be resent in time.
-- The sender takes 3 to 7 seconds; pg_net's default 5 second timeout cut the
-- connection on some runs, so give it 30.
select cron.schedule(
    'shkia-shachris-reminders',
    '* * * * *',
    $cmd$
    select net.http_post(
        url := 'https://slivfpywzoriojdfrcpl.supabase.co/functions/v1/shkia-send-reminders',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-shkia-secret', (select value from public.shkia_settings where key = 'cron_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
    );
    $cmd$
);
