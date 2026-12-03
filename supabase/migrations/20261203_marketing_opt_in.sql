-- ShowReady: marketing opt-in (news, tips and offers), synced to Resend by edge function resend-sync.
-- Apply this BEFORE the site build goes live: the pages read profiles.marketing_opt_in.
-- Additive only: three new columns (default off), a trigger, an updated sign-up handler and one service-only function.

alter table public.profiles
  add column if not exists marketing_opt_in boolean not null default false,
  add column if not exists marketing_opt_in_at timestamptz,
  add column if not exists marketing_synced boolean;  -- value last pushed to Resend (null = never)

comment on column public.profiles.marketing_opt_in is 'User ticked "ShowReady news, tips and offers". Unticked by default (PECR consent). Synced to Resend by resend-sync.';
comment on column public.profiles.marketing_synced is 'Opt-in value last pushed to Resend. resend-sync runs when this differs from marketing_opt_in.';

grant update (marketing_opt_in) on public.profiles to authenticated;

-- Record when consent was given
create or replace function public.profiles_marketing_stamp()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.marketing_opt_in and (tg_op = 'INSERT' or not old.marketing_opt_in) then
    new.marketing_opt_in_at := now();
  end if;
  return new;
end $$;

drop trigger if exists profiles_marketing_stamp on public.profiles;
create trigger profiles_marketing_stamp before insert or update of marketing_opt_in on public.profiles
  for each row execute function public.profiles_marketing_stamp();

-- Sign-up handler: same as before, plus the opt-in tickbox
create or replace function public.handle_new_user()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  insert into public.profiles (id, role, display_name, founding, student, marketing_opt_in)
  values (
    new.id,
    case when new.raw_user_meta_data ->> 'role' in ('organiser', 'supplier', 'both', 'film') then new.raw_user_meta_data ->> 'role' else 'organiser' end,
    left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120),
    false,
    lower(coalesce(new.email, '')) like '%.ac.uk',
    coalesce(new.raw_user_meta_data ->> 'marketing_opt_in', '') = 'true'
  )
  on conflict (id) do nothing;
  return new;
end $function$;

-- Work list for resend-sync: confirmed, real accounts whose opt-in differs from what Resend has
create or replace function public.marketing_sync_due()
returns table (id uuid, email text, role text, display_name text, opt_in boolean, founding boolean)
language sql security definer set search_path to '' as $$
  select p.id, u.email::text, p.role, p.display_name, p.marketing_opt_in, coalesce(p.founding, false)
  from public.profiles p join auth.users u on u.id = p.id
  where u.email_confirmed_at is not null
    and coalesce(p.is_demo, false) = false
    and coalesce(p.is_admin, false) = false
    and p.marketing_synced is distinct from p.marketing_opt_in
    and not (p.marketing_synced is null and p.marketing_opt_in = false)
  limit 40
$$;
revoke all on function public.marketing_sync_due() from public, anon, authenticated;
grant execute on function public.marketing_sync_due() to service_role;

-- Hourly sync (needs the RESEND_API_KEY secret on the resend-sync function first)
select cron.schedule('showready-resend-sync', '20 * * * *', $$
  select net.http_post(url := 'https://osqlwddeobiklrpdnons.supabase.co/functions/v1/resend-sync', body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 60000)
  where exists (select 1 from public.profiles where marketing_synced is distinct from marketing_opt_in
                and not (marketing_synced is null and marketing_opt_in = false))
$$);
