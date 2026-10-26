# Dev Worlds — Project Brief & Backend Spec

> **Read this first.** This file gives you (Claude Code) everything you need to understand what Dev Worlds is and to help build its backend. The product context comes first so you understand *why* each backend decision is made; the backend spec follows. When something is a decision for me (the owner) to make, it is flagged **[DECISION]** — ask me, don't silently pick.

---

## 1. What Dev Worlds is (in one page)

Dev Worlds is a **playful, cartoony learning website** that teaches fields of software engineering through **story-driven, game-based "books."** The pitch: you don't *study* a topic, you *survive* it. Each field is an adventure loosely inspired by a popular movie/show (as inspiration, never a copy), so an intimidating subject arrives wearing a costume you already trust.

The learning loop for every chapter is:

1. **Read the story** — a short, cinematic, genuinely tense-and-funny chapter that teaches one concept so clearly you don't notice you're learning.
2. **Play its game** — *not* a replay of the story, but a **new** situation in the same world that you can only beat if you actually understood the concept (transfer, not recall).
3. **Clear it → the next chapter unlocks.**

No grades, no deadlines, no pressure. The feeling we're chasing is "I can't wait to see what happens next," like bingeing a good show.

### Vocabulary / hierarchy (use these exact words)
```
Library (Dev Worlds)
  └─ Book        = one field (e.g. Backend)
       └─ Series  = a major unit within a book (NOT "season")
            └─ Chapter = one story + one game
```

### The five launch books
| Book | Cover title (world) | Genre | Inspired by (revealed *inside*, not on cover) |
|---|---|---|---|
| Backend | The Silent City | Survival thriller | Alice in Borderland |
| Frontend | Brick by Brick | Comedy adventure | The LEGO Movie |
| System Design | The Assembly | Superhero epic | The Avengers |
| AI & LLMs | Sparkwood | Adventure fantasy | Pokémon |
| Data Science | Whodunit | Detective mystery | Sherlock |

Future books (not launch): Foundations, DevOps & Cloud, Cybersecurity.

**Cover rule:** a cover shows an **original evocative title + the book name + a real genre**. It never prints the movie's name. The inspiring movie is revealed *inside* the book through a short, fun, unique "inspired by" intro.

Backend is the furthest along; the full Backend handbook is written as **"Victoria in the Backend Land."**

---

## 2. Current state of the code

- The product today is a **single self-contained HTML prototype** (`prototype.html`) — a static SPA. All screens (home shelf, book page, reading view, game mock, About, Me/profile) are `.screen` sections shown/hidden by a small JS router (`show(id)` + a `navStack` for back navigation).
- **No backend exists yet.** No accounts, no server, no database. Progress shown in the prototype (streak, "4 of 22 chapters cleared," badges) is currently **hard-coded mock data**.
- Styling is hand-written CSS with a cartoony look (Google Fonts: Luckiest Guy, Patrick Hand, Special Elite). Per-book themes are CSS classes (`.t-backend`, `.t-frontend`, …).
- Content model lives in JS arrays in the page: a `BOOKS` array (each book → `series[]`), and for Backend an `ACTS`/`ACTGROUPS` chapter map.

**Your job is NOT to rewrite the frontend.** It is to design and build the backend that this frontend (and its eventual production build) will talk to, and to define the clean contract between them.

---

## 3. What we want from the backend (the core ask)

Two user-facing capabilities, in this order of priority:

1. **"Sign in with Google"** — a single auth method. No email/password, no other providers for now.
2. **Cross-device progress sync** — a signed-in user can stop on one device and continue from exactly where they left off on another. Progress = which chapters/games are cleared, which chapter is "up next," streak, and badges.

That's the whole Phase-2 backend. Everything else (payments, social, comments, content authoring UI) is **out of scope** right now — see §9.

### Why there's a backend at all
Phase 1 can run with **no backend** by storing progress in the browser (`localStorage`). We ship that first. The backend exists **only** to (a) know who a user is across devices and (b) keep their progress with them when they switch devices or clear their browser. Keep it that minimal.

---

## 4. Phased plan

