# Arena — game floor booking portal

Book time on shared game equipment across office floors 3, 4, 5 and 11.
React (Vite) front end, Supabase (Postgres + Auth + Realtime) back end. No server code.

## What's here

```
001_init.sql        schema, seed data (16 units, 6 games), booking functions, RLS
002_checkin.sql     the check_in() function
index.html          fonts + root
src/
  supabaseClient.js  Supabase connection
  lib/slots.js       slot-grid generation + time helpers
  lib/games.js       per-game colours + ordering
  lib/api.js         all data access + RPC wrappers + error messages
  components/        Login, FloorList, FloorGrid, MyBookings, Toast
  App.jsx            auth gate, view routing, realtime refresh
  index.css          the "scoreboard" design system (all tokens live here)
```

## Setup (about 10 minutes)

**1. Create the database.** In your Supabase project → SQL editor, run `001_init.sql`
then `002_checkin.sql`. That seeds all 16 units and installs the booking logic.

**2. Turn on Google sign-in.** Supabase → Authentication → Providers → Google.
Add your Google OAuth client ID/secret, and add your dev URL (e.g. `http://localhost:5173`)
to the allowed redirect URLs. For a company demo, restrict to your workspace domain.

**3. Enable Realtime on the bookings table.** Supabase → Database → Replication →
add `bookings` to the `supabase_realtime` publication. This powers the live-updating grid.

**4. Wire up env vars.** Copy `.env.example` to `.env.local` and paste your project URL
and anon public key (Supabase → Project Settings → API).

**5. Run it.**

```bash
npm install
npm run dev
```

## Notes

- **Fairness** ("one live booking at a time"), the **no-consecutive race protection**,
  the **booking horizon**, and the **daily cap** all live in `book_slot()` in `001_init.sql` —
  the front end just surfaces the typed errors it raises (see `ERROR_MESSAGES` in `lib/api.js`).
- **No-show release** is lazy: `getFloorData` calls `release_no_shows()` before every read.
  Swap to a 1-minute cron (Supabase → Database → Cron) if you want precise timing.
- **Operating hours** are set in `lib/slots.js` (`OPEN_HOUR` / `CLOSE_HOUR`).
- **Per-game slot lengths** live in the `game_types` table — change them there, no code edit.
- **RLS policies** in `001_init.sql` are permissive demo policies. Reads go direct; every
  write goes through a `security definer` function. Tighten before any real deployment.
- Adding a floor, a game, or a second table is a one-row `insert` into `resources` — no
  schema or code change.
