-- Dev Worlds — Phase 2 database (Supabase / Postgres)
-- Run ONCE in Supabase → SQL Editor → New query → paste all → Run.
-- See dev-worlds-backend-brief.md §6 and §8.
-- ⚠️ This is the security model: the public "publishable" key is only safe
-- because of the Row-Level Security policies below. Don't remove them.

-- profiles: one row per user, created automatically on first Google sign-in
create table public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  email        text,
  display_name text,
  avatar_url   text,
  streak_count int  not null default 0,
  last_active  date,
  created_at   timestamptz not null default now()
);

-- chapter_progress: one row per (user, chapter) cleared.
-- chapter_id is the chapter's PERMANENT id (e.g. 'salted-book') — never renumbered.
create table public.chapter_progress (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  book_id      text not null,
  series_n     int  not null,
  chapter_id   text not null,
  game_cleared boolean not null default false,
  cleared_at   timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (user_id, book_id, series_n, chapter_id)
);

-- Row-Level Security: a signed-in user sees and edits only their own rows.
alter table public.profiles         enable row level security;
alter table public.chapter_progress enable row level security;

create policy "own profile" on public.profiles
  for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "own progress" on public.chapter_progress
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Table permissions: signed-out visitors get nothing; signed-in users can
-- read/add/update (RLS above still limits them to their own rows).
revoke all on public.profiles, public.chapter_progress from anon;
grant select, insert, update on public.profiles, public.chapter_progress to authenticated;

-- Create the profile row from the Google identity when a user first signs in.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- "Delete my account": removes the caller's login; their profile and progress
-- go with it (on delete cascade). Only callable by a signed-in user, on themselves.
create function public.delete_my_account()
returns void
language sql
security definer set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
