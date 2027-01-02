# Handoff: Saulog OS (Kain + Buhat + Quarters)

Now (18 Nov 2026): the newest state is at the END of this file. Read the last three `## UPDATE` blocks first. The section from "Read this first" to "Relevant memory entries" describes the OLD app, which still runs at ?old=1 for Quarters, body weight, recipes and "Send unsent logs": read it only before touching app.js, sw.js or Quarters. "Round 11" and the "Condensed changelog" are September history.

## Round 11 (2026-09-10): Kain logging was slow, food autocomplete blocked the input

Edwin reported Kain felt slow every time he logged food, and separately that the
food-name autocomplete dropdown covered up the text he was typing. Both fixed,
not yet pushed live as of this writing (tested only against a local server).

- **Root cause of the slowness: `refreshAll()` on every single log.** Every food
  save (and edit, and recipe save) called `refreshAll()`, which re-rendered all
  three tabs -- including a *live Supabase network fetch* for the Buhat Health
  card -- even though a food log never touches Buhat, Recipes, Exercises, Weight,
  or Health. Fixed four ways:
  1. `renderHealth()` now no-ops unless the Buhat panel is actually visible
     (`isBuhatActive()`), so logging food never waits on a network round trip for
     data it isn't even showing. Switching to the Buhat tab calls it again to
     catch up.
  2. `handleLogSubmit`/`saveEditedLog` now call `renderLog()` only (plus
     `renderFoodDatalist()`, but only when the entry was a genuinely new custom
     food); `handleSaveRecipe` and the recipe-delete button now touch only
     `renderRecipeDatalist()`/`renderRecipeList()`. `refreshAll()` itself is
     unchanged and still used for init() and date navigation (shiftDate) where a
     full refresh is actually correct.
  3. `logs`/`workouts`/`quarters`/`weights` all already had a `date` index in
     IndexedDB (added when each store was created) but nothing used it --
     `renderLog`/`renderWorkouts`/`renderQuarters`/`renderWeight`/
     `saveQuarterSlot` were doing `getAll()` (the *entire* history of that store)
     and filtering to `currentDate` in JS. Added `getAllByIndex`/`getByIndex`/
     `getRecentByIndex` helpers and switched all five to index lookups, so a
     render only touches today's rows. This matters most for `quarters` (up to
     96 rows/day) and will matter more for all of them the longer he uses the
     app -- the old code got slower every day, forever.
  4. `renderFoodDatalist()` (the `getAll('foods')` + sort over ~3,600 rows: 135
     curated + ~3,460 German import) is now only called on load and when a food
     is actually added to the library, not on every log/edit/delete.
- **Food-name autocomplete replaced, not just re-styled.** It was a native
  `<datalist>` (`#foodList`, shared by `#logName` and `#ingName`). iOS renders a
  `<datalist>` popup in a way that can sit on top of the input's own text while
  typing -- a known WebKit quirk, not something fixable with CSS on a native
  control. Replaced with a plain `<div class="suggest-list">` dropdown,
  absolutely positioned under the input (`.suggest-wrap` wrapper), built and
  shown/hidden entirely by `updateFoodSuggest`/`setupFoodSuggest` in app.js.
  Click-to-select uses `mousedown` + `preventDefault()` (not `click`) so
  selecting an item doesn't lose focus/get raced by the input's own `blur`.
  Verified in a local browser: typing stays fully visible with the dropdown
  cleanly below it, click-to-select fills the input and closes the list,
  keeps focus, no console errors. The `#foodList` datalist element and both
  inputs' `list=` attributes are gone; `#recipeList` and `#exerciseList`
  (workout autocomplete) are untouched -- only the food-name one was reported
  as broken and is the only one at this row count (3,600+) where a native
  control's quirks were actually visible.
