create table if not exists public.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    endpoint text not null unique,
    subscription jsonb not null,
    time_zone text not null default 'UTC',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint push_subscription_endpoint_matches
        check (subscription ->> 'endpoint' = endpoint)
);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
create index if not exists push_subscriptions_user_id_idx
    on public.push_subscriptions (user_id);

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
    on public.push_subscriptions
    for all
    to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create table if not exists public.push_reminder_deliveries (
    subscription_id uuid not null references public.push_subscriptions (id) on delete cascade,
    document_id uuid not null references public.documents (id) on delete cascade,
    due_date date not null,
    status text not null default 'pending' check (status in ('pending', 'sent')),
    claimed_at timestamptz not null default now(),
    sent_at timestamptz,
    primary key (subscription_id, document_id, due_date)
);

alter table public.push_reminder_deliveries enable row level security;
revoke all on public.push_reminder_deliveries from anon, authenticated;

create or replace function public.claim_push_reminder_delivery(
    p_subscription_id uuid,
    p_document_id uuid,
    p_due_date date
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.push_reminder_deliveries (
        subscription_id, document_id, due_date, status, claimed_at
    )
    values (p_subscription_id, p_document_id, p_due_date, 'pending', now())
    on conflict (subscription_id, document_id, due_date) do update
        set claimed_at = now()
        where public.push_reminder_deliveries.status = 'pending'
          and public.push_reminder_deliveries.claimed_at < now() - interval '5 minutes';

    return found;
end;
$$;

create or replace function public.complete_push_reminder_delivery(
    p_subscription_id uuid,
    p_document_id uuid,
    p_due_date date
)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.push_reminder_deliveries
    set status = 'sent', sent_at = now()
    where subscription_id = p_subscription_id
      and document_id = p_document_id
      and due_date = p_due_date;
$$;

create or replace function public.retry_push_reminder_delivery(
    p_subscription_id uuid,
    p_document_id uuid,
    p_due_date date
)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.push_reminder_deliveries
    set claimed_at = now() - interval '5 minutes'
    where subscription_id = p_subscription_id
      and document_id = p_document_id
      and due_date = p_due_date
      and status = 'pending';
$$;

revoke all on function public.claim_push_reminder_delivery(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.complete_push_reminder_delivery(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.retry_push_reminder_delivery(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.claim_push_reminder_delivery(uuid, uuid, date) to service_role;
grant execute on function public.complete_push_reminder_delivery(uuid, uuid, date) to service_role;
grant execute on function public.retry_push_reminder_delivery(uuid, uuid, date) to service_role;
