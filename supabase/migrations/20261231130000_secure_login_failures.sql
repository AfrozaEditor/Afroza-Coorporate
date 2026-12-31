-- Sécurise le rate limiting des connexions.
-- Les fonctions ne sont appelables que par service_role, depuis une Server Action.

alter table public.login_failures
  add column if not exists ip_hash text;

create index if not exists login_failures_ip_idx
  on public.login_failures (ip_hash, failed_at desc);

revoke all on function public.login_lock_seconds(text) from public, anon, authenticated;
revoke all on function public.login_register_failure(text) from public, anon, authenticated;
revoke all on function public.login_clear_failures() from public, anon, authenticated;
drop function if exists public.login_lock_seconds(text);
drop function if exists public.login_register_failure(text);
drop function if exists public.login_clear_failures();

create or replace function public.login_lock_seconds(p_email text, p_ip_hash text)
returns integer
language sql stable security definer set search_path = ''
as $$
  with counts as (
    select
      count(*) filter (where email = lower(trim(p_email))) as email_attempts,
      count(*) filter (where ip_hash = nullif(trim(p_ip_hash), '')) as ip_attempts,
      max(failed_at) filter (where email = lower(trim(p_email))) as email_last,
      max(failed_at) filter (where ip_hash = nullif(trim(p_ip_hash), '')) as ip_last
    from public.login_failures
    where failed_at > now() - interval '15 minutes'
  )
  select greatest(
    case when email_attempts >= 5 then ceil(extract(epoch from (email_last + interval '15 minutes' - now())))::integer else 0 end,
    case when ip_attempts >= 20 then ceil(extract(epoch from (ip_last + interval '15 minutes' - now())))::integer else 0 end
  ) from counts;
$$;

create or replace function public.login_register_failure(p_email text, p_ip_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_ip_hash text := nullif(trim(p_ip_hash), '');
  v_email_attempts integer;
  v_ip_attempts integer;
begin
  if v_email = '' or char_length(v_email) > 320 or v_ip_hash is null then
    return jsonb_build_object('lock_seconds', 0, 'remaining', 5);
  end if;

  delete from public.login_failures where failed_at < now() - interval '1 day';
  insert into public.login_failures (email, ip_hash) values (v_email, v_ip_hash);

  select count(*) into v_email_attempts from public.login_failures
  where email = v_email and failed_at > now() - interval '15 minutes';
  select count(*) into v_ip_attempts from public.login_failures
  where ip_hash = v_ip_hash and failed_at > now() - interval '15 minutes';

  return jsonb_build_object(
    'lock_seconds', public.login_lock_seconds(v_email, v_ip_hash),
    'remaining', greatest(0, 5 - v_email_attempts),
    'ip_remaining', greatest(0, 20 - v_ip_attempts)
  );
end;
$$;

create or replace function public.login_clear_failures(p_email text)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.login_failures where email = lower(trim(p_email));
$$;

revoke all on function public.login_lock_seconds(text, text) from public, anon, authenticated;
revoke all on function public.login_register_failure(text, text) from public, anon, authenticated;
revoke all on function public.login_clear_failures(text) from public, anon, authenticated;
grant execute on function public.login_lock_seconds(text, text) to service_role;
grant execute on function public.login_register_failure(text, text) to service_role;
grant execute on function public.login_clear_failures(text) to service_role;
