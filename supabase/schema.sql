-- MyMusic : une bibliothèque et une clé YouTube privées par compte.
-- À coller dans Supabase > SQL Editor, puis « Run ». Peut être relancé sans perdre de données.

create table if not exists public.libraries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) <= 1000000),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Sans connexion : aucun accès. Avec connexion : uniquement sa propre ligne.
alter table public.libraries enable row level security;
revoke all on public.libraries from anon, authenticated;
grant select, insert, update on public.libraries to authenticated;

drop policy if exists "Lire sa bibliothèque" on public.libraries;
create policy "Lire sa bibliothèque" on public.libraries
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Créer sa bibliothèque" on public.libraries;
create policy "Créer sa bibliothèque" on public.libraries
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Modifier sa bibliothèque" on public.libraries;
create policy "Modifier sa bibliothèque" on public.libraries
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Réglages privés de chaque compte (clé YouTube), séparés de la bibliothèque.
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  youtube_key text check (char_length(youtube_key) <= 200),
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;
revoke all on public.user_settings from anon, authenticated;
grant select, insert, update on public.user_settings to authenticated;

drop policy if exists "Lire ses réglages" on public.user_settings;
create policy "Lire ses réglages" on public.user_settings
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Créer ses réglages" on public.user_settings;
create policy "Créer ses réglages" on public.user_settings
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Modifier ses réglages" on public.user_settings;
create policy "Modifier ses réglages" on public.user_settings
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