### Phase 1 — Static site, browser-local progress (no backend)
- Site is fully static (deployable to Netlify / Vercel / GitHub Pages / Cloudflare Pages).
- Progress persists in `localStorage` only. Works offline, instant, zero cost, no login.
- There is a gentle **"Sign in to sync"** nudge shown **right after a user clears their first game** (it's framed in-story, e.g. a character "noticing" them). The nudge is optional — "Maybe later, keep playing as a guest" always works.

### Phase 2 — Auth + cloud sync (this is what you're helping build)
- Add "Sign in with Google."
- On sign-in: **merge** the guest's existing `localStorage` progress into their cloud account (don't throw away what they did as a guest).
- From then on, progress reads/writes go to the cloud and mirror to `localStorage` as an offline cache.
- Signing in on a second device pulls their progress down.

**Design the backend so Phase 1 → Phase 2 is additive, not a rewrite.** The frontend should talk to a single small `progressStore` interface (see §7) whose implementation swaps from "local only" to "local + cloud" without the UI code changing.

---

## 5. Stack — DECIDED

These are locked. Build against them; don't re-litigate unless something is technically impossible.

- **Backend (auth + database): Supabase.** Postgres + Row-Level Security (each user reads/writes only their own rows, enforced at the DB), built-in Google OAuth, a clean JS client SDK that runs directly from a static site, and a free tier far beyond our current needs.
- **Hosting / deploy: Cloudflare Pages.** Static-file hosting with a free tier that includes unlimited bandwidth and requests, free HTTPS, and a free `*.pages.dev` URL. Deploy from the GitHub repo (auto-deploy on push).
- **Auth provider: Google only** ("Sign in with Google"). No email/password, no other providers.

**Everything in this project must stay on free tiers.** The owner is intentionally running at zero cost. Do not introduce any paid service, add-on, or dependency that requires billing without explicitly flagging it first. The only expected future cost is an optional custom domain (~$10/yr from a registrar); hosting of that domain is still free, and it is **not** needed to launch (the `*.pages.dev` URL is fine).

> Do **not** stand up a custom Node/Express + self-managed Postgres + custom JWT auth for this. It's more surface area, more security burden, and more cost than the problem warrants. If we ever outgrow Supabase, we migrate then — but not now.

**Known free-tier caveat to design around:** a Supabase free project **pauses after ~7 days of inactivity** (data is preserved; it just needs resuming). Once there's real user traffic this is a non-issue, but early on the app must fail soft if the backend is briefly unreachable — fall back to guest/local mode rather than breaking (see §7).

---

## 6. Data model

Keep it minimal. A signed-in user has a profile and a set of per-chapter progress records.

### Conceptual shape
```
User (from Google identity)
  id            // provider user id (sub)
  email
  display_name
  avatar_url
  created_at

Progress (per user)
  streak_count
  last_active_date       // for streak logic (date, user's local day)
  // per chapter:
  book_id                // "backend", "frontend", ...
  series_n               // 1,2,3...
  chapter_id             // "prologue","1","2",... (string; matches content ids)
  status                 // "done" | "open" | "locked"  (derived server-side allowed)
  game_cleared_at        // timestamp or null
```

### Recommended concrete schema (Supabase / Postgres)
```sql
-- profiles: one row per user, keyed to auth.users
create table profiles (
  id           uuid primary key references auth.users on delete cascade,
  email        text,
  display_name text,
  avatar_url   text,
  streak_count int  not null default 0,
  last_active  date,
  created_at   timestamptz not null default now()
);

-- chapter_progress: one row per (user, chapter) the user has engaged with
create table chapter_progress (
  user_id        uuid not null references profiles(id) on delete cascade,
  book_id        text not null,     -- "backend"
  series_n       int  not null,     -- 1
  chapter_id     text not null,     -- "1","2","prologue"
  game_cleared   boolean not null default false,
  cleared_at     timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (user_id, book_id, series_n, chapter_id)
);

-- Row-Level Security: a user sees and edits only their own rows.
alter table profiles        enable row level security;
alter table chapter_progress enable row level security;
create policy "own profile"  on profiles
  for all using (auth.uid() = id)        with check (auth.uid() = id);
create policy "own progress" on chapter_progress
  for all using (auth.uid() = user_id)   with check (auth.uid() = user_id);
```

