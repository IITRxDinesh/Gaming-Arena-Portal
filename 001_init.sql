-- =====================================================================
-- Game Arena Booking Portal — Supabase migration 001_init
-- Paste this whole file into the Supabase SQL editor and Run once.
-- Order matters: extensions → tables → indexes → seed → functions → RLS.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Extensions
--    btree_gist lets the exclusion constraint mix uuid equality (=)
--    with a range-overlap (&&) test in a single GiST index.
-- ---------------------------------------------------------------------
create extension if not exists btree_gist;
create extension if not exists pgcrypto;   -- for gen_random_uuid()


-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------

-- Employees, provisioned via company SSO on first login.
create table users (
  id           uuid primary key default gen_random_uuid(),
  sso_subject  text unique not null,          -- stable ID from the IdP
  email        text unique not null,
  name         text not null,
  home_floor   int,
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

-- Lookup for the games, carrying the per-game slot length.
create table game_types (
  code          text primary key,             -- 'PS' | 'TT' | 'POOL' | 'FOOSBALL' | 'CARROM' | 'CHESS'
  display_name  text not null,
  slot_minutes  int  not null
);

-- A specific bookable unit. 16 rows total (see seed). Multiple units of
-- a game (2 chess on floor 3, 2 carrom on floor 5) are separate rows.
create table resources (
  id           uuid primary key default gen_random_uuid(),
  floor        int  not null,
  game_code    text not null references game_types(code),
  unit_label   text not null default 'Table 1',
  status       text not null default 'active'
               check (status in ('active','out_of_service')),
  unique (floor, game_code, unit_label)
);

-- Bookings. slot_end is stored so the "one live booking" check is a
-- single indexed query and waitlist promotion knows the window.
create table bookings (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id),
  resource_id  uuid not null references resources(id),
  slot_start   timestamptz not null,           -- always UTC; render local
  slot_end     timestamptz not null,
  status       text not null default 'confirmed'
               check (status in ('confirmed','cancelled','completed','no_show')),
  checked_in   boolean not null default false,
  created_at   timestamptz not null default now(),

  -- Blocks two DIFFERENT people overlapping on the same resource
  -- (cross-user race). Overlap-based, not equal-start, because slot
  -- lengths differ per game. Partial: cancelled/no_show slots free up.
  constraint one_booking_per_slot
    exclude using gist (
      resource_id with =,
      tstzrange(slot_start, slot_end) with &&
    ) where (status = 'confirmed')
);

-- People queued for a full slot; promoted on cancel.
create table waitlist (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id),
  resource_id  uuid not null references resources(id),
  slot_start   timestamptz not null,
  created_at   timestamptz not null default now(),   -- FIFO ordering
  unique (user_id, resource_id, slot_start)
);


-- ---------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------
create index bookings_live_idx on bookings (user_id, status, slot_end);
create index bookings_grid_idx on bookings (resource_id, slot_start);
create index waitlist_slot_idx on waitlist (resource_id, slot_start, created_at);


-- ---------------------------------------------------------------------
-- 3. Seed data (the heterogeneous floors live entirely here)
-- ---------------------------------------------------------------------

insert into game_types (code, display_name, slot_minutes) values
  ('PS',       'PlayStation',  40),
  ('TT',       'Table Tennis', 30),
  ('CHESS',    'Chess',        30),
  ('POOL',     'Pool',         20),
  ('FOOSBALL', 'Foosball',     20),
  ('CARROM',   'Carrom',       20);

insert into resources (floor, game_code, unit_label) values
  -- Floor 3: TT, Foosball, PS, Chess x2  (no Pool)
  (3,  'TT',       'Table 1'),
  (3,  'FOOSBALL', 'Table 1'),
  (3,  'PS',       'Console 1'),
  (3,  'CHESS',    'Board 1'),
  (3,  'CHESS',    'Board 2'),
  -- Floor 4: TT, Pool, Foosball, PS
  (4,  'TT',       'Table 1'),
  (4,  'POOL',     'Table 1'),
  (4,  'FOOSBALL', 'Table 1'),
  (4,  'PS',       'Console 1'),
  -- Floor 5: TT, Pool, Foosball, Carrom x2  (no PS)
  (5,  'TT',       'Table 1'),
  (5,  'POOL',     'Table 1'),
  (5,  'FOOSBALL', 'Table 1'),
  (5,  'CARROM',   'Board 1'),
  (5,  'CARROM',   'Board 2'),
  -- Floor 11: Foosball, PS  (no Pool, no TT)
  (11, 'FOOSBALL', 'Table 1'),
  (11, 'PS',       'Console 1');


-- ---------------------------------------------------------------------
-- 4. Functions
--    security definer so controlled writes run with owner privileges
--    and bypass RLS; the app calls these via supabase.rpc(...).
-- ---------------------------------------------------------------------

-- Book a slot. Handles BOTH race conditions:
--   * same user, concurrent requests  -> serialized by the row lock
--   * two users, same slot            -> caught by the exclusion constraint
create or replace function book_slot(
  p_user_id     uuid,
  p_resource_id uuid,
  p_slot_start  timestamptz
) returns bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_len    int;
  v_end    timestamptz;
  v_status text;
  v_row    bookings;
