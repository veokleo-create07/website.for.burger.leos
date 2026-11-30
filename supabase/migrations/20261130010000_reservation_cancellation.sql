-- Secure reservation cancellation links
alter table public.reservations
  add column if not exists cancellation_token_hash text;

create unique index if not exists reservations_cancellation_token_hash_idx
  on public.reservations (cancellation_token_hash)
  where cancellation_token_hash is not null;

create or replace function public.set_reservation_cancellation_token(
  p_id uuid,
  p_token_hash text
)
returns void
language plpgsql
security definer
set search_path = public
as $func$
begin
  if p_token_hash is null or char_length(p_token_hash) <> 64 then
    raise exception using errcode = '22023', message = 'invalid_cancellation_token';
  end if;

  update public.reservations
  set cancellation_token_hash = p_token_hash,
      updated_at = now()
  where id = p_id
    and status = 'confirmed';

  if not found then
    raise exception using errcode = 'P0002', message = 'reservation_not_found';
  end if;
end;
$func$;

create or replace function public.cancel_reservation(
  p_id uuid,
  p_token_hash text,
  p_timezone text default 'Europe/Berlin'
)
returns table (
  id uuid,
  reservation_date date,
  start_time time,
  guests integer,
  duration_minutes integer,
  guest_name text,
  guest_email text,
  guest_phone text,
  special_requests jsonb
)
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_reservation public.reservations%rowtype;
  v_start timestamptz;
begin
  select *
  into v_reservation
  from public.reservations
  where reservations.id = p_id
    and reservations.cancellation_token_hash = p_token_hash
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'invalid_cancellation_link';
  end if;

  if v_reservation.status = 'cancelled' then
    raise exception using errcode = 'P0001', message = 'already_cancelled';
  end if;

  v_start := (v_reservation.reservation_date + v_reservation.start_time) at time zone p_timezone;
  if now() >= v_start - interval '1 hour' then
    raise exception using errcode = 'P0001', message = 'cancellation_window_closed';
  end if;

  update public.reservations
  set status = 'cancelled',
      updated_at = now()
  where reservations.id = v_reservation.id;

  return query
  select v_reservation.id,
    v_reservation.reservation_date,
    v_reservation.start_time,
    v_reservation.guests,
    v_reservation.duration_minutes,
    v_reservation.guest_name,
    v_reservation.guest_email,
    v_reservation.guest_phone,
    v_reservation.special_requests;
end;
$func$;

revoke all on function public.set_reservation_cancellation_token(uuid, text) from public, anon, authenticated;
revoke all on function public.cancel_reservation(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_reservation_cancellation_token(uuid, text) to service_role;
grant execute on function public.cancel_reservation(uuid, text, text) to service_role;

notify pgrst, 'reload schema';