**Notes**
- `status` (locked/open/done) does **not** need to be stored. "done" = a `chapter_progress` row with `game_cleared = true`. "open"/"locked" are **derived** from the content's chapter order + which prior chapters are cleared. Store facts (what was cleared), derive state.
- If you go Firebase instead: one document per user at `users/{uid}` holding `{ profile, streak, progress: { [bookId]: { [chapterId]: { cleared, cleared_at } } } }`. Same facts, document shape.
- **Badges** are derived from progress (e.g. "cleared all of Series 1"), not stored, unless/until we add badges that aren't a pure function of progress. Don't build a badges table yet.
- **Chapter IDs are permanent identities — never reuse or renumber them.** Progress is keyed by `(book_id, series_n, chapter_id)`. A user's saved "cleared chapter 3" is bound to that exact `chapter_id`. The owner will add and edit chapters often; that must stay safe. So: adding new chapters is always safe; rewriting a chapter's *story/game content* is always safe; but **changing an existing chapter's `chapter_id`, or reusing an old id for a different chapter, silently corrupts people's progress.** Build so that `chapter_id` is a stable key independent of display order/numbering (e.g. a slug like `"salted-book"`), so chapters can be reordered or renamed on screen without touching anyone's saved progress. Treat the id as write-once.

---

## 7. The frontend ↔ backend contract

The UI must never call Supabase/Firebase directly from screen code. Put **one module** between them so Phase 1 and Phase 2 share an interface. Build this interface and both implementations.

```js
// progressStore — the ONLY thing UI code calls. Async everywhere.
const progressStore = {
  // --- identity ---
  getUser(),                 // -> {id,email,name,avatar} | null
  signInWithGoogle(),        // -> user   (Phase 2)
  signOut(),                 // Phase 2
  onAuthChange(cb),          // fires with user|null

  // --- progress (works signed-in OR guest) ---
  getProgress(),             // -> full progress object (from cache; refreshed from cloud if signed in)
  isChapterCleared(bookId, seriesN, chapterId),   // -> bool
  clearChapter(bookId, seriesN, chapterId),       // mark game cleared; updates streak; persists
  getStreak(),               // -> { count, lastActive }

  // --- sync plumbing ---
  mergeLocalIntoCloud(),     // called once on first sign-in: union of guest + cloud progress
}
```

Rules:
- **Guest mode** (Phase 1 / not signed in): every method still works, backed by `localStorage`. `signInWithGoogle` is the only thing that no-ops/returns null until Phase 2.
- **Signed-in mode** (Phase 2): writes go to cloud **and** mirror to `localStorage` so the app is instant and offline-tolerant; reads prefer cache, reconcile with cloud in the background.
- **Conflict rule on merge:** progress is monotonic (you only ever *gain* cleared chapters), so merging guest + cloud is a **union** — a chapter is cleared if it's cleared in either. Streak = the higher count. This makes sync conflict-free; keep it that way.
- **`localStorage` key:** namespace everything under `devworlds:` (e.g. `devworlds:progress`, `devworlds:streak`). Wrap every read/write in try/catch (private mode / storage disabled must not break the app).