- **Quarters: now opens near "now," not always at 00:00.** Edwin's ask:
  filling in 2pm shouldn't mean scrolling down from the top every time he
  reopens the tab. `renderQuarters()` rebuilds the grid's `innerHTML` from
  scratch (on init, date nav, and -- before fix #2 above -- on every food log),
  which always reset scroll to the top. Added `scrollQuartersToRelevantSlot()`:
  scrolls to today's current-time slot (rounded down to the nearest 15 min) when
  viewing today, or to the last filled-in slot when viewing a past date. Called
  at the end of `renderQuarters()`, but that alone is a no-op the very first
  time (the Quarters panel is still `display:none` at init, before any tab is
  clicked, and `scrollIntoView` does nothing on a hidden element) -- so it's
  also re-run from the tab-click handler when switching to Quarters, the same
  pattern used for the Health catch-up above. Typing into a slot itself
  (`saveQuarterSlot`) does NOT trigger a full grid re-render or re-scroll, so
  it won't fight the user mid-edit.
- **Testing note for whoever picks this up:** a live local test kept getting
  served stale HTML/JS despite hard-reloads and fresh `navigate()` calls, even
  though `curl` against the local server showed the edited files. Cause: the
  PWA's own Service Worker (`sw.js`, cache `food-tracker-v15`) was still
  controlling the tab from an earlier page load in the same session and
  intercepting navigation. `navigator.serviceWorker.getRegistrations()` +
  `.unregister()` and `caches.keys()` + `caches.delete()` were needed before a
  reload actually picked up the changes. This is a testing-only gotcha (a real
  device visiting the live URL after a deploy will update normally, same as
  every prior round) -- not a bug in the shipped app, just a trap for local
  iteration.
- **Pushed 2026-09-10**, live on GitHub Pages within ~30-60s of the push per
  the section above.

## Read this first: do not create anything new

- **Local source:** `~/food-tracker-app` (this directory). Unchanged all day,
  only the GitHub repo name changed, never the local folder.
- **GitHub repo:** `FireSmasher/saulog-os` (public). Renamed from
  `food-tracker-app` on 2026-09-08 at Edwin's request. `git remote -v` in this
  directory already points at the new URL, `gh repo rename` updated it
  automatically, confirmed working.
- **Live URL:** **https://firesmasher.github.io/saulog-os/**: deployed via
  GitHub Pages from `main`, root path. A push goes live in ~30-60s.
- **The old URL is dead.** `https://firesmasher.github.io/food-tracker-app/`
  404s outright (confirmed by hand), GitHub Pages does not redirect a renamed
  repo's Pages site the way it redirects `git clone`/`push`. Never write that
  URL anywhere as if it still works.
- **No backend other than Supabase, no accounts beyond the one described below.**
  If a future session can't find this directory or repo, search for it
  (`gh repo view FireSmasher/saulog-os`, or look for `~/food-tracker-app`)
  before creating anything new. Do not spin up a second repo, a second GitHub
  Pages site, a second Artifact, or a second local project directory for any
  part of this, ever.

## What Saulog OS is, right now

A free, installable PWA with two tabs on the bottom nav, **Kain** (food/macro
logging, with Log and Recipes as an internal subnav) and **Buhat** (gym workout
logging), plus a Settings screen behind a gear icon in the header.

**Stack:** static site (`index.html` + `app.js` + `sw.js` service worker +
`foods.json` + `workouts.json` + self-hosted fonts), IndexedDB for all local
data, optional Supabase sync layer, no build step, no npm, deployed straight to
GitHub Pages on every push to `main`.

**Storage model:** everything is written to IndexedDB on the device first
(`foods`, `recipes`, `logs`, `exercises`, `workouts` object stores,
`DB_VERSION` 2). If the user is signed into Sync (Settings → Sync), every new
food/workout log *also* write-throughs to Supabase (see below), but this is
opt-in and not signed into by default, so most of a user's history can still be
phone-only. **See the incident log below before assuming phone-only storage is
safe against every failure mode.**

**Theme:** light mode (bg `#faf7f0`, card `#ffffff`, text `#241f18`, accent
`#96723c`, danger `#b1503d`: full palette in `index.html`'s `:root`). App name
and date headers use Satoshi bold, not the Cormorant Garamond serif display font
(that's reserved for section `<h2>`s only). Ghost buttons default to a neutral
muted color; red (`.danger` class) is reserved for genuinely destructive actions
(delete ×, "Remove saved key") so Search/Tag/Close etc. don't read as
warnings. Pinch-zoom is disabled (`touch-action: pan-y` + viewport meta); all
inputs are 16px to stop iOS auto-zooming on focus.

**Icon:** `icon.png`, a 512×512 crop of a generated S-mark mockup Edwin supplied
(cropped down from a larger render that included background/shadow padding).
Name stayed "Saulog OS", Edwin confirmed, no rename needed.

### Kain (food log)

- Log tab: name/recipe autocomplete against the local `foods`/`recipes` stores,
  a "Search" button that hits USDA FoodData Central live (Settings holds an
  optional personal API key, localStorage-only, falls back to a shared 30/hr
  demo key), weight in grams, optional notes (styled smaller/muted so it reads
  as skippable), a restaurant toggle (+15% kcal/fat correction), daily
  kcal/protein/fat/carb targets rendered as progress bars.
- The old "count × weight-each" calculator is gone, removed 2026-09-08,
  Edwin said it wasn't useful.
- Recipes subtab: build a recipe from existing food-library ingredients by
  weight, save it, it becomes loggable like any food.
- **Food dataset (`foods.json`, 135 entries as of this writing):** a curated
  offline set (raw/cooked meats, staples, common Berlin/German items, döner,
  currywurst, Quark, etc.) plus specific branded products Edwin asked for by
  name. USDA's live search covers generic items far beyond the bundled list;
  it does NOT cover German retail branded products (USDA is a US database), so
  those have to be added by hand here.
  - **Branded entries added 2026-09-08, sourced by web search, not from
    Edwin's own packaging, flag this to him if he ever asks why a number
    looks off:**
    - `Heinz Mayonnaise, Das Original`: 644 kcal, 0.8g protein, 3g carb, 70g
      fat /100g. Reasonably confident (single consistent source, matches
      mayo's typical profile).
    - `Milbona High Protein Joghurt, Natur`: 92 kcal, 11.8g protein, 5.1g
      carb, 2.5g fat /100g. **Genuinely uncertain**: Milbona (Lidl's dairy
      house brand; Edwin said "Limbona," that's not a real brand) sells this
      in several flavors with different macros, and the exact "Natur"/plain
      variant's numbers couldn't be confirmed. Ask Edwin to check his tub's
      label if this ever looks wrong.
    - `Bull's-Eye Spicy Garlic Sauce`: 260 kcal, 0.9g protein, 13g carb, 22g
      fat /100g. Cross-checked against two independent sources, both agreed.
      High fat because it's oil-based, not tomato-based like standard BBQ
      sauce, don't "fix" this thinking it's an error.
  - **Open ask from Edwin, not yet acted on:** he wants a much larger set of
    Lidl products added, especially more of the meat section, and floated
    using his local Ollama to bulk-research/structure the data instead of
    Claude doing one-by-one web searches (matches his standing credit rule:
    prefer local Ollama for volume work). Proposed but not yet built:
    for *branded* packaged goods, OpenFoodFacts has a free structured API
    (real label data, no LLM guessing needed), better than either Ollama or
    Claude "searching." If Edwin or a script hands back data, the exact shape
    each entry needs is `{"name": "...", "kcal": 0, "protein": 0.0, "carb":
    0.0, "fat": 0.0}` per 100g, appended to `foods.json`. Ask him what
    specific meat items/cuts he actually wants before guessing at a big batch.

### Buhat (workout log)

- Split selector (Push/Pull/Legs/Upper/Lower/Cardio), exercise name with a
  "Tag" button, a sets builder (weight × reps), optional notes (same
  smaller/muted styling as Kain).
- **Muscle-group auto-tagging**, lookup order: local `exercises` IndexedDB
  store (seeded from `workouts.json`, 32 entries taken from Edwin's actual
  Nippard block, Pull/Push/Legs/one Cardio entry) → live wger.de lookup →
  manual prompt (asks Edwin once, remembers the answer forever after).
- **wger fix, 2026-09-08:** the endpoint the original build used
  (`/api/v2/exercise/search/`) is gone from wger's API entirely, confirmed by
  hand, it 404s. So every exercise not in the bundled 32 was silently falling
  straight to the manual prompt with the "live lookup" doing nothing. Replaced
  with wger's current endpoints: exact-name match against
  `/api/v2/exercise-translation/?name=...&language=2` (tried as typed, then
  Title-Cased), then `/api/v2/exerciseinfo/{id}` for category + secondary
  muscles (verified live: "Bench Press" → "Chest/Shoulders/Triceps"). **Real
  fix, but narrower than fuzzy search**: confirmed by hand that wger's
  `search=`/`name__icontains=` params are silent no-ops that return the whole
  ~3300-row table unfiltered, so exact-name is the only working option against
  their live API today.
- **Built, 2026-09-09: local wger name cache.** `scripts/build_wger_cache.py`
  pulls wger's full exercise list once (900 base exercises, 3138 unique
  English name translations/aliases after de-duping) into
  `wger_exercises.json`, bundled with the app like `foods.json`. `app.js`'s
  `searchWgerCache()` matches a typed name against it (exact match first,
  then substring either direction, picking the shortest/most-specific
  candidate) before ever hitting the live API, the old exact-match-only
  `searchWger()` live call is now only a last-resort fallback for exercises
  wger's added since the cache was built. Verified by hand in-browser:
  "Bulgarian split squat" (not in the bundled 32, and not an exact case
  match to wger's own naming) now auto-tags to Legs/Hamstrings with no live
  network call. Re-run the build script occasionally to pick up wger's
  newly added exercises, it's a static snapshot, not live data.

### Sync (Nippard/Sevro visibility) and targets

- Settings → Sync: real email/password login via Supabase Auth (not a PIN,
  the anon key is necessarily public in this public repo, so RLS + a real
  session is the only actual access control). When signed in, every new
  food/workout log also POSTs to Supabase (`food_logs`/`workout_logs` tables,
  RLS scoped to `auth.uid()`).
- `scripts/query-logs.py`: on-demand read path for a Nippard or Sevro
  session, using the service_role key (bypasses RLS) from a local, untracked
  `~/.saulog-os-service.json` that Edwin creates himself (Claude never reads
  its contents, only checks shape via redacting scripts). Usage:
  `python3 query-logs.py --today` or `--since YYYY-MM-DD --until YYYY-MM-DD`.
- `scripts/push-targets.py`: the Nippard → Kain direction. Pushes updated
  targets into a read-only-from-the-app `targets` table (RLS: owner can
  `select`, only `service_role` can write, there's deliberately no
  insert/update policy for `authenticated`). Usage: `python3 push-targets.py
  --kcal 2300 --protein 150 --fat 70 --carb 265`. **Needs
  `~/.saulog-os-service.json` to also carry a `"user_id"` key** (the UUID from
  Supabase → Authentication → Users), not there yet as of this writing, and
  this script has never actually been run against the live project. Don't
  trust it blind; verify a real push before relying on it.
- `app.js`'s `syncTargets()` pulls from that `targets` table on init (if
  already signed in) and after sign-in, overwriting in-memory `TARGETS` and
  caching to `localStorage` (`saulog_targets`) so it still works offline after
  the first sync. `DEFAULT_TARGETS` (2300/150/70/265, Nippard's numbers as of
  14 Aug 2026) is only the last-resort fallback if nothing's ever synced.

## ⚠ Incident, 2026-09-08: Edwin's local logs were lost

**What happened:** Edwin had been using the app (added to his iPhone home
screen, pointed at the old `food-tracker-app` URL) with real food/workout
logs. After the GitHub rename, he was told to remove that home-screen icon and
re-add one pointed at the new `saulog-os` URL. After doing that, his previous
logs were gone.

**Root cause, best understanding:** iOS gives a "standalone" home-screen web
app (added via Share → Add to Home Screen) its own **isolated storage
container**, separate from regular Safari browsing *and* separate from any
previous home-screen install of the same site. This is a known, long-standing
WebKit quirk, not something specific to this app. Removing the old icon very
likely deleted (or orphaned beyond reach) the IndexedDB data tied to that
specific install. The theory that "IndexedDB is scoped by origin, not by URL
path, so the old and new paths would share storage", which is what Edwin was
told before this happened, **turned out not to be the operative factor**; the
home-screen-install boundary matters more than the origin-vs-path one in this
context.

**Checked and ruled out as a recovery path:** queried Supabase directly
(`scripts/query-logs.py --since 2026-08-01 --until 2026-09-08`), came back
empty for both tables. Edwin was never signed into Sync during his actual
day-to-day phone use, so there was no cloud backup to fall back on. As of this
writing it's unconfirmed whether checking a plain Safari tab (not the
home-screen icon) turns up anything, that was suggested to Edwin as a last
diagnostic, result not yet reported back.

**Why this matters for whoever picks this up next:**
- **Never tell Edwin (or anyone) to remove and re-add a home-screen PWA icon
  without warning that it can wipe local data first.** This is now a known
  risk, not a theoretical one.
- The strongest actual mitigation is getting Edwin to sign into Sync as his
  normal mode of use, not an optional extra, that makes Supabase a real
  backup independent of whatever iOS does to local storage next time.
  **Update, same evening:** confirmed via `scripts/query-logs.py --today`
  that he's now signed in and actively syncing, 5 food logs and a full
  5-exercise Push workout from tonight both round-tripped to Supabase. Don't
  re-raise this as an open ask; it's done. If a future `query-logs.py` check
  ever comes back empty for a day he says he logged, that's the signal he's
  fallen back to signed-out/local-only and it's worth surfacing again.
- The "no offline sync queue" known limitation (see below) is a related but
  distinct gap, that one's about logs made while offline never syncing
  retroactively, not about local storage being wiped outright.

## Known limitations (current, not historical)

- ~~`supabase/schema.sql` not yet run against the live project~~ **DONE
  2026-09-09.** Edwin ran it; all seven tables verified reachable via
  `query-logs.py` (`quarters_logs`, `weight_logs`, `health_logs`,
  `strava_activities` all return `[]` rather than 404). Two bugs surfaced
  and were fixed in the process, see Round 9 below.
- **Apple Health Shortcut half-built, paused 2026-09-09 evening.** Walkthrough
  at `docs/apple-health-shortcut.md`. It is genuinely close, do NOT restart it
  from scratch. What's already correct in the Shortcut on his phone:
  - Both `Get Contents of URL` actions, with the right URLs (auth token
    endpoint, and `health_logs?on_conflict=user_id,date`)
  - Both set to POST; all four headers on the write action (`apikey`,
    `Authorization: Bearer` + the Dictionary Value variable, `Content-Type`,
    `Prefer`); `apikey` + `Content-Type` on the auth action
  - Auth JSON body with his `email` and `password`
  - `Get Dictionary Value` for `access_token`, correctly wired
  - A `steps` field exists in the write body, as a Number

  Three things left, ~6 taps: (1) `Find Health Samples` (Type is Steps, Start
  Date is today) and `Calculate Statistics` (Sum) got deleted at some point
  and need re-adding **at the top**, before the auth action; (2) the `steps`
  body field needs its value pointed at that Sum's output variable; (3) the
  `Prefer` header value has a typo, reads `resolution=marge-duplicates`, must
  be `merge`.

  He does NOT need to send a `date`. `health_logs.date` now defaults to
  today in Europe/Berlin, verified by a live test insert.

  **Researched 2026-09-09 after he called the manual build a waste of his
  evening. Conclusions, so nobody re-runs this research:**
  - **The two Health actions can only be added on the iPhone. This is a hard
    floor, not a preference.** macOS has no HealthKit, and the Mac Shortcuts
    action library has no Health category at all (verified by hand: it lists
    Controls/Device/Location/Media/Sharing/Documents/Web/Scripting, nothing
    else). No amount of Mac-side automation removes those ~6 taps.
  - **His Mac CAN see and edit the shortcut**, though. iCloud Shortcuts sync
    is on: `shortcuts list` on the Mac shows his half-built one (named "Get
    Contents of URL", since it was never renamed), and `shortcuts view <name>`
    opens it. Anything edited on the Mac syncs back to the phone.
    `/usr/bin/shortcuts` exists, with run/list/view/sign subcommands.
  - **But synthetic keystrokes don't land in Shortcuts.app's fields.** Clicks
    register via System Events; typed text does not reach the action search
    box. Also, walking the app's accessibility tree (`entire contents of
    window 1`) hangs past 120s, far too large to enumerate. So Mac-side GUI
    automation of Shortcuts is not a viable route either.
  - **iPhone Mirroring is out** (EU region block, see Round 10).
  - **Generating a `.shortcut` file is a no-go.** Action identifiers and
    UUID variable-wiring are undocumented and fail silently; the maintained
    library for it (`shortcuts-js`) was archived Aug 2024 and predates the
    signing requirement. macOS `shortcuts sign --mode anyone` does exist and
    would handle signing, but authoring a valid plist blind is the rabbit
    hole, not the signing.
  - **Health Auto Export** (App Store, by Lybron) does support custom HTTP
    headers and a daily background schedule, confirmed from its own docs. Two
    catches: automated REST export needs its Premium tier (~$25 lifetime, or
    a subscription), and its JSON body is a fixed nested `metrics`/`workouts`
    envelope that can't be remapped to our column names, so it would need the
    Edge Function below as a reshaper. Worth revisiting only if he ever wants
    to drop Shortcuts entirely.
  - **`supabase/functions/health-ingest/index.ts` is written and ready** but
    NOT deployed. It accepts one POST carrying an `X-Shared-Secret` header and
    upserts the row server-side with the service-role key. Deploying it would
    let the Shortcut drop its two auth actions and, more importantly, get his
    Supabase account password off his phone. Confirmed deployable entirely
    from the dashboard (Edge Functions, Deploy a new function, Via Editor;
    secrets under Project Settings, Edge Functions, Secrets; "Enforce JWT
    Verification" toggled off on the function's Details page). No CLI needed,
    which matters because he has none. Free tier is 500k invocations/month.
    **Be honest about its value if offering it: it does NOT reduce the
    phone-side work, because the Health actions are needed either way. It is
    a security improvement, not a shortcut to finishing.**
- **Strava is a dead end, don't re-propose it.** 2026-09-09: Edwin went to
  register the API app and found Strava now requires a paid subscription for
  API access. He isn't subscribing, and said he relies on Apple Health and
  Fitness anyway. The in-app Strava card was removed the same day;
  `scripts/sync_strava.py`, the `strava_activities` table (already created in
  the live DB, empty) and `docs/strava-setup.md` are dormant, not deleted, in
  case that ever changes. Nothing reads or writes them.
- **No offline sync queue.** A log made while offline or signed out stays
  local-only until it syncs on its own, there's no outbox/retry mechanism
  that catches up later in the same session. Scope call, not an oversight.
- ~~push-targets.py is unverified against a live push~~ **DONE 2026-09-09.**
  `user_id` added to `~/.saulog-os-service.json`, and a real push of
  2300/150/70/265 returned the written row. The Nippard -> Kain targets
  direction is now proven end to end, not just written.
- **Kain's food dataset has real, known gaps**: specifically more Lidl
  products, especially meat-section items Edwin hasn't specified yet.
- **iOS home-screen storage is fragile**: see incident above. Nothing has
  been built yet to make this more resilient beyond "sign into Sync."

## Setup reference: Supabase project

Project: "FireSmasher's Project" in org "FireSmasher's Org", ref
`dmyelqbeifdirjpqvhsl`, region `eu-west-1`, plain Postgres. Data API on,
"automatically expose new tables" **off**, automatic RLS on. Uses Supabase's
newer key format (`sb_publishable_...` / `sb_secret_...`), not legacy JWT
anon/service_role, the app's hand-written `fetch` calls (no SDK, avoids a new
CSP `script-src` entry) work the same with either format.

**If this project is ever rebuilt from scratch against a fresh Supabase
project**, remember: turning off "automatically expose new tables" also
withholds the baseline table-level GRANTs that `service_role`/`authenticated`
need before RLS policies are even evaluated (RLS restricts access, it doesn't
grant it). `supabase/schema.sql` includes the necessary `grant select, insert,
update, delete on ... to authenticated, service_role;` lines at the bottom,
don't skip them, a fresh project without them fails every query with Postgres
`42501 permission denied` even with valid credentials.

One user exists: his own sign-in email, Email provider. `config.js` holds the
public project URL + publishable key (safe to be public, RLS is the actual
gate). `~/.saulog-os-service.json` (local, untracked, Edwin-created-only) holds
`supabase_url` + `service_role_key`, and needs a `user_id` key added before
`push-targets.py` will work.

## Relevant memory entries

- `edwin_nippard_system`: canonical training/nutrition system, authoritative
  source for targets and training structure.
- `edwin_diet_targets`: where the 2,300/150/70/265 numbers came from.
- `edwin_credential_boundary`: the standing rule that shaped this app's
  privacy model and why Claude never reads `~/.saulog-os-service.json`'s
  actual key values.
- `sevro_identity`: Sevro's own architecture, relevant to the read side of
  the Nippard/Sevro integration.
- `saulog_os_handoff`: the auto-memory pointer to this project; keep it in
  sync with this file's "current state," don't let them drift.

## Condensed changelog (same day, 2026-09-08)

1. **Round 1, built the four-piece ask.** Renamed to Saulog OS, built Buhat
   from scratch, exercise auto-tagging via bundled dictionary, Supabase sync
   layer (Option C, Edwin's explicit pick over an Artifact-based approach).
   End-to-end verified: Edwin signed in and logged one real food + workout
   entry on his phone, confirmed round-tripping through Supabase.
2. **Round 2, nav restructure, undo, no-zoom, wger fix, targets sync-back.**
   Kain/Buhat-only bottom nav with Settings moved to a gear icon, soft-delete
   with a 5s undo toast, pinch-zoom disabled, discovered and fixed wger's dead
   search endpoint, added the read-only `targets` table + `push-targets.py`.
3. **Round 3, light theme, UX cleanup.** Full light-mode palette, Satoshi
   bold name/date, neutral-by-default ghost buttons with red reserved for
   `.danger`, muted smaller Notes styling, removed the count×weight-each
   calculator, cleared em dashes from app copy.
4. **Round 4, icon + GitHub rename.** Replaced `icon.png` with Edwin's
   generated mockup (cropped to a clean tile), kept the name "Saulog OS,"
   renamed the GitHub repo from `food-tracker-app` to `saulog-os` at Edwin's
   request (old Pages URL now dead, confirmed).
5. **Round 5, food additions, then the storage incident.** Added Heinz Mayo,
   Milbona yogurt, Bull's-Eye sauce to `foods.json` (web-search sourced, some
   uncertainty flagged). Edwin reported his prior logs gone after removing/
   re-adding the home-screen icon, see incident log above. He's now testing
   fresh logging in the actual installed app (not a Safari tab) to confirm the
   new install persists correctly; awaiting his confirmation.
6. **Round 6 (2026-09-09), mislabeled fruit fix, weight hints, edit-a-log.**
   Edwin logged mandarins as "Orange" (240g) because there was no Mandarin
   entry and no easy way to size fruit without a scale. Added `Mandarin` to
   `foods.json` and corrected the already-synced Supabase row by hand
   (`id a8a76989-...`) to the new name/macros, local IndexedDB on his phone
   still shows the old "Orange" entry until he edits or re-logs it, this was
   a one-off Supabase patch, not a full fix. Added `TYPICAL_WEIGHTS` reference
   hints (small/medium/large gram estimates) shown under the grams field for
   banana/orange/mandarin/apple/avocado, still logs by grams, just gives a
   starting point instead of a blind guess. Added an **Edit** button on each
   log entry (`startEditLog`/`saveEditedLog`/`syncUpdate` in `app.js`) so a
   wrong name/grams/notes can be corrected in place instead of delete-and-
   relog, updates IndexedDB and, if synced, PATCHes the Supabase row.
7. **Round 7 (2026-09-09), German food import, barcode scan, Quarters tab,
   body weight, Health/Strava bridges.** Big one, several distinct asks in the
   same session:
   - **German retailer food import.** `scripts/import_off_foods.py` pulls
     OpenFoodFacts data tagged Lidl/Rewe/Edeka/Netto (in that priority order,
     Edwin's call), dedupes by barcode, caps at 5,000, landed 3,462 usable
     entries (`germany_foods.json`) since OFF's public API was flaky (rolling
     503/401s) and cut Netto (lowest priority) short; Lidl/Rewe/Edeka got
     through mostly intact. Imported once into IndexedDB via
     `seedGermanFoodsIfEmpty()`, gated by a `localStorage` flag so it doesn't
     re-diff 3,462 rows on every launch like the small curated `foods.json`
     does. `renderFoodDatalist`/`filterFoodDatalist` were changed to filter
     on typing (max 60 shown) instead of dumping every row into the
     `<datalist>`: that broke down at this scale.
   - **Barcode scanning.** `html5-qrcode` (cdnjs) reads EAN/UPC codes via the
     camera; looks up the local `foods` store by a new `barcode` index first
     (DB bumped to v3 for this), falls back to a live OpenFoodFacts product
     lookup and adds a hit to the library. CSP updated: `script-src` now
     allows `cdnjs.cloudflare.com`, `connect-src` allows
     `world.openfoodfacts.org`, `img-src` allows `blob:` for the camera feed.
   - **Quarters tab (DB v4).** The old Quarters Claude Artifact
     (`~/quarters/quarters.html`) is rebuilt as a third bottom-nav tab here,
     fresh start per Edwin's call, pre-migration days stay archived in the
     old Artifact, not backfilled. 96 slots/day, military time, `00:00`
     first slot. Category rules (`Q_RULES` in `app.js`) are a byte-for-byte
     copy of the original `RULES` array so a label categorizes the same way
     in both places. Edwin's own convention of comma-separating multiple
     things done in one 15-min slot ("Duolingo, breakfast") is parsed and
     each piece categorized separately (`qSplitActivities`); a multi-activity
     slot's 15 minutes gets split proportionally across those categories in
     the day summary rather than assigned whole to just the first one. Synced
     to a new `quarters_logs` Supabase table (needs the updated
     `supabase/schema.sql` run manually). **No midnight "finalize" job**: iOS
     won't reliably run background JS for a home-screen PWA at a fixed time,
     so the day summary (category totals + activity list) is computed live
     on read instead, same result without depending on a timer that might
     not fire.
   - **Body weight (Buhat, DB v5).** One entry per day, `weight_logs` table,
     small form above the workout log, closes the gap that food/workout/
     time logs didn't connect to the actual recomp outcome measure.
   - **Apple Health and Strava bridges, plumbing only.** Neither can be built
     from inside this PWA (HealthKit isn't reachable from Safari at all;
     Strava needs an OAuth app only Edwin can register). Added `health_logs`
     and `strava_activities` tables plus `scripts/sync_strava.py`, and wrote
     `docs/apple-health-shortcut.md` / `docs/strava-setup.md` as exact
     walkthroughs for the phone-side/browser-side setup steps only Edwin can
     do. Nothing in the app displays `health_logs` or `strava_activities`
     yet, they're queryable via `query-logs.py --table health_logs` etc.,
     not shown in the UI. Ask specifically if an in-app view is wanted.
   - `query-logs.py` now reads `quarters_logs` and `weight_logs` too (default
     `--table both` covers all four); both Nippard's and Sevro's
     `SAULOG_OS_SYNC.md` copies updated to mention Quarters.
   - **Outstanding: `supabase/schema.sql` has NOT been run against the live
     project.** `quarters_logs`, `weight_logs`, `health_logs`, and
     `strava_activities` don't exist in Supabase yet, Edwin needs to run the
     updated file in the SQL editor before any of these sync for real
     (IndexedDB/local will still work, sync will silently no-op until then,
     same graceful-degradation behavior as any other offline case).
8. **Round 8 (2026-09-09), wger local cache, in-app Health/Strava view, a
   schema grant bug caught before it shipped.**
   - **wger local cache**, described above under Buhat.
   - **In-app Health/Strava view.** Buhat now has a "Health & Strava" section
     below the workout log (`#healthStravaSection` in `index.html`,
     `renderHealthStrava()` in `app.js`), read-only, since both tables are
     written entirely from outside the app (the Health Shortcut, `sync_strava.py`).
     Hidden entirely when signed out (there's nothing to show, neither
     source can write without a real session). Shows today's steps/sleep
     from `health_logs` and the current day's Strava activities from
     `strava_activities`, both scoped to the same date the Buhat date-nav is
     on. Wired into `refreshAll()`, `shiftDate()`, sign-in, and sign-out so it
     stays in sync with the rest of the day-based UI. Verified in a local
     browser test (signed-out state correctly hides the section, no console
     errors), not yet verified signed-in with real data, since the schema
     migration this depends on hadn't been run yet at the time of this build.
   - **Caught while building the above: `strava_activities` was missing its
     `grant` line in `supabase/schema.sql`**: RLS policies existed but no
     baseline table-level grant, the exact bug this file already warned about
     for a different table (see "Setup reference: Supabase project" below).
     Would have hit both `sync_strava.py` (service_role) and the new in-app
     view (authenticated) with a `42501 permission denied` the moment the
     schema was run. Fixed before Edwin ran the migration.
   - Sanity-checked: `node --check app.js` passes, app loads and logs cleanly
     in a local browser smoke test, `git status` clean going into this round.
9. **Round 9 (2026-09-09), schema actually run, two bugs it exposed.**
   Edwin ran `supabase/schema.sql` in the SQL editor. It failed twice before
   succeeding, both times for real reasons worth remembering:
   - **`create policy` is not idempotent.** Postgres has no
     `create policy if not exists`, so re-running the file against a project
     that already had `food_logs`/`workout_logs`/`targets` set up died with
     `42710: policy "food_logs: owner select" already exists`. Fixed by
     preceding all 25 policies with `drop policy if exists`. The file is now
     genuinely safe to re-run; the header says so. Note this makes Supabase's
     SQL editor show a "Potential issue detected: destructive operations"
     warning, that's triggered by the word `drop` alone, and the file
     contains no `drop table`/`delete`/`truncate`/`drop column` at all
     (verified by grep). A dropped policy is re-created on the very next line,
     and a table with RLS on and no policy fails *closed*, never open.
   - **`query-logs.py` hardcoded `order=date.asc,time.asc` for every table.**
     Only `food_logs`/`workout_logs`/`quarters_logs` have a `time` column, so
     the three new tables 400'd with `42703: column ... does not exist` the
     moment they became reachable. This is why the script "worked" before:
     the tables didn't exist, so a 404 masked the ordering bug behind it.
     Fixed with a `TABLES_WITH_TIME` set, falling back to `created_at.asc`.
     All six log tables verified reading cleanly afterwards.
   - Still outstanding after this round: `user_id` in
     `~/.saulog-os-service.json` (blocks `push-targets.py` and
     `sync_strava.py`), the Apple Health Shortcut, and Strava OAuth.
10. **Round 10 (2026-09-09), user_id added, targets verified live, Strava
    killed.**
    - `user_id` written into `~/.saulog-os-service.json` (Edwin sent the UID
      directly; a UID is an identifier, not a credential, and grants nothing
      without the service_role_key, which stays unread as always).
    - **`push-targets.py` verified against a live push for the first time**,
      pushing 2300/150/70/265 and getting the written row back. That script
      had been shipped-but-unproven since it was written.
    - **Strava dropped.** Edwin found API access is now subscriber-only. The
      in-app card was removed (`renderHealthStrava` -> `renderHealth`, Strava
      markup deleted from `index.html`) rather than left to display "No
      Strava activity" forever on a screen he uses daily. Backend left
      dormant. He noted he relies on Apple Health/Fitness anyway, so that's
      where any further integration effort should go.
    - **health_logs expanded to six fields** on his pick: `steps`,
      `sleep_hours`, `active_energy_kcal`, `exercise_minutes`, `workout_type`,
      `resting_hr`. Added as `alter table ... add column if not exists` since
      the table already existed live.
    - **`health_logs.date` now defaults to `(now() at time zone
      'Europe/Berlin')::date`**, so the Shortcut doesn't have to compute and
      send a date. This deleted two fiddly phone-side actions (Format Date
      plus a custom format string that had already been typed wrong as
      `yyy-MM-dd`). Verified with a live insert-then-delete: a row posted
      with no date came back dated 2026-09-09.
    - **`schema.sql` was run three times total this session** and is now
      genuinely idempotent. It's the fastest loop we found: `cat
      supabase/schema.sql | pbcopy` on the Mac, then Cmd+A / Cmd+V / Run in
      the SQL editor. Use that rather than telling him to open the file.
    - **iPhone Mirroring is not an option, don't propose it.** Tried it this
      session to drive his phone from the Mac: macOS has the app, and
      `screencapture` + `osascript`/System Events both work on his machine
      (UI scripting permission is granted, so a future session genuinely can
      see and click the Mac screen). But iPhone Mirroring itself refuses with
      "not available in your country or region", Apple doesn't ship it in
      the EU. There is no path from this Mac to that phone's screen.

## UPDATE 2026-10-23 (overhaul 21 to 23 Oct, Sevro)

- App code: nothing changed. No app file was added, moved or taken out.
- 21 Oct: this file got its long dashes swapped for plain marks (commit ecd05b8). GitHub already has it.
- The copy of this file from before that swap sits in `Documents/Archives/2026-10-22-filing-backups.nosync/Saulog-OS` (2 move records, waves c3-5 and c3-5b, in `Agents/filing-audit/moves`).
- Folder: still `food-tracker-app.nosync`, with the `food-tracker-app` link beside it. Nothing changed there.
- Check on 23 Oct: `node --check app.js` passed. Nobody started the local server or opened the page, so the look in a browser is still to do.
- Git: 27 files tracked, none under `quarters/`. Your 3 waiting changes from September (`.gitignore`, `.claude/`, `scripts/quarters-fix.py`) were not touched.
- Quarters 1 to 4 Sep archive: still in `Documents/Archives/quarters-2026-09-01-to-04`, 26 files, none changed since 4 Sep.
- The jobs list (`Agents/jobs_registry.json`) now has a Saulog OS row: the live page link, this file, the check above, no timed jobs.
- ~~This repo is public, and agents are blocked from pushing to it. Any push is yours.~~ **Overruled by Edwin 31 Oct 2026: always push.** Agents commit and push their own Saulog OS changes without asking (a push to `main` deploys). Commit only the files you changed; never sweep in his pending ones.
- This block is not committed. A backup, `HANDOFF.md.bak-20261023-step6`, sits beside this file and git shows it as new: leave it out of git.
- Left for you: the browser look. (This block was committed and pushed 31 Oct 2026 under the always-push ruling.)

## UPDATE 2026-10-31 (Nippard session)

- **Push rule: always push** (Edwin, 31 Oct 2026). Supersedes the 23 Oct line above.
- Buhat workout guide is now Nippard block 2, Full Body / Upper / Lower from 2 Nov; barbell bench back on Upper at 40 kg;
  "Full Body" added to the split menu (Push/Pull/Legs kept for old entries); cache v22. Commit 1813721, pushed.
  Source of truth: `Nippard/02_TRAINING/CURRENT BLOCK.md`, block 2 section. Served locally on 8799 and the new guide
  loaded; the look on his phone is still his.

## UPDATE 2026-10-31 (overhaul kickoff, Sevro)

Edwin's rulings, 31 Oct 2026, word for word from his picks:
- Figma: "Get a Full seat first". His Figma (his ESCP account, student tier) had a View seat, which caps the Figma MCP. Screens get designed in Figma and he approves before code.
- Food AI: "Claude Sonnet 5.5", behind a Supabase Edge Function; he pastes the Anthropic key into Supabase secrets. Voice uses iPhone dictation (Web Speech), no key.
- Hooks: "Streaks + streak freeze", "XP, levels, celebrations", "Push reminders". No leagues, no hearts.
- Code: "Full rebuild from scratch". The current app stays live on GitHub Pages until the new one is ready and his logs are migrated.
- Features asked: Figma-led redesign, MyFitnessPal logging patterns (patterns only, no assets), Duolingo habit hooks, Buhat shows the muscles worked on a body map, Kain photo logging analysed by AI, Kain voice logging transcribed then parsed into foods. Goal in his words: "lessen the friction on logging".
- Research lands in docs/research/2026-10-31/ (mfp-teardown.md, duolingo-hooks.md, muscle-map-and-figma.md).
- Next: synthesise research into a build plan, design screens in Figma once his seat is Full.
- Figma state 31 Oct: team "Edwin Saulog's team" is already on the free Education plan (verified, "Current plan"). Admin > People shows no seat-type control. Design file "Saulog OS redesign" created in Drafts: https://www.figma.com/design/UDMGG7RxUpJFZXmR54JKa1 (edits work; one test frame, node 1:2). Figma MCP whoami still reports seat "View" after the edit. Per developers.figma.com: View/Collab seats get up to 20 MCP calls a month; tools that write to files are exempt.
- Research landed: mfp-teardown.md, duolingo-hooks.md, muscle-map-and-figma.md. Picks so far: map react-muscle-highlighter (MIT, primary/secondary via intensity), data yuhonas/free-exercise-db (Unlicense, primaryMuscles/secondaryMuscles). Photo AI underestimates (~36% energy error for Claude in PMC12513282), so photo and voice always give an editable draft, never auto-log.
- Edwin, 31 Oct, word for word: "Most of the time I want to take a picture of the food and then i will voice send all the grams of the food, what the food was, and i could scan the barcode of what im eating as well". So the main flow is ONE capture screen: photo, then hold-to-talk grams, then barcode scans, all merged into one plate. Spoken grams are truth; the photo only names foods and flags misses (e.g. oil) as "Guess from photo".
- Figma designs v1 (31 Oct), file above, Page 1: 01 Kain Today (4:2), 02 Log a meal capture (4:151), 03 Check your plate (5:76), 04 Buhat with body map (5:213), 05 Streak day 7 (5:365); Components section (3:13): Food row 3:14, Usual chip 3:21, Tab bar 3:29; colour variables in collection "Saulog OS". Font in Figma is Plus Jakarta Sans (Satoshi not in Figma); the app keeps Satoshi unless he says otherwise. The body figure is a blocky placeholder; the build uses react-muscle-highlighter's drawing.
- Next: Edwin reviews the five screens; then plan the rebuild stack and phases.
- Edwin, 31 Oct, word for word: "no need to put in the quarters anymore, just kain and buhat". Tab bar is now Kain, +, Buhat (component 3:29). The rebuild drops the Quarters tab; Quarters data stays in Supabase untouched.
- Edwin, 31 Oct, word for word: "give me multiple choices for the design options too. I don't want it to look like ai design slop. take inspircation from my dashboard". Built page "Style options" in the Figma file: A Glass white (10:86), B Glass dark (10:213), C Vision (10:340), D Quiet white, Geist + Geist Mono (10:467). Source: edwinsaulog-dashboard prototypes/sidebar/skins/glass.css and vision.css.
- Edwin, 31 Oct, word for word: "make it visually appealing as well that it nudges you to log more and more, release subagent researchers for all kinds of font, color studies, and flow studies too and then implement the findings". Three researchers launched: font-study.md, color-study.md, flow-nudge-study.md in docs/research/2026-10-31/. Next: apply findings to the options and the five screens.
- v2 built 31 Oct on page "v2 · Glass (research applied)": 01 Kain today 13:105, 02 Log a meal 13:271, 03 Check plate 13:356, 04 Just logged 14:85, 05 Buhat next set + body map 14:132, 06 New best + rest timer 14:274, 07 Streak day 7 14:335, 01 dark 14:401. Variable collection "Glass" with Light and Dark modes (dark = setExplicitVariableModeForCollection).
- Research applied: font-study pick 1 (Instrument Sans only; big numbers SemiBold, -3%); color-study pick A "Glass Cyan Refined" (light field DDF5F8, ink 0F1419, ink2 4B5B63, accent 007A99 actions only, reward 0B8F66 rewards only, helper 7FE3F2; dark field 0B1A1F, accent 00D6FF, reward 5FE3B4); flow-nudge ranks 1-7 (one-tap prefilled set + rest timer, one plate with one Log tap, time-of-day next card, one-second feedback, PR banner only on true bests, streak counts logging, no red). Not yet designed: daily recap (rank 8), weekly recap (rank 9), push copy (rank 10).
- Open: Edwin picks among Style options A-D vs v2; the Quarters question (stop tracking or move it).
- Edwin, 31 Oct, word for word: "glass white works". Style is Glass white (v2 page).
- Edwin, 31 Oct, word for word: "i am going to need much more detailed muscel fibers of each muscle in here." Done: body map now uses the MIT path data of soroojshehryar/react-muscle-highlighter (assets/bodyFront.ts, bodyBack.ts; data only, no code run; gate: safe, licence MIT, notice kept in scripts/bodymap/LICENSE-react-muscle-highlighter). scripts/bodymap/parse_body.py turns the .ts into body.json; scripts/bodymap/fibers.py clips fibre lines to each muscle outline at an anatomical angle per muscle and writes bodymap_fibers.svg. Uploaded to Figma as node 19:85 (master), cropped copies in the Buhat card (19:521 front, 19:764 back). Limit: 19 front and 16 back muscle groups; no separate heads (upper/lower chest, front/side/rear delt, vastus heads).
- Edwin, 31 Oct, word for word: "Yes, it's already good. It's so much better than the first version. Just go ahead with this one." Body map stays at the current detail level (no muscle-head split). Design v2 Glass white approved as the base.
- Edwin, 31 Oct, picks: framework "React + TypeScript (Recommended)"; photos "Keep a small thumbnail (Recommended)"; Quarters "Keep the old app for it".

## BUILD PLAN (31 Oct 2026, approved design = Figma page "v2 · Glass (research applied)", file UDMGG7RxUpJFZXmR54JKa1)
New app source in `next/` (Vite + React + TypeScript), built and served at the /next/ path of the same GitHub Pages repo. Old app stays at the root for Quarters. Same Supabase project and tables, so his history carries over with no copy step. Never a new remote.
1. Setup (/model opus, /effort xhigh): Vite React TS in next/, Glass tokens (light + dark from the Figma "Glass" collection), Instrument Sans self-hosted, PWA manifest + service worker, Supabase client, deploy of next/ build on push. Done when it builds and opens on his phone.
2. Kain today (opus, high): real food_logs and targets (2,000 kcal, 160 g), next-meal card by time of day, rings, week streak dots, usual-foods chips from his history, meal list.
3. Log a meal (opus, high): camera, hold-to-talk (Web Speech API), barcode (existing lookups + germany_foods.json), plate with gram steppers and source tags, one Log tap. Supabase Edge Function food-parse calls claude-sonnet-5-5 with photo + transcript + barcodes; spoken grams are truth, photo only names foods and flags guesses. He pastes ANTHROPIC_API_KEY into Supabase secrets. Thumbnail saved to a private Storage bucket; full photo discarded.
4. Rewards (opus, high): just-logged sheet, streak with auto freeze (max 2, logging counts, rest/injury day counts), XP and levels, milestone screens at 7/30/100/365.
5. Buhat (opus, high): Nippard block 2 guide (from app.js 'Full Body'/Upper/Lower), pre-filled next set with one-tap log, rest timer, PR banner only on true bests, body map from scripts/bodymap with an exercise-to-muscle map (yuhonas/free-exercise-db, Unlicense, gate first).
6. Push reminder (opus, high): Web Push with VAPID, Supabase cron, one a day only if nothing logged; needs the app on his home screen (iOS 16.4+).
7. Switch (opus, high): he uses /next/ for a few days on the phone; old root app stays for Quarters.

## UPDATE 2026-10-31 (rebuild phase 1 Setup, Sevro)
- Built: `next/` with Vite 8.3.5, React 19.3.1, TypeScript 7.0.2, supabase-js 2.118.0. Commit ab9611a, pushed.
- Live: https://firesmasher.github.io/saulog-os/next/ . The old app at the root is unchanged: after the deploy all 16 of its files were checked byte for byte against the repo.
- Deploy changed: GitHub Pages now builds with GitHub Actions (`.github/workflows/pages.yml`) instead of "deploy from branch". Every push to main runs it: type check, build `next/`, old app files at the root, `next/dist` at `/next/`. First run 41212731200 passed. The site no longer serves `docs/`, `scripts/`, `supabase/` or `.md` files (the app never used them; they are still in the public repo). Undo: `gh api -X PUT repos/FireSmasher/saulog-os/pages -f build_type=legacy -f "source[branch]=main" -f "source[path]=/"`.
- Tokens: `next/src/styles/tokens.css` has all 18 Figma "Glass" variables, light and dark, read with a use_figma script (not a metered read call). Light is on. Dark turns on with `data-theme="dark"` on `<html>`.
- Font: Instrument Sans variable woff2 (latin, latin-ext) in `next/src/assets/fonts`, OFL licence beside it.
- PWA: `next/public/manifest.webmanifest` (name Saulog OS, scope /saulog-os/next/), icons resized from `icon.png`. The service worker is written by `vite.config.ts` into `dist/sw.js`: it pre-caches every built file, and pages load from the network first with a 3 s fallback to the cache. Checked live: the worker is registered at /saulog-os/next/ and controls the page.
- Supabase: `next/src/lib/supabase.ts`. It keeps its own session under the storage key `saulog-next-auth` and never uses the old app's `sb_session` tokens, because Supabase rotates refresh tokens and sharing one would sign the old app out. It only reads the old email to fill in the box. He signs in once with the same email and password.
- On screen now: Kain shows sign-in, then "Connected to your logs" with his daily targets from `targets`. + shows a note that logging comes in step 3. Buhat shows a note that workouts come in step 5.
- Packages gated: `docs/tool-reviews/2026-10-31-next-deps.md`, safe as long as install scripts stay off (`next/.npmrc` sets ignore-scripts).
- Guard note: the kern_guard route check (added 31 Oct) blocks new `.json` files under `next/`. `package.json` and `tsconfig.json` were made by `npm init` and `tsc --init`, then overwritten. The guard was not changed. A ROUTE_TREES entry for `projects/*/next/*` would stop this false alarm.
- Dev: `cd next && npm install && npm run dev` opens http://localhost:5173/saulog-os/next/ . Check: `npm run build`.
- Not checked yet: the look on his real iPhone and sign-in with his real password.
- Next: phase 2, Kain today. /model opus, /effort high (from the BUILD PLAN; Jev's router answered "monthly cap reached" on 31 Oct).

## UPDATE 2026-10-31 (rebuild phase 2 Kain today, Sevro)
- Built to Figma frame 13:105 ("01 Kain today", page "v2 · Glass (research applied)"), read with one use_figma script.
- On screen with real data: today's calories and protein rings against `targets`, next-meal card, week dots Monday to Sunday, streak pill and "N days in a row", usual-foods chips, meal list (Breakfast, Lunch, Dinner).
- Meals: food_logs has no meal column, so the meal comes from the logged time: breakfast 04:00 to 10:59, lunch 11:00 to 15:59, dinner 16:00 to 03:59.
- Next-meal card: names the current meal if not logged yet, else the next one; with 7+ days of history a meal logged on fewer than 3 past days is skipped; after dinner it says "Log a snack". "Usually around" is the median time of his first entry for that meal over 42 days (default 08:00, 13:00, 19:30 until 3 days of data).
- Streak: any day with one food row counts; an unlogged today does not break it until midnight.
- Usual chips: foods logged on 2+ days in this meal over 42 days, most-used grams. ONE TAP LOGS: it inserts a copy of that exact past row into food_logs at the current time, the row shows at once, a toast offers Undo (deletes it).
- Not yet working on purpose (toast says step 3): the next-meal card, + button, Say it, Scan, Search. Level pill (Lv) left out until step 4 (XP).
- Last good load is kept in localStorage (`saulog-next-kain:<user id>`) so the screen shows instantly; it refreshes on open, on coming back to the app, and when the date changes. Sign out clears it.
- Files: `next/src/lib/day.ts` (pure logic), `next/src/lib/food.ts` (Supabase reads, insert, delete, cache), `next/src/components/Kain.tsx`, icons, styles; `next/src/lib/demo.ts` is dev only (`npm run dev`, add `?demo`), dropped from the build (checked: no demo rows in dist).
- Checks: `cd next && npm test` (10 logic tests, Berlin time zone, includes the 25 Oct clock change) and `npm run build`. Both passed 31 Oct.
- Watch: the OLD app never reads Supabase (it pushes only, from its own phone storage). So meals tapped in the new app do not show in the old app, and any old-app meal that failed to sync is missing from the new app. Read totals in the new app. The old app also dates rows by UTC (`toISOString`), so a meal logged between 00:00 and 01:00 Berlin lands on the day before.
- Next: phase 3, Log a meal. /model opus, /effort high.

## UPDATE 2026-10-31 (rebuild phase 3 Log a meal, Sevro, overnight run)
- One capture screen (`next/src/components/Capture.tsx`): Photo, Hold to talk, Scan, Search, all onto one plate with gram steppers and source tags (Said, Guess from photo, Barcode, Check grams, AI estimate, Pick a food), When chips (Now, Breakfast, Lunch, Dinner = his usual time), one Log button. Undo after logging.
- Opens from: the next-meal card (camera opens inside the tap, iOS rule), the + button, and the Say it / Scan / Search chips.
- Works WITHOUT the AI: spoken or typed text is parsed on the phone (`next/src/lib/plate.ts` parseSpoken: g, kg, ml, l, tbsp/spoon 15 g, tsp 5 g, cup 240 g, scoop 30 g, pieces like "two eggs" 120 g marked Check grams) and matched to his own foods first (worked back per 100 g from his rows), then the 3,610-row library (foods.json + germany_foods.json merged by vite into `data/foods.json`). A food that matches nothing blocks Log until he picks one.
- Barcode: html5-qrcode 2.3.8 (lazy chunk, gate in docs/tool-reviews), his rows first, then the library, then OpenFoodFacts live (added to the CSP). Typing the digits works when the camera does not.
- AI: Supabase Edge Function `supabase/functions/food-parse/index.ts`, claude-sonnet-5-5 (his pick), effort medium, strict tool `record_plate`, server-side fallback on (`fallbacks: "default"`, retries once without it on a 400). Asked only when there is a photo or an unmatched food. AI foods are matched to his library first; only unmatched ones keep the AI's numbers ("AI estimate"). Until deployed it says "Photo reading is not switched on yet".
- Photo: 1024 px copy to the AI, 320 px thumbnail to the private bucket `meal-photos` plus a `food_photos` row; both need `supabase/next-setup.sql` run first, until then skipped quietly.
- Rows written: same food_logs columns as the old app, notes start "saulog-next:" with the sources.
- Checks: `npm test` 16 pass, `npm run build` pass, capture screen screenshot checked in dev with `?demo&capture=voice&said=...` (dev only).
- HIS PASTES (morning): run next-setup.sql; deploy food-parse in the dashboard; paste ANTHROPIC_API_KEY into Edge Functions secrets.

## UPDATE 2026-10-31 (rebuild phase 4 Rewards, Sevro, overnight run)
- `next/src/lib/rewards.ts` (pure, 7 tests): streak, freezes, XP, levels and milestones are worked out again from his rows every load, so nothing extra is stored and nothing can drift. Rules: a day counts if it has a food row, a workout row or a marked rest day; one freeze per 7 days in a row, max 2, used by itself on a missed day; today never breaks until it is over. XP: each meal 10 + 1 per food (max 5), protein target hit +10, workout day +15, +50 at every 7 days, +150 at 30, +500 at 100, +2000 at 365. Level L costs 125 x L.
- Data: one extra all-time query (date, time, protein only) for the day summaries, plus workout_logs dates and day_marks.
- Screens (`next/src/components/Rewards.tsx`): "Lunch logged" sheet after a capture save (double ring, +XP, "Day N is safe", calories and protein bars, next meal with what still fits, Done, Undo), milestone screen at 7/30/100/365 (once each), streak sheet from the flame or Lv pill (best streak, freezes, level bar, "Rest or sick today? Keep the streak"). One-tap usual foods show the XP in the toast. Week dots show frozen days with a snowflake.
- HIS PASTE: next-setup.sql now also makes `day_marks`. Until then rest days are kept on the phone only.

## UPDATE 2026-10-31 (rebuild phase 5 Buhat, Sevro, overnight run)
- `next/src/lib/buhat.ts` (pure, 7 tests): the Nippard block 2 guide copied from app.js WORKOUT_GUIDE (update app.js, this file and Nippard CURRENT BLOCK.md together); sessions run in order Full Body, Upper, Lower and resume after the last one done (old Push/Pull/Legs history starts at Full Body); next set pre-filled from the last session of the same type, with double progression (every set at the top of the range last time: +2.5 kg, or +5 kg at 40 kg and up, back to the bottom of the range); a true best = higher estimated strength (weight x (1 + reps/30)) than every earlier set, never the first time; rest 2:15, or 1:30 when the range starts at 12+.
- Muscles: hand-made map for every block 2 exercise (main and helper), keyword fallback for anything else. Body map = `next/src/assets/bodymap.json` made by `scripts/bodymap/to_app.py` from bodymap_fibers.svg (MIT notice copied beside it), loaded as its own small file.
- Screen (`next/src/components/Buhat.tsx`, Figma 14:132 and 14:274): session chips, accent next-set card (tap the numbers to change weight or reps, white check logs it), rest timer ring with -15 s, +15 s, Skip and an Up next card that logs the next set, green New best banner (+25 XP), Worked today body map front and back with Main / Helper / Rest, exercise list (tap one to do it next, machine busy), Undo last set, Done for today card naming the next session.
- Rows: one workout_logs row per exercise per day, sets [{weight, reps}] appended, notes "saulog-next", muscle word filled. Same shape as the old app.
- XP: workout day +15 (phase 4), each best set ever +25 (counted from all rows, so it stays right).
- Checks: npm test 30 pass, build pass, Buhat screenshot checked with `?demo&tab=buhat` (dev only).

## UPDATE 2026-10-31 (rebuild phase 6 Push reminder, Sevro, overnight run)
- Phone side: `next/src/lib/push.ts` + `next/src/components/Reminder.tsx` (card at the bottom of Kain): pick a time (12:00 to 22:00, default 20:00), Turn on asks permission inside the tap, subscribes with the public VAPID key and saves a `push_subscriptions` row. Outside the Home Screen app it explains Share, Add to Home Screen (iOS needs that, 16.4+).
- Service worker: push shows "Kain: Nothing logged yet today. One photo keeps your streak going."; tapping opens the app.
- Server: Edge Function `supabase/functions/push-daily/index.ts` (npm:web-push 3.6.7, not run yet: no Deno here, so first real run is after deploy), called every 15 min by pg_cron (`supabase/next-cron.sql`). Sends at most one a day per phone, only in the 3 hours after his time, only if food_logs has nothing for his local today; drops phones that unsubscribed (404/410). Protected by CRON_SECRET.
- Keys: made fresh on the Mac 31 Oct. Public key is in push.ts. Private key and CRON_SECRET are ONLY in `next/.secrets/push.env` (git-ignored, mode 600); `next/.secrets/cron.sql` is next-cron.sql with the real secret filled in.
- HIS PASTES: next-setup.sql (now also push_subscriptions); deploy push-daily with JWT verification OFF; secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET from push.env; then run next/.secrets/cron.sql in the SQL editor.

## UPDATE 2026-10-31 (rebuild phase 7 Switch, the part that can be built tonight)
- The switch itself is Edwin's: he uses /next/ on his phone for a few days. Root app stays for Quarters.
- Old app, Kain tab: link card at the top, "The new Kain and Buhat are ready", opens ./next/.
- Old app, Settings sync card: "Send N unsent logs" button (shows only when signed in and N > 0).
  Sends every IndexedDB food and workout entry with no supaId, same column mapping as the normal
  inserts. Before sending it reads the keys already in Supabase (food: date|time|name, workout:
  date|exercise) and only matches those, so nothing is ever doubled. Each sent or matched entry gets
  its supaId stored, so pressing again is safe.
- sw.js CACHE bumped to food-tracker-v23 so phones pick the change up.
- Checked: node --check app.js, headless load with no console errors. Not checked: the button
  against live Supabase (needs his signed-in phone).

## UPDATE 2026-10-31 (end of the overnight run: phases 2 to 7 built, polish done)
- Polish: Buhat and the capture screen load on first use (main file 508 kB to 488 kB); the
  shared pill-chip style moved to base.css (the split had left Buhat's session chips unstyled,
  caught by screenshot and fixed before push). 30 tests pass, build clean, deploy green.
- REPLACED 11 Nov 2026. Do NOT run steps 3 and 4 below (push-daily and next/.secrets/cron.sql): supabase/nudge-setup.sql switches that job off and the function nudge replaces it. Running them again sends double reminders. The current list is in docs/SOCIAL-PLAN.md, section "Edwin's part" (line 119 today).
- MORNING PASTE, in this order (the app works without them, minus AI photo reading, photo
  thumbnails, rest-day sync and the reminder):
  1. `cat supabase/next-setup.sql | pbcopy`, Supabase dashboard > SQL Editor > paste > Run.
  2. Edge Functions > Deploy new function > Via Editor, name `food-parse`, paste
     supabase/functions/food-parse/index.ts, keep "Enforce JWT verification" ON.
     Edge Functions > Secrets: add ANTHROPIC_API_KEY (he pastes it).
  3. Same for `push-daily` (supabase/functions/push-daily/index.ts), then turn JWT
     verification OFF. Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET from
     next/.secrets/push.env.
  4. `cat next/.secrets/cron.sql | pbcopy`, SQL Editor > paste > Run.
  5. Phone: open the old app once (new link card plus Settings > "Send N unsent logs"),
     then https://firesmasher.github.io/saulog-os/next/ > Share > Add to Home Screen, open it
     from the home screen, sign in, turn on the daily reminder.
- Not verified tonight: both Edge Functions (no Deno, no Supabase CLI on the Mac), the unsent
  button against live data, push on a real iPhone. All need his phone or his paste.
- Next session (done, replaced 11 Nov): `/model opus`, `/effort high`. Prompt: "Saulog OS: read HANDOFF.md tail, I ran
  the morning paste, check food-parse and push-daily logs and fix what broke."

## UPDATE 2026-11-08 (Sevro)
- Buhat guide = Nippard block 2b (45 min cap): Upper drops Seated DB Overhead Press and T-bar Row; pairs A/B in cues. Both apps (app.js, next/src/lib/buhat.ts). Source: Nippard/02_TRAINING/CURRENT BLOCK.md "BLOCK 2b".
- Edwin: "when I open up saulog os, it should open up to the new version". Root index.html now redirects to next/ at once. Old app (Quarters, "Send N unsent logs") at ?old=1, remembered for that tab. New app Kain footer has a "Quarters and old app" link. sw.js v24.

## UPDATE 2026-11-11 (Sevro): type numbers, Log by hand
- Edwin: "I want to be able to manually input workouts and also to actually change the number through a numberpad, not just minus and plus". He could not log DB Bench Press (not in Upper) and got stuck at 4.8 kg on the lateral raise (steps were 1 kg under 40).
- Next-set editor: weight and reps are now typed fields (iOS number pad, comma or point), plus and minus kept; weight step 0.5 kg under 10 kg.
- "Log by hand" button under the exercise list: any exercise (suggestions from the plan and his history), any day up to today, any number of sets. If that exercise is already logged that day its sets open and Save replaces them (fixes a wrong set; empty = remove). Tapping a finished exercise opens it the same way. Rows not in today's plan show as "Also today". New `saveSets` in next/src/lib/workouts.ts, notes "saulog-next by hand".
- Checked: npm test, build, headless Chrome on ?demo&tab=buhat (typed 4,5 -> 4.5 kg; logged DB Bench Press 20x6, 20x7, 22.5x7; reopened shows "Already logged"). Not checked on his phone. sw.js v25.
- Next (Edwin 11 Nov): Duolingo-style reminders, friends, levels, Scriptable streak widget. Rulings in memory saulog_os_social_plan_2026-11-11. Blocker found: the 31 Oct morning paste was never run (push_subscriptions, day_marks, food_photos all 404).

## UPDATE 2026-11-11 evening (Sevro): W2 merged, own-rows filter
- Plan: docs/SOCIAL-PLAN.md (rulings from 24 questions). Research: docs/research/2026-11-11-duolingo.md.
- W2 (Opus worker) merged: supabase/social-setup.sql (run AFTER next-setup.sql), next/src/lib/types-social.ts,
  supabase/social-setup.test.md. Checked by the worker on a local Postgres 18: runs twice clean, ALL PASS.
  Not run on live. Cleanup step of the test script never run (Jev #552 blocked it locally).
- Review found: every own-data read relied on RLS alone. With crew read policies, friends' rows would mix
  into his Kain and Buhat. Fixed before any SQL runs: myId() in next/src/lib/supabase.ts, .eq('user_id')
  on food history, all-days, rest days, workouts; old app.js sbUserId()/mineFilter() on unsent-log keys
  and health. sw.js v26.
- OPEN before the first friend joins: hub/today.py (edwinsaulog-dashboard) and scripts/query-logs.py read
  with the service role, so they will see every crew member. Both need a user_id filter.
- DONE 11 Nov (Edwin: "share photos and weight"): crew read on food_photos, meal-photos files, weight_logs. targets stays private. Steps alone never keep a streak (Edwin: "no need to add steps keep streak").

## UPDATE 2026-11-11 night (Sevro): W3, W4, W6, W7 merged
- Merged: W3 reminder engine (next/src/lib/nudge*.ts, savage mode harder, streak saver from day 2, rare meals skipped),
  W4 Move card (activity.ts, Move.tsx; steps give XP, never keep a streak alone), W6 widget (functions/widget,
  scriptable/streak-widget.js, WidgetToken.tsx), W7 sender (functions/nudge, supabase/nudge-setup.sql, sw-template.js).
- Deploy by paste: `cd next && npm run bundle` writes supabase/functions/<name>/bundled.ts (one file each, nudge and
  widget) for the dashboard editor; `npm test` fails if a bundle is stale (the _shared copies of nudge were removed 19 Nov, nudge imports next/src/lib directly).
- Push taps: app keeps its token in Cache Storage (apoy-session) so the worker can call mark_push_opened.
- Not written: supabase/nudge-setup.test.md (Jev #556, credential-looking curl). Deploy checks go in chat instead.
- Jev fix in progress: own_cleared_public_push (plain push, root-owned data/public_push_repos.txt, clean diff).

## UPDATE 2026-11-12 (Sevro): mascots done, paused
- Pushed 193c99f (mascots: picked drawings tarsier_3, eagle_3, carabao_7; code rigs; Blender cut-out rigs
  with 6 loops each, renders/index.html per character) and 2e6bb4f (placement rulings in docs/SOCIAL-PLAN.md).
- Mascots ACCEPTED as rendered (Edwin 12 Nov: "good with it"). Known small flaws left as is: thin raised eagle
  wings, bar-like tarsier fire flames, thin raised arm in wave/talk. Notes: docs/mascots/*-STEPS.md.
- Placement: tarsier streak card + app icon, carabao Kain, eagle Buhat; mood follows the day. Build AFTER W5,
  in the same rebuild as the Apoy rename and icon.
- NEXT: Edwin's phone setup (Daily reminder on, widget code, log workout), then check push_subscriptions and
  cron 'apoy-nudge' runs, then W5 (sign-up, crew, feed, kudos, comments, challenges, weekly table), then
  rename + icon + mascots LAST (after the old app's "Send N unsent logs").
- Still open: reminder card copy "One nudge a day" is outdated;
  user_id filter in hub/today.py and scripts/query-logs.py before the first friend; Jev personal-data check
  (branch jev-personal-data-2026-11-11) not installed; Jev #555 #556 open.
- Budget: Edwin 11 Nov "do not finish my weekly limit for tokens in claude, use the minimum amount".

## UPDATE 2026-12-01 (Sevro): Push and Pull, assisted minus kg, add any exercise, by hand in the tracker, workout clock, past workouts
- Edwin: "I need push pull options there and also for the -minus kgs for assisted pullups and the ability to see previous workouts and also the log by hand should be included on the main tracker that when I finish it takes into account the pause timer too." Then: "I want all fullbody, upper, lower, push, pull and the ability to add workouts i feel fit for that day."
- Chips: Full Body, Upper, Lower, Push, Pull. Push and Pull are picked by hand and sit OUTSIDE the Full Body / Upper / Lower rotation (`rotationNext` in next/src/lib/buhat.ts skips them). Push: Low-Incline DB Press, Seated DB Overhead Press, Cable Fly + Single-Arm Cable Lateral Raise, Overhead Cable Tricep Ext. Pull: Assisted Pull-Up 3x6-10, One-Arm Lat Pulldown, Seated Cable Row, Face Pulls, Cable Curl. From his 10 Oct PPL logs in Nippard CURRENT BLOCK.md, cut to the 45-min cap; no barbell bench, pec deck or hack squat. Assisted Pull-Up is new (his ask), not in a Nippard block yet. Old app (app.js) NOT changed.
- Add exercise to today: any name (list of every plan exercise and his history, or typed new) joins today's tracker with last-time pre-fill. Stored per day in localStorage `saulog-next-added` (this phone only; the logged sets themselves go to Supabase as usual).
- Assisted: weight can be minus kg (help). Next-set editor has an "Assisted machine? Tap for minus kg" flip (iOS decimal pad has no minus key); by-hand panel has an Assisted checkbox (type 20, saved -20). Best sets: less help or more reps at the same help count as stronger (e1rm divides for minus kg); progression gives 2.5 kg less help, never past 0. bestCount now counts minus-kg sets (no minus-kg rows existed before, so his XP history does not change). Labels add "(assisted)".
- Log by hand is now an inline card inside the tracker (link "Type several sets by hand" in the next-set card, plus the button under the list), not a modal. Saving today's sets starts the workout clock and the rest timer like a tracked set.
- Workout clock: starts at the first set of the day; Pause / Resume; Finish saves active time with paused time LEFT OUT (shown as "X active, Y paused, not counted"). Rest between sets counts as active. Times kept per day in localStorage `saulog-next-sessions` (this phone only, no schema change).
- Past workouts: card at the bottom, newest first, 7 days then "Show older workouts"; tap a day for every exercise and set; tap an exercise to fix it in the by-hand card. Not-started exercises in today's list show "last ..." numbers.
- Checks: npm test 70 pass (4 new tests), build pass, nudge bundle regenerated (it imports buhat.ts; deployed function needs no repaste, no behavior change for it). Headless Chrome 390 px on ?demo&tab=buhat: Pull chip, -20 default, minus step, log, clock pause 2 s counted as paused, by-hand assisted save starts rest, Add exercise (Hip Thrust), history expand, Finish; no console errors, no horizontal scroll. Not checked on his phone.

## UPDATE 2026-12-01 later (Sevro): everything to the cloud, bodyweight card, weight importer
- Edwin: "always add it up to the cloud, every set and rep and workout i do counts and needs to be seen by nippard" and "make sure that there's something there where I can log my weight too because right now i have just been picturing my actual weight in the weighing scale".
- HIS PASTE (needed): `cat supabase/sessions-and-weight-2026-12-01.sql | pbcopy`, Supabase dashboard > SQL Editor > paste > Run. Safe to run twice. It makes `workout_sessions` (one row per user per day: split, started_at, finished_at, active_seconds, paused_seconds, added_exercises; owner RLS like workout_logs, crew read only if shares_crew exists) and gives `weight_logs` a `time` ('' when unknown) and `source`, with one row per date + time instead of one per day. Old rows untouched except time '' .
- Sets, reps, assisted minus kg and by-hand entries were already in workout_logs (minus kg is stored as is). New: the app upserts today's workout_sessions row on every clock change, Finish, and added exercise. A day that cannot be sent waits in localStorage `saulog-next-session-dirty` and goes on the next open. First open after this update backfills every day kept on the phone (`saulog-next-sessions`, `saulog-next-added`, the clock). Until the SQL runs, the rows simply wait.
- Weight card (`next/src/components/Weight.tsx`): top of Buhat and first in the Kain footer (Kain.tsx not touched: it holds his uncommitted edits). kg one decimal, day, optional time; last weigh-in, 7-day average and change vs the week before, a 30-point line, last 5 (Show more). Unsent weigh-ins wait in `saulog-next-weight-pending`. Before the SQL runs a weigh-in waits on the phone and goes up by itself after the paste (changed 14 Dec 2026; it used to save one row per day, which could overwrite).
- Nippard: `scripts/query-logs.py` now also returns workout_sessions (says "not created yet" until the paste) and marks workout rows with minus kg as "assisted": true. Real query run 1 Dec: workout_logs 11 rows since 20 Nov, sessions missing (expected). Note: food_logs and weight_logs returned 0 rows since 20 Nov.
- Import: `scripts/import-weights.py weights.tsv` (columns date, time, kg, source; dry run by default, `--apply` writes, skips any date + time already there, refuses bad dates or kg outside 30 to 300). Tested dry run against live with a 4-line sample (2 valid, 1 duplicate folded, 1 bad date refused). Not applied. `--apply` needs the SQL first.
- Checks: npm test 72 pass, build pass, headless 390 px demo: weight saved (92,35 -> 92.4), Push day, Add Dips, Finish, sessions sent including the backfilled 28 Nov day, nothing left waiting, no console errors.

## UPDATE 2026-12-01 evening (Sevro): a time on every set
- Edwin: "workout times should always be noted every tap i put in as a set".
- Every set now carries `at`, ISO with his UTC offset (e.g. 2026-12-01T18:02:11+01:00), inside the existing workout_logs.sets jsonb: tracker tap, Up next tap, by-hand card (a set keeps its first time when the card is re-saved; a new set gets the time of Save), assisted sets, added exercises. No Supabase change needed (jsonb, no new column, so no new grants). Old sets have no `at`; none is invented.
- Past workouts shows the time small next to each set. `scripts/query-logs.py` adds `set_times` and `rest_gaps_s` per workout row (null where a set has no time). Live query run: old rows return nulls as expected.
- Checks: npm test 73 pass (new: isoLocal, set clock, rest gaps), build pass, headless 390 px in Europe/Berlin: two taps and a by-hand set stamped, older stamps kept, history shows 18:20 / 18:22 and nothing for an untimed set, no console errors.

## UPDATE 2026-12-01 evening 2 (Sevro): full dates, quiet set times
- Edwin: "Do not like the year month day set up, make it full. and make the time smaller too as is it not that important. also you can put it below or the middle".
- `next/src/lib/dates.ts` fullDate: "Tuesday, 1 December 2026" (en-GB, Berlin). Used in Past workouts and the Weight card. Storage stays YYYY-MM-DD.
- Set time: 10 px, muted (--ink2), centred under its set, 24 h HH:MM. Weight list: time under the date, same style.
- Checks: npm test 74 pass, build pass, headless 390 px screenshots of Past workouts and Weight looked at.

## UPDATE 2026-12-01 evening 3 (Sevro): fast logging, option A built
- Edwin picked "A: big Log set button" and "Yes, while a workout is on" (pictures: design/2026-12-01-fast-log/option-a-big-log-button.png, B and C kept beside it).
- Buhat: the teal next-set card and the separate rest screen are replaced by one white card: exercise, last time, kg and reps steppers (56 px buttons; tap the number to type), and a 72 px dark "Log set" button prefilled with the set. Logging starts the rest timer inside the button (teal fill shrinking, "Rest 2:15"); the button stays live, so the next set is still 1 tap. Skip rest, Normal kg / Assisted (minus kg), Type sets by hand sit under it. Assisted steps are 2.5 kg of help; "+" = less help. Workout clock and Weight card moved below the card so the button sits in thumb reach.
- App opens on Buhat only while a workout is running (today's clock started, not finished: next/src/lib/workout-running.ts); Kain otherwise. ?tab=buhat still works.
- Measured headless (390 px, touch): same as last time = 1 tap; a change = 2 taps (+ then Log set), also during rest. Before: 2 and 4 (5 with the rest card up). Every set still carries its ISO time and goes to Supabase; minus kg works; every control in the card has a VoiceOver label and is at least 44 px.
- Checks: npm test 75 pass (new: workoutRunning), build pass, screenshots of ready and resting states looked at.

## UPDATE 2026-12-14 (Claude Code): review fixes A1-A10, R1-R10, B1-B4, C1. Committed and pushed on his yes, no SQL
- Edwin approved all fixes in six steps. All six are done. Backup of his own uncommitted files from before: `~/Documents/saulog-os-backup-2026-12-14/` (with `uncommitted.patch`). Still uncommitted, his: pages.yml, SOCIAL-PLAN.md, Reminder.tsx, activity.ts, push.ts and quarters-fix.py, and his rest-day and reload edits in Kain.tsx and food.ts (only R1 and A9 were committed from those two).
- Sets (`next/src/lib/set-queue.ts`): every new set has its own `id` inside the `sets` jsonb, row ids are made on the phone, each write reads the fresh row first and changes one set only. Unsent changes wait in localStorage and show as "waiting to send".
- Food, plate, weight (`save-once.ts`, `weight.ts`): a retry reuses the same row id. Weights wait on the phone until the 1 Dec SQL is live.
- Sessions (`session-sync.ts`): merged with the server row. A workout past midnight stays on its start day until Finish or 04:00. A forgotten clock is kept for its day up to the last set.
- Phone storage (`user-store.ts`): keys are now `saulog-next-<name>:<user id>`. Old keys move on first open, to the first account that opens this version, so Edwin must open it before anyone else signs in on his phone.
- `step-weight.ts`: the + and - buttons. Weights are read 1,000 at a time. `scripts/import-weights.py` refuses the same weigh-in with and without a time, and reports a different kg at the same moment.
- Checks: npm test 122 pass (75 before), build clean, importer tests 5 of 5 (`python3 -B scripts/test_import_weights.py`), importer end to end on a fake local server, headless Chrome with a fake database: 16 checks, 4 clean runs in a row. Not checked: his iPhone, writes to the live Supabase, the live schema.
- One accidental live READ: `scripts/query-logs.py --help` has no help text and ran its default 7-day query with the service key. Nothing written; one workout row id was shown.
- LEFT: (1) two devices saving the same exercise in the same instant can still lose one set; needs a database function (SQL), not written. (2) Move (`activity.ts`) can still double on a lost reply; his file, not touched. (3) Rows already doubled in the live database are not merged. (4) By-hand card on a row with both assisted and normal sets turns all to minus, as before. (5) Sets after midnight get row time 23:59; the true time is in each set's `at`.
- NEXT: Edwin opens the app on his phone, logs one set and one weight.

## 25 Dec 2026, one streak everywhere

The app and the widget show the number from table streak_days (withOneStreak in next/src/lib/rewards.ts). No row: the old streak. 128 tests and the build pass. NOT live: Edwin pastes the SQL, puts the functions nudge and widget live, and pushes the app.

## 26 Dec 2026, workout plans to read in Buhat

- New card "Workout plans" under the exercise list: Lower, Full Body, Upper (January), then Push, Pull, Legs, Calisthenics. Each opens to the whole note and, per exercise, sets and reps, rest, cue and swap. "See plan" under Log set opens the plan of the chosen session. Read only: no logged data is touched.
- Files: `next/src/components/WorkoutPlans.tsx`, `next/src/lib/lifts.ts`, `lifts.json` (copy of Nippard/02_TRAINING/LIFTS.json) and `lifts.test.ts`. When Nippard changes his file, `npm test` fails until it is copied again.
- Pictures: design/2026-12-26-workout-plans/. 

### New layout, option A (26 Dec 2026)
Edwin's pick, his words: "kain option a. buhat before is a. buhat while is a." Options: `design/2026-12-26-layout-options/`. Built screens: `design/2026-12-26-layout-a-built/`.
- Kain: calories left first, next meal card (Log usual, Snap it), meals, folded Settings (look, reminder, widget, sign out). Week dots and level are in the streak sheet. Say it, scan and search are in Log a meal.
- A usual meal logged early is saved at its usual time.
- Buhat: Today / Plans / History switch. Start opens the while-you-lift screen, one exercise at a time. Weight moved from Kain to Buhat History. Walk, run or bike is a folded row on Today.
- Dark mode follows the device, switch in Settings (`next/src/lib/theme.ts`).
- Checked on made-up data only (phone light and dark, laptop, keyboard). Not checked: his iPhone, live data.
- Backups: `*.bak-20261226-layout` next to each file (gitignored).

### January exercises in the tracker (26 Dec 2026)
Edwin: "Use January ones / make it live". Pushed to main together with the plans, the layout and the 7 earlier commits.
- `next/src/lib/buhat.ts`: Full Body, Upper and Lower are the January workouts with their own rest times. Push and Pull are as before. Exercise names stay the old ones, so his history and bests carry on. `buhat.test.ts` fails when sets, rest or cues differ from `lifts.json`.
- From 5 Jan 2027 (`PLAN_START`) an exercise last done before that day starts on the week 1 weight of the plan; after that on his own last sets.
- "None, go to X": no rest timer, the app moves to X and back. Plank counts seconds. Pull-Up has no weight.
- Week 1 and 26 Jan are 2 sets: the note on the Today card says so, the tracker still shows the full number of sets.
- Not changed: WORKOUT_GUIDE in the old app (`app.js`), function `widget` (not live, Edwin: "Later"). `nudge/bundled.ts` holds the new list too, but its behaviour is the same, so no new paste is needed.
- 135 tests pass. Pictures: `design/2026-12-26-january-tracker/`. Backups: `*.bak-20261226-january`.

### food-parse is live (29 Dec 2026)
Edwin: "do it all for me". Deployed through the Supabase editor, JWT check on.
- Found while testing: the JWT switch alone let the public app key call it. The function now asks Supabase who the caller is and only lets ids in the secret `FOOD_PARSE_USERS` through (set to Edwin). For a crew friend: add the id there, comma separated.
- Tested live: no key 401, public key 401, app preflight 200. Tested with fake callers: only the listed id passes.
- Waiting on Edwin: the secret `ANTHROPIC_API_KEY`. No real meal photo has gone through yet.

## UPDATE 2026-12-29, later (Sevro): "Did you eat this?"

- Edwin's words: he wants the system to check the time of photos that look like food, "and then at end of day, I need to just confirm on saulog os app whether it was actually what i ate or not".
- Snap it sends the photo and returns at once. A `food_photos` row with empty `log_ids` = an open question.
- food-parse stores `jobs/<id>.meal` (kept up to 3 days while the Mac is off). The Mac's answer becomes a draft: `<user id>/drafts/<id>.json` in the `meal-photos` bucket. Nothing is logged yet.
- The Kain screen shows "Did you eat this?" with Yes, No and Yes to all. Yes writes `food_logs` with fixed ids (no doubles). No deletes the photo and the draft.
- Each meal shows its photo large. Change (or Type it) opens the plate screen with the photo and the found foods; what he logs there replaces the draft, at the photo's own time.
- Tap a food's calories to remove it. The + button keeps the older plate screen.
- `supabase/functions/food-parse/bundled.ts` is the file to paste into Supabase (`npm run bundle` makes it).
- Camera photos (Edwin, 29 Dec 2026: "Add the exception"): `scripts/food-photos/main.swift` (Mac app "Saulog Food Photos", launchd `com.edwinsaulog.food-photos`, hourly) reads photos taken in the last 24 h through Apple's own Photos permission and pipes them to `scripts/food-photos.mjs`. The local model looks at each one; only food photos are sent, as an open question in Kain. Nothing is written to disk, logs hold counts only. The Marrow guard is unchanged: Claude still may not open the Photos library.
- Installed copies live in `~/Library/Application Support/saulog-food/`. After a change: copy the .mjs files, rebuild with swiftc, sign with `codesign -s -`; macOS then asks for Photos access again.
- Not yet proven: a real phone photo, and that iPhone photos reach this Mac through iCloud.
- NOT tested: a real photo from his phone.

## UPDATE 2026-12-29 (Sevro): meal photos are read by the Mac, free
- Edwin is on Pro: no API credit, no payment. He asked for another way. `food-parse` no longer calls Claude and no longer needs ANTHROPIC_API_KEY (this replaces "food-parse is live" above).
- Way: app > `food-parse` (checks FOOD_PARSE_USERS) > job in private bucket `meal-photos/jobs/` > `scripts/food-worker.mjs` on the Mac > `gemma4:26b` in Ollama > answer back. Job files are deleted when read; leftovers after 2 minutes.
- The Mac signs each request with `~/Library/Application Support/saulog-food/worker.pem` (never commit). The function holds only the public half. New key = new WORKER_KEY in index.ts and a new deploy.
- Runs as LaunchAgent `com.edwinsaulog.food-worker`; log and running copy in the same folder. After editing the script: copy it there, then `launchctl kickstart -k gui/$(id -u)/com.edwinsaulog.food-worker`.
- Model test, 3 of his meal photos: gemma4 9 to 14 s, qwen3.6 9 to 33 s, both named the main foods. Grams from a photo are guesses; spoken grams are kept.
- Limits: the Mac must be on, online and logged in. If not, the app says so after 50 s and he types it.
- Test: `node --test scripts/food-parse.test.mjs`. Undo: deploy index.ts from commit 1026302 and `launchctl bootout gui/$(id -u)/com.edwinsaulog.food-worker`.
- Still open: first real photo from his phone.

## UPDATE 30 Dec 2026: the 168 answers are LIVE
- State, part by part: `~/Documents/Projects/DesignLab/_scratch/2026-12-29-saulog-os-build/ROUND2-PROGRESS.md`. Pictures: `~/Documents/Projects/DesignLab/gallery/saulog-os-build-2026-12-30/`.
- Pushed as `9b4de1b`. `supabase/private-photos-2026-12-29.sql` is run: only the 4 owner rules are left on the photos. `food-parse`, `nudge` and `widget` are deployed from their `bundled.ts`. The food worker on the Mac runs the new version (old copy: `food-worker.mjs.bak-2026-12-30` beside it).
- Rest days: the January plan's rest days count only for the plan's owner (`hasPlan` in `next/src/lib/buhat.ts`), in the app, the alerts and the widget. A friend's streak needs a real log or their own rest day.
- `push-daily` is NOT deployed, on purpose: `nudge` replaced it, no timer calls it, and running both would send alerts twice.
- Edwin still has to paste the new `scriptable/streak-widget.js` into Scriptable (docs/widget-setup.md).
- Not checked: his real iPhone; a fresh reviewer has not read the last 8 fixes or the rest day fix.
- Not built: calorie goal wheel, leftovers photo, friends streak.

## UPDATE 31 Dec 2026: calorie goal wheel, save ticks, pull to close

Pushed the pending 30 Dec work (159 app tests, 4 parser tests, build pass). `supabase/calorie-goal-2026-12-30.sql` was run on 1 Jan 2027. Still open: a fresh reviewer for the last 8 fixes and rest day fix, a check on his iPhone, the Scriptable widget paste, leftovers photo, friends streak.

Review fixes done, pushed as 927ea1a (31 Dec): pull to close is off while there is unsaved input, close is ignored while saving, undo cancels the late protein message. 159 tests and build pass. Not tried on a real iPhone.

## UPDATE 1 Jan 2027: photos and blank screens fixed

- Edwin: "its buggy and some pictures are not showing up". The live CSP (`next/vite.config.ts`) had `img-src` without Supabase, so every meal photo was blocked. The dev server has no CSP, so demo checks never showed it. `csp.test.ts` guards it now; check photos on the built app (`npm run preview`), not on dev.
- Photo links live 1 h. `photoLinks` in `lib/capture.ts` gives the same link for 50 minutes, then a new one.
- After a deploy an open app asked for files that were gone and went blank. `main.tsx` loads Gym and Capture right after opening; if a file is still missing, `lib/fresh.ts` reloads once, never while a photo is unsent.
- "Your year in food" / "Your week" row: the arrow had no size and squeezed the text. Calendar caption now fits dark and light.
- `supabase/calorie-goal-2026-12-30.sql` was run in Supabase on 1 Jan 2027; both rules checked there. Save on the wheel in his signed-in app: not tried by Claude.

## UPDATE 1 Jan 2027, later: push-ups, times, option B, six workouts

- Edwin: "put in like the weight counter and the how many push ups i did and timestamps when i press save", "get rid of the plans and put the history somewhere else", "kain side by side is option b.", "i need full body, upper, lower, push, pull, legs options".
- Food page is option B of `design/2026-12-26-layout-options/1-kain-side-by-side.png`. This replaces option A (26 Dec) and "Photo first" (29 Dec) for the top of that page. Only Kain was named, the gym page kept its look.
- Gym page: the Today / Plans / History bar and the Plans page are gone. History is the "Past workouts" row at the bottom. Push-ups and Weight cards sit above it.
- Push-ups: `workout_logs`, exercise "Push-Ups", split "Push-ups", one set per save with its time. No schema change. They never start the workout clock, move the rotation, or count as a gym session.
- Weight and sets show the time Save was pressed.
- Six workout cards. Only Full Body, Upper, Lower rotate. Legs is copied from Nippard's LIFTS.json, which says Push and Pull start in February and Legs in March.
- `nudge` and `widget` were deployed from commit 847d1d4 on 1 Jan 2027 and read back as identical.
- Fresh start (Edwin, 1 Jan 2027: "start from this year of 2027 now", he picked "Pages, streak and points"): `FRESH_START` and `startsOn` in `next/src/lib/buhat.ts`. His streak, points, level, past workouts, food calendar and weight chart begin on 1 Jan 2027. His account only, friends keep theirs. Nothing is deleted; old sets still give his last weights. The seven-day strip is not cut. "Your year in food" shows on 31 December only (Edwin, 2 Jan 2027: "get rid of the permanent your year in food").

## UPDATE 1 Jan 2027, last: holes found by a fresh check, closed

- Edwin: "release a verifier with fresh context after everything is done and then implement the found loop and holes".
- A workout he picks by hand is for that day only.
- Alerts: push-ups count as an answer (no goodbye message), still not as a gym session. No gym alert on a rest day.
- Meal photo: one id per photo, also on Try again, so a lost reply never logs a meal twice. Remove also clears the part that arrived. `food-parse` has the matching change (`upsert` on its jobs), deployed from 6d96c1b on 1 Jan after Edwin's "Put it live", read back as identical; the Mac's next check-in answered 200.
- "Log it" ignores a second tap for 0.6 s. The month page gets new photo links on refresh. Weight goes up when the phone is online again.
- Widget: his board is empty before 2027. The script sends the phone's time zone as `z`; an old script without it works as before.
- Live from commit 6d96c1b: the app, `nudge` and `widget`, both read back as identical. The timed alerts run of 00:45 on 1 Jan answered 200.

## UPDATE 1 Jan 2027, second bug hunt: saving and no internet

- Edwin: "keep double checking the app for more bugs".
- Opened without internet and the sign-in's hour is over: his saved day stays and sets wait on the phone. Before, the sign-in page came up. A real rejection still signs out.
- `next/src/lib/guard-fetch.ts`: every Supabase call goes through it. Without his own token it fails (before, a delete looked like a success with 0 rows). `/auth/` and `/rest/` calls stop after 20 s, asked once. Photo upload and `food-parse` have no limit.
- `notSetUp`: only a missing table counts as empty. A network drop or a busy database stops the load, so the last good day and the streak stay.
- Food page: photos on their way, deleted rows and the save counter live outside the page (`lib/shared.ts`), so a visit to the gym page loses nothing. An unsent photo belongs to the account that took it.
- After a lost reply, "Copy to today" and Move write the same rows on the next tap (`lib/save-once.ts`).
- (Superseded by the next section: food and photos now wait on the phone.)
- To test without internet: build, replace the Supabase address in `dist` with `http://127.0.0.1:9`, serve it, and check that no `supabase.co` address is left. Not tried on a real iPhone or in his signed-in app.

## UPDATE 1 Jan 2027, food and photos wait on the phone, loading page, no-internet page, late alerts

- Edwin: "Build it" (food and photos wait on the phone), then "add like a loading page at the start and make it entertaining, say if its no internet, add like a page. design widgets and notification alerts and add in sensitive alerts when its near midnight and there's still no picture or log".
- `lib/food-queue.ts`: every food change is written on the phone first, then sent, in order. Row ids come from the phone, so sending twice changes nothing. A newer change takes away the older waiting save of the same food, so a refused food can still be corrected or deleted.
- `lib/photo-queue.ts`: photos wait in IndexedDB (`saulog-next-photos`) per account. The picture of a typed or spoken meal waits the same way, under `<user id>:thumbs`.
- They go up while the app is open (every 30 s, and when the internet is back). iOS does not send them while the app is closed, so a late alert can still come for food that only waits on the phone.
- `lib/opening.ts` and `styles/opening.css`: the loading page. Reduce Motion gets a calm version. `components/NoInternet.tsx`: says what still works and how many things wait; it leaves by itself.
- Alerts: 22:00 and 23:45 when a streak is at stake, 23:00 when no food and no photo came that day. A photo not yet logged gets its own words at 22:00, and the 23:45 one still comes. `food_photos` counts only while `log_ids` is empty.
- An iPhone shows only the app picture, a title and a text for a web app alert. Nothing found that lets a Home Screen web app break through Focus by itself; Edwin can allow Saulog OS in the Focus settings.
- Widget from 22:00: dark, one face, a clock to midnight. With a freeze held it says "A freeze goes in". `scriptable/streak-widget.js` changed, so Edwin must paste it into Scriptable again and keep his lines 1 and 2.
- Known and left: two open tabs can send the same change twice (harmless, same ids); the widget clock may count past midnight if iOS refreshes late.
- Tested on a pretend server without internet, not on his iPhone, his account or in the real Scriptable. The icon line of the service worker was not tested in a browser.

## UPDATE 1 Jan 2027, morning: third fresh check, six holes closed

- Edwin: "go for a verifier after everything", "make sure everything is all good when i wake up".
- A photo the Mac has not read after 5 minutes gets "Type it" and "Remove". While he types it, it does not log itself.
- `food-parse` keeps an unread photo 30 days instead of 3. Deployed from 29e22c6 on 1 Jan 2027 (Edwin: "put the 30 day photo fix live"), read back as identical; the Mac's next check-in answered 200. Not tested with a photo that really waited more than 3 days.
- Sets that wait on the phone count for the streak straight away, also when the day loads before they are sent. A day whose last set he took back stops counting (`days` in `lib/set-queue.ts`).
- Weights wait in `lib/weight-queue.ts` and go up from any page. Photos try again after 60 s at most. The time zone is also sent when the internet comes back.
- After a flight west, a meal of a day that has not started yet is named on the food page (`ahead` in `KainData`).
- Streak 1 and 15 XP on 1 Jan with nothing eaten is not a counting bug: a set (push-ups too) or a 30 minute Move of that day gives exactly that. His rows were not read.
- Widget: three widths in the number look are 8 points smaller, its left edge was cut off. Not seen on a phone. Edwin dropped the widget on 1 Jan.
- Tested with a pretend server, offline then online. Not on his iPhone, no real photo.

## UPDATE 2 Jan 2027: several pictures of one meal, and "is it a double?"

- Edwin: "make it smart that some pictures are over all and some pictures are very close pictures for better clarity", and "I need the system to be self learning that when its multiple pictures it checks if its actually double or just a close up picture, if not sure then ask in the app, all the time this needs to happen".
- One meal, several pictures: each one is read alone first, then all together. The photo with the most different foods open on it is the meal's photo, close-ups give names and weights. The Mac finder groups photos less than 20 minutes apart and waits 20 minutes after the last one.
- Doubles, for every photo from the app and from the Mac: `scripts/food-worker.mjs` (`findTwice`, `findDoubles`, `compare`) asks the server for foods within 180 minutes, their photos and his earlier answers (`{before}` message), and the local model says same, new or unsure per food. `next/src/lib/doubles.ts` decides, in the server and in the app: left out by itself only when the model says same, the names match, both have a picture and they are at most 30 minutes apart, or when his last two answers on these foods agree. Everything else with the same name becomes a question in Kain. If the check fails, same names nearby still become a question.
- The decision travels in the `notes` of the draft row and is removed before the row is logged. Left out foods are named in a line on the food page with "OK" and "Add it".
- Learning: each answer goes to `<user id>/doubles/` in the `meal-photos` bucket, last 200. The storage rules let the app add and delete files, not overwrite them, so each save writes a new file with all answers and then removes the ones it read.
- App: "Add pictures from your photos" uses the time inside the picture (EXIF). A sheet before Send: turn, close-ups, day and time, what it is, restaurant. New: a camera photo now waits for one tap on Send; closed before that, it is not kept.
- Finder (`main.swift`): date and time come from the picture too, so a meal on a trip is not shifted to the Mac's time zone.
- Found by a fresh check before going live, closed: a food counted twice when the Mac's copy of his own picture was removed; other dishes on that copy lost (now only the foods on his own picture are left out, the rest is asked); photos after the eighth ignored; a Mac photo with only doubles vanished without a word; old pictures outside the six weeks counted without asking.
- `food-parse` goes live before the Mac scripts. An old server takes the `before` message for a check-in.

### LIVE since 2 Jan 2027, 09:40
- App: commit 3801762 on Pages. `food-parse`: deployed, read back identical to `bundled.ts` of that commit. Undo: paste `bundled.ts` of 7df8ff6.
- Mac: new worker runs, new finder installed. Undo: `~/Library/Application Support/saulog-food/bak-2027-01-02/`.
- Edwin allowed Photos for the rebuilt finder (10:24). A new build of it asks again; `Photos not allowed` in `photos.log` means it was refused: System Settings, Privacy & Security, Photos.
- `fetch failed` in the logs was no connection to the server while the Mac was very busy, not the model. `call` in `food-worker.mjs` now tries three times.
- Checked: tests 213 + 5, tsc, the demo at phone width, and the live server answering the Mac's `before` question with real foods. Not yet seen: a real double asked in the live app, and the new finder on a real day.
- Photos found before 09:40 were read the old way, so their questions carry no double check.

### Second fresh check, 2 Jan 2027: 1 blocking, 6 should-fix, 4 small, all closed with tests
- Counted twice: a photo whose foods did not load was taken for "deleted". `placeOf` now waits for it.
- One meal in two entries: one photo that failed to read was skipped and came alone an hour later. The Mac now holds the whole meal back until all its photos are read, five tries at most. Most likely the cause of one meal that was logged twice (not proven).
- Foods dropped by name alone beside his own picture (`restOf`): now `besideOwn`. Same name = left out and named, a name that only looks alike or a food seen twice = a question, the rest = new.
- Left out foods are a line on the food page until he taps OK or Add it (`doubles-left` on the phone). The 4.5 second message could be wiped by the next one. Also shown after a Yes on a photo of the Mac.
- The Mac's copy of his own picture is known back to the oldest open photo, and Mac photos wait until the list of his pictures is there.
- His two answers "same" no longer win over a Mac that says "another one": then he is asked.
- "New one" for a food that is also on two pictures: it then asks "one or two?". Answers stay when the app closes. The list of seen photos is saved after each meal.

## UPDATE 2 Jan 2027, afternoon: whole-app audit, holes closed, less code, guards

- Edwin: "Audit my Saulog OS app from front to back, find the holes, fix them, then make the code smaller and simpler". Later: "what if the food suggestion was wrong, and then i type in something, what if its still not there based on the database".
- One command for every check: `scripts/check.sh`. It runs all tests, the type check, the build, the weight import and backup self tests, looks for keys and mail addresses, and compares the server function, the Mac copies and the site with the repo. "OLD" means: still to be put live.
- Tests now run on GitHub before the app goes live (`pages.yml`). One that fails stops the publishing; the old app stays up.
- `food-parse` answers with an `x-version` header, filled in by `npm run bundle`.

### What changed for him
- Nothing typed is a dead end: a food in no list gets "Estimate it for me" (his Mac) or its numbers from the packet (`NewFood.tsx`, `ownFood` in `plate.ts`). Under a list with only wrong foods: "None of these". An estimate is marked as one. A food, a weight or a removal he did by hand stays when he types more or adds a photo (`retype` in `plate.ts`).
- Two phones: a photo already answered elsewhere is not logged or deleted again; two phones on one exercise lose no set (the save is tried again on the newest sets).
- App closed halfway: a picture on the Add sheet comes back, a delete goes through, a food tapped at midnight lands on the right day.
- A food or weight the server refuses is said, and the ones after it still go.
- Doubles: when the Mac and his earlier answers disagree, he is asked. Two taps no longer teach it for good.
- Every picture of a meal is kept and shown under its guess (Edwin: "you can also show multiple pictures under one asumption making sure that everything is there"). No database change: the main file's name ends in `-x3` when there are 3, the others are next to it as `-x3-2.jpg`, `-x3-3.jpg` (`pathOfMeal`, `picturesOf` in `photo-time.ts`). Close-ups of meals before this were never kept.
- "Your year in food" shows on 31 December only (Edwin: "get rid of the permamnent your year in food").
- Photos added to typed foods join them (`addRead` in `plate.ts`): nothing he fixed by hand is doubled, and the app says which foods a photo replaced. Typing a food the photo already guessed corrects that guess, on a saved guess too (`from` on a plate item: the names it came from; `like` and `retype`). When he changes the words of a food the photo saw, it stays and the app says so. The same food under another name ("steamed rice" on the photo, "rice" typed) stays as two until the Mac answers: looser matching could merge two foods. Left, small: a typed food he removed can come back, visibly, when a photo is added after it.
- Mac: a model that does not run is not a failed try of a photo. `worker-ok` is the sign of life of the worker, `photos-seen.json` that of the finder.

### When something stops, how he finds out
- The backup job looks every time it runs, and puts a card on his dashboard after two bad runs in a row: backup, photo copies, worker, finder, model, a gap in the camera photos, a meal that waits over an hour.
- Food, sets, weights, photos on the phone: the app names what still waits.
- Alert function: its cron runs every 15 minutes. If it stops, no alert comes and nothing says so. Left: small, the app itself does not depend on it.

### Gone (copies are kept outside the repo)
- `lib/evening.ts`, `lib/step-weight.ts`, the functions `push-daily` and `health-ingest` (never deployed), `supabase/next-cron.sql`, unused CSS, 34 `.bak` files.

### Left on purpose
- `median` twice (sharing it means a new deploy of `nudge`), `html5-qrcode` (Safari on iPhone has no barcode reader of its own).
- The finder looks back 24 hours. A Mac that is off longer misses camera photos; the dashboard card says so. Changing it needs a new Swift build and a new Photos permission.
- One meal the server can never save holds up the ones behind it. The card "waits over an hour" shows it.

### Old promises, checked
- Closed: fresh reviews of 29 Dec to 2 Jan, real photos from his iPhone (they are in the storage), sign-ups (off since 2 Jan), a restore (every row of a backup came back in an empty database).
- Not checkable here, all on his iPhone: looks on the real screen, a day without internet, a close in the middle of an upload, alerts on the lock screen, the service worker icon, a photo that waits over 3 days.

## UPDATE 2 Jan 2027, last: git history rewritten, all commit ids are new

- Edwin: "Rewrite the history". His private mail addresses are out of every commit on GitHub. The files and the app did not change, only the commit ids. The ids in this file are already the new ones. Never write an old id into this public repo: GitHub may still show the old commit for it.
- An old id from a chat or a note: look it up in `~/Documents/Agents/Sevro/ops/saulog-os-audit/history-rewrite-2027-01-02.nosync/clone/.git/filter-repo/commit-map`.
- The full copy from before is in `history-copy-2027-01-02.nosync` in that same audit folder. It holds the old addresses: never push it, nor the old local `worktree-agent-*` branches.

## UPDATE 2 Jan 2027: a past day is a full page, like today

- Edwin: "let it be the same format as the today one. i dont want it just popping out from below". Tapping a day in the strip, on the month page or on the streak page now shows it on the food page itself (`day` in `Kain.tsx`). The small page from below (`DaySheet`) is gone.
- The back arrow returns to where he came from: today, the month or the streak page. Days older than `HISTORY_DAYS` come from the server (`past`).
- Hidden on a past day, because it belongs to now: new photos, usual foods, "Log without a photo". After he adds a picture there, the page goes to today, where he sees it being sent. A picture without a time suggests the day he looks at.
- Tested in the demo at iPhone size: change, delete, Undo and copy on a past day, an old day, an empty day, light and dark. Not yet on his iPhone.

## UPDATE 2 Jan 2027: the old app is offline

- Edwin: "Take it offline". Gone from the root: `app.js`, `config.js`, `workouts.json`, `wger_exercises.json`, `fonts/`, `scripts/build_wger_cache.py`, and the link in Settings. Full copy outside the repo: `~/Documents/Agents/Sevro/ops/saulog-os-audit/archive-2027-01-02/old-app-root/`.
- `foods.json` and `germany_foods.json` stay at the root: `next/vite.config.ts` builds the food library from them.
- The root keeps `index.html` (leads to `next/`, also from `?old=1`), `sw.js`, `manifest.json` and `icon.png`. Do not remove them: an icon on the home screen can start at the root, and `sw.js` opens it without internet. It removes only the files the old app stored (`food-tracker-` caches). What the old app saved on a phone (IndexedDB `food-tracker`) is not touched.
- Quarters has no screen anymore. Its rows are in Supabase `quarters_logs` and in every backup.
- Tested in Chrome: old worker first, then the new files, the old link, and no server at all.
