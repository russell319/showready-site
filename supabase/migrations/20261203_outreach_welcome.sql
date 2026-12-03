-- ShowReady: outreach links to /welcome/ instead of asking for a reply.
-- 1. outreach_fill gains {welcome_url}: /welcome/?for=<category>&area=<council>&ref=outreach
-- 2. All six outreach templates rewritten: problem first, founder background, founding-supplier invite, one link.
-- Data and function change only. Safe to apply before or after the /welcome/ page goes live,
-- but don't send outreach until the page is live.

create or replace function public.outreach_category(p public.supplier_prospects)
returns text language sql immutable set search_path to 'public' as $$
  select case
    when coalesce(p.business_type,'') ~* 'cater|food|coffee|ice cream|street food|bar' then 'catering'
    when exists (select 1 from unnest(coalesce(p.sic_codes,'{}')) s where s ~ '^(5610|5621|5630)') then 'catering'
    when coalesce(p.business_type,'') ~* 'marquee|tent|hire|furniture|staging' then 'hire'
    when exists (select 1 from unnest(coalesce(p.sic_codes,'{}')) s where s ~ '^(7729|7739)') then 'hire'
    when coalesce(p.business_type,'') ~* 'entertain|music|dj|perform|magician|band' then 'entertainment'
    when exists (select 1 from unnest(coalesce(p.sic_codes,'{}')) s where s ~ '^(9001|9002|9329)') then 'entertainment'
    when coalesce(p.business_type,'') ~* 'security|first aid|medical|ambulance' then 'safety'
    when exists (select 1 from unnest(coalesce(p.sic_codes,'{}')) s where s ~ '^(8010|8690)') then 'safety'
    when coalesce(p.business_type,'') ~* 'toilet|waste|portable' then 'toilets'
    when coalesce(p.business_type,'') ~* 'ride|fair|amusement|inflatable' then 'rides'
    else '' end
$$;

create or replace function public.outreach_fill(p_tpl text, p supplier_prospects)
 returns text language sql stable security definer set search_path to 'public'
as $function$
  select replace(replace(replace(replace(replace(replace(replace(coalesce(p_tpl,''),
    '{welcome_url}', 'https://beshowready.co.uk/welcome/?for=' || public.outreach_category(p)
        || case when coalesce(p.council,'') <> '' then '&area=' || replace(replace(replace(p.council, '%', '%25'), '&', '%26'), ' ', '%20') else '' end
        || '&ref=outreach'),
    '{business_name}', coalesce(p.business_name,'')),
    '{council}', coalesce(nullif(p.council,''), 'your area')),
    '{source_text}', case p.source when 'fsa' then 'the Food Standards Agency''s public food hygiene register'
                                     when 'companies_house' then 'the Companies House public register'
                                     else 'your public business page' end),
    '{privacy_url}', public.outreach_setting('outreach_privacy_url')),
    '{optout_url}', public.outreach_setting('outreach_optout_base') || p.optout_token::text),
    '{sender}', public.outreach_setting('outreach_sender'))
$function$;

update public.outreach_templates set updated_at = now(), subject = 'Founding suppliers for {council}', body =
'Hi,

Event organisers spend weeks working out which licences and council deadlines apply to them, then ring round for suppliers at the last minute. ShowReady sorts the first part by building each organiser a plan for their council, then puts local suppliers in front of them while they''re still planning.

I spent years supplying festivals, motorsport and equestrian events, so it''s built from the supplier side too. We''re inviting a small number of suppliers around {council} to join as founding suppliers, and {business_name} looked a good fit.

Founding suppliers list free until 31 July 2027 if they join by 31 December, and ShowReady never takes commission.

See what it does for you, and claim your listing in about two minutes:
{welcome_url}

Russell Bowers
Founder, ShowReady
beshowready.co.uk

We found {business_name} on {source_text}. How we use business contact details: {privacy_url}
Don''t want emails from us? Opt out here and we''ll never contact you again: {optout_url}'
where key = 'email_company_first';

update public.outreach_templates set updated_at = now(), subject = 'Re: Founding suppliers for {council}', body =
'Hi,

One last note. Founding listings around {council} close on 31 December. After that, listing moves to the standard plan.

If it''s useful, everything''s here and it takes about two minutes:
{welcome_url}

If not, no problem. You won''t hear from me again.

Russell Bowers
Founder, ShowReady
Opt out: {optout_url}'
where key = 'email_company_follow_up';

update public.outreach_templates set updated_at = now(), body =
'Hi {business_name}, congratulations on the new business. I''m Russell, founder of ShowReady, where event organisers plan their licences, council deadlines and suppliers in one place. We''re inviting a few suppliers around {council} to join as founding suppliers: free until July 2027 if you join by 31 December, and no commission, ever. Have a look, it takes two minutes: {welcome_url}

Not for you? Just say and I won''t message again. We found your business on {source_text}. Privacy info: {privacy_url}'
where key = 'dm_first';

update public.outreach_templates set updated_at = now(), body =
'Hi again {business_name}, one last nudge: founding listings around {council} close on 31 December. Everything''s here if it''s useful: {welcome_url}

If not, no worries, I won''t message again.'
where key = 'dm_follow_up';

update public.outreach_templates set updated_at = now(), body =
'Hello {business_name},

Congratulations on starting your business.

Event organisers spend weeks working out which licences and council deadlines apply to them, then ring round for suppliers at the last minute. ShowReady (beshowready.co.uk) gives them one plan for all of it, and puts local suppliers in front of them while they''re still planning.

We''re inviting a small number of suppliers around {council} to join as founding suppliers: free until 31 July 2027 if you join by 31 December 2026, and no commission, ever.

See what it does for you at beshowready.co.uk/welcome

Russell Bowers
Founder, ShowReady

We found your business on {source_text}. Privacy: {privacy_url}. To stop hearing from us, visit {optout_url}'
where key = 'post_first';

update public.outreach_templates set updated_at = now(), body =
'Hi, is that {business_name}? I''m Russell, founder of ShowReady. We help event organisers plan their licences, council deadlines and suppliers in one place, and we''re inviting a few suppliers around {council} to list as founding suppliers: free until July 2027, no commission, ever. Can I email or text you the link? It takes about two minutes. [If no: no problem. Would you like me to make sure we don''t contact you again?] [Always offer: I can make sure we never contact you again.]'
where key = 'phone_script';