begin
  -- 1. Lock THIS user's row -> serializes the same user's concurrent requests.
  perform 1 from users where id = p_user_id for update;

  -- 2. Resource must exist and be active.
  select gt.slot_minutes, r.status
    into v_len, v_status
  from resources r join game_types gt on gt.code = r.game_code
  where r.id = p_resource_id;

  if v_len is null        then raise exception 'RESOURCE_NOT_FOUND'; end if;
  if v_status <> 'active' then raise exception 'RESOURCE_UNAVAILABLE'; end if;

  v_end := p_slot_start + make_interval(mins => v_len);

  -- 3. No booking in the past / already started.
  if p_slot_start <= now() then raise exception 'SLOT_IN_PAST'; end if;

  -- 4. Booking horizon: today + tomorrow only (kills long-range hoarding).
  if p_slot_start > (now() + interval '2 days') then
    raise exception 'BEYOND_HORIZON';
  end if;

  -- 5. FAIRNESS: user may hold only one active-or-upcoming booking.
  if exists (
    select 1 from bookings
    where user_id = p_user_id and status = 'confirmed' and slot_end > now()
  ) then
    raise exception 'ALREADY_HAS_LIVE_BOOKING';
  end if;

  -- 6. Optional secondary cap: max 4 confirmed slots per person per day.
  if (select count(*) from bookings
        where user_id = p_user_id and status = 'confirmed'
          and slot_start::date = p_slot_start::date) >= 4 then
    raise exception 'DAILY_CAP_REACHED';
  end if;

  -- 7. Insert. Exclusion constraint -> surfaced as SLOT_TAKEN.
  begin
    insert into bookings (user_id, resource_id, slot_start, slot_end)
    values (p_user_id, p_resource_id, p_slot_start, v_end)
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return v_row;
end;
$$;


-- Promote the earliest eligible person off the waitlist for a freed slot.
-- Only future slots are promotable (book_slot rejects past starts), so a
-- no-show release of an in-progress slot intentionally does NOT promote —
-- that's the accepted limitation in the spec. Returns the new booking id.
create or replace function promote_waitlist(
  p_resource_id uuid,
  p_slot_start  timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  w         record;
  v_booking bookings;
begin
  if p_slot_start <= now() then
    return null;                                  -- in-progress/past: no promotion
  end if;

  for w in
    select * from waitlist
    where resource_id = p_resource_id and slot_start = p_slot_start
    order by created_at asc
  loop
    begin
      v_booking := book_slot(w.user_id, p_resource_id, p_slot_start);
      delete from waitlist where id = w.id;       -- promoted; remove them
      return v_booking.id;                        -- notify app-side via Realtime
    exception
      when others then
        if SQLERRM = 'SLOT_TAKEN' then
          return null;                            -- slot gone; stop trying
        end if;
        continue;                                 -- candidate ineligible; try next
    end;
  end loop;

  return null;
end;
$$;


-- Cancel a confirmed booking (only its owner) and promote the waitlist.
create or replace function cancel_booking(
  p_booking_id uuid,
  p_user_id    uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_resource_id uuid;
  v_slot_start  timestamptz;
begin
  update bookings
  set status = 'cancelled'
  where id = p_booking_id and user_id = p_user_id and status = 'confirmed'
  returning resource_id, slot_start into v_resource_id, v_slot_start;

  if v_resource_id is null then
    raise exception 'BOOKING_NOT_FOUND';
  end if;

  perform promote_waitlist(v_resource_id, v_slot_start);
end;
$$;


-- Release no-shows: confirmed, not checked in, and >5 min past start.
-- Call at the top of every availability fetch (lazy), or on a 1-min cron.
create or replace function release_no_shows() returns void
language sql
security definer
set search_path = public
as $$
  update bookings
  set status = 'no_show'
  where status = 'confirmed'
    and checked_in = false
    and slot_start < now() - interval '5 minutes';
$$;


-- ---------------------------------------------------------------------
-- 5. Row Level Security (permissive DEMO policies — tighten for prod)
--    Reads happen from the client with the authenticated role; all
--    writes go through the security-definer functions above, so no
--    direct insert/update policies on bookings are needed.
-- ---------------------------------------------------------------------

alter table users      enable row level security;
alter table game_types enable row level security;
alter table resources  enable row level security;
alter table bookings   enable row level security;
alter table waitlist   enable row level security;

-- Reference data: any signed-in user can read.
create policy read_game_types on game_types
  for select to authenticated using (true);
create policy read_resources on resources
  for select to authenticated using (true);

-- Bookings: everyone signed in can read (needed to render free/busy grid).
create policy read_bookings on bookings
  for select to authenticated using (true);

-- Users: read/insert only your own row (first-login upsert done app-side).
create policy read_own_user on users
  for select to authenticated using (auth.jwt() ->> 'sub' = sso_subject);
create policy insert_own_user on users
  for insert to authenticated with check (auth.jwt() ->> 'sub' = sso_subject);

-- Waitlist: manage only your own entries.
create policy read_own_waitlist on waitlist
  for select to authenticated
  using (user_id in (select id from users where sso_subject = auth.jwt() ->> 'sub'));
create policy write_own_waitlist on waitlist
  for insert to authenticated
  with check (user_id in (select id from users where sso_subject = auth.jwt() ->> 'sub'));
create policy delete_own_waitlist on waitlist
  for delete to authenticated
  using (user_id in (select id from users where sso_subject = auth.jwt() ->> 'sub'));

-- Let authenticated clients call the RPCs.
grant execute on function book_slot(uuid, uuid, timestamptz)      to authenticated;
grant execute on function cancel_booking(uuid, uuid)              to authenticated;
grant execute on function promote_waitlist(uuid, timestamptz)     to authenticated;
grant execute on function release_no_shows()                      to authenticated;

-- =====================================================================
-- End of migration.
-- =====================================================================