### Streak logic (so it's consistent)
- A "day active" = the user cleared at least one game that calendar day (user's local timezone).
- On `clearChapter`: if `last_active` is yesterday → `streak_count += 1`; if today → unchanged; if older/none → reset to 1. Set `last_active = today`.

---

## 8. Auth & security requirements

- **Google OAuth only** for now. On the hosted BaaS, configure the Google provider and the allowed redirect URL(s) for our deployed domain(s).
- Enforce **"a user can only read/write their own data"** at the database layer (RLS policies above / Firestore security rules) — never trust the client.
- No secrets in the static frontend beyond the BaaS **publishable/anon key** (which is designed to be public and is safe *only* because RLS/security rules are enforced — so the rules are not optional, they're the security model).
- Store nothing sensitive. We keep: Google id, email, display name, avatar, and learning progress. Nothing else.
- Have a clear **"Sign out"** and a way for a user to **delete their account + data** (good practice, and simple with `on delete cascade`).

---

## 9. Out of scope (do NOT build these now)

- Payments / subscriptions / paywalls.
- Community, comments, profiles-of-other-users, social features. (The "reach out" need is served by a single About-page link to a social handle — currently a placeholder `@devworlds`.)
- A content management system / authoring UI. Chapter + game content is authored in code for now.
- Email/password or non-Google auth.
- Analytics dashboards, A/B testing, notifications.
- Server-side rendering / a custom API server.

If a task seems to need one of these, stop and ask me first.

---

## 10. Quality bars & conventions (carry these into any code you write)

- **Minimal and legible.** This backend should feel small. Prefer the BaaS SDK + a thin `progressStore` wrapper over frameworks and abstractions.
- **Additive phases.** Nothing in Phase 2 should force a Phase-1 rewrite. The `progressStore` interface is the seam.
- **Fail soft.** Storage unavailable, offline, auth popup closed — the app keeps working as a guest; never hard-crash a learner mid-chapter.
- **The frontend stays dumb about the backend.** Only `progressStore` knows which BaaS we use. If I later switch BaaS, only that module changes.
- **Guest-first.** A huge share of users will never sign in. Guests must get the full experience; sync is a bonus, not a gate.
- **Ask on decisions.** Anything marked **[DECISION]**, or any irreversible/costly choice (which BaaS, data schema changes, deployment target), confirm with me before building.

---

## 11. Suggested first steps for you (Claude Code)

**Phase 1 is already built.** `prototype.html` already contains a working **guest / `localStorage`** implementation of `progressStore` (look for the `progressStore` module — it has a comment pointing to this brief). Clearing games already saves, chapters unlock in order, the streak counts, and the Continue card / cover % / Me-tab stats / badges all read from it. It persists across reloads. **Do not rebuild this.** Your job is Phase 2 on top of it.

A good opening sequence:

1. Stack is already decided (§5): **Supabase + Cloudflare Pages + Google-only auth, all on free tiers.** Don't re-ask these; just build. Only pause to ask if a step is technically impossible on the free tier.
2. Read `prototype.html` and the existing `progressStore` module so you build Phase 2 **behind the same interface** it already exposes — don't change how the UI calls it.
3. Scaffold the Supabase project config + the SQL schema / RLS security rules from §6 & §8.
4. Extend `progressStore` with the **Google auth + cloud** implementation behind the same interface (keep `localStorage` as the offline mirror), plus `mergeLocalIntoCloud` for the guest→cloud union on first sign-in.
5. Wire the existing post-first-game "Sign in to sync" nudge (already in the prototype) to the real `signInWithGoogle`, and add Sign out + delete-account.

---

## 12. Safe to change vs. handle with care (for the owner, after Phase 2 ships)

The architecture keeps **content**, **UI**, and **backend plumbing** in separate boxes that talk through the `progressStore` seam. Because of that, the owner can keep editing the site without fear of breaking sign-in or sync — as long as they stay on the right side of this line. Claude Code: build so this stays true, and keep this split intact in any refactor.

**✅ Safe to change freely — these never touch auth or sync:**
- **Adding new stories, chapters, series, or whole books.** Phase 2 only records *that* a chapter was cleared, never its text. Pour in content freely.
- **Rewriting a chapter's story text or its game** (as long as its `chapter_id` stays the same — see below).
- **Visual/UI edits:** colours, fonts, spacing, cover art, copy, layout, adding or restyling screens.
- **Reordering how chapters appear on screen** (the id is independent of display order — see §6).

**⚠️ Handle with care — these can affect real users' data:**
- **Never change or reuse an existing `chapter_id`** once the site is live. Rename the *title* all you like; the *id* is a permanent key people's progress is bound to (§6). Renumbering or reusing ids silently corrupts saved progress.
- **Don't hand-edit the `progressStore` module, the Supabase/auth code, the SQL schema, or the RLS rules** unless you know what you're doing — that's the wiring. Leave structural changes there to Claude Code.
- **Changing the data shape of stored progress** (what's saved per user) needs a migration, not a casual edit. Ask Claude Code.

**🛡️ Safety nets that make mistakes recoverable:**
- **Git is the real seatbelt.** Once the site lives on GitHub → Cloudflare Pages, every change is a saved snapshot; a bad edit rolls back in seconds. Nothing is ever truly lost.
- **Cloudflare preview deploys** let the owner see a change before real users do.
- **Keep the three boxes separate.** The more content/UI stay out of the plumbing files, the safer every future edit is.

Mental model for the owner: *you're editing the furniture and restocking the shelves; the electrical wiring stays in the walls.* Rearrange and restock all you like — just don't yank the wiring, and don't renumber a shelf people already have bookmarks in.

---

*End of brief. If anything here is ambiguous for implementation, ask rather than assume.*
