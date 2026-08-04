-- Schéma cloud de la Bookmark App — miroir des stores IndexedDB locaux.
--
-- Ce fichier existe parce que le premier projet Supabase a disparu avec son schéma,
-- qui n'était versionné nulle part. À rejouer tel quel dans le SQL Editor du dashboard
-- pour reconstruire la base : il est IDEMPOTENT (rejouable sans effet de bord).
--
-- Modèle : 3 tables calquées 1:1 sur les stores locaux (items, categories, labels).
-- Les colonnes correspondent exactement au mapping localToRemote/remoteToLocal de
-- js/db/sync.js — toute divergence casse la synchronisation en silence.
--
-- Choix assumés :
--  * Tags dénormalisés en `label_ids uuid[]` (pas de table de liaison N-N).
--  * Aucune contrainte de clé étrangère : la sync pousse par lots et un lot en échec
--    laisserait sinon des lignes rejetées définitivement (une catégorie non encore
--    poussée bloquerait tous ses items).
--  * Suppressions logiques via `deleted` (tombstones) : une suppression faite
--    hors-ligne doit pouvoir se propager aux autres appareils.
--  * Sécurité par RLS uniquement — la clé publishable est publique par design.

-- ---------------------------------------------------------------- tables
create table if not exists public.categories (
  id          uuid primary key,
  user_id     uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  name        text,
  color       text
);

create table if not exists public.labels (
  id          uuid primary key,
  user_id     uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  name        text
);

create table if not exists public.items (
  id          uuid primary key,
  user_id     uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  url         text,
  title       text,
  description text,
  note        text,
  favicon     text,
  image       text,   -- dataURL WebP (pas de Storage : synchro gratuite, export JSON OK)
  thumb       text,   -- idem, miniature
  category_id uuid,
  label_ids   uuid[] not null default '{}',
  type        text,
  position    double precision
);

-- ---------------------------------------------------------------- index
-- Le pull est incrémental : `where updated_at > curseur order by updated_at, id`.
-- Sans ces index, chaque synchronisation fait un scan complet.
create index if not exists items_user_updated_idx      on public.items      (user_id, updated_at, id);
create index if not exists categories_user_updated_idx on public.categories (user_id, updated_at, id);
create index if not exists labels_user_updated_idx     on public.labels     (user_id, updated_at, id);

-- ---------------------------------------------------------------- RLS
alter table public.items      enable row level security;
alter table public.categories enable row level security;
alter table public.labels     enable row level security;

do $$
declare t text;
begin
  foreach t in array array['items', 'categories', 'labels'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    -- Une seule policy « propriétaire » couvre les 4 verbes : on ne voit et on
    -- n'écrit que ses propres lignes, et on ne peut pas en attribuer à autrui.
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_owner', t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------- droits
-- Le rôle anon ne doit avoir AUCUN accès : l'app est en connexion seule, et les
-- inscriptions sont désactivées côté dashboard. Vérification attendue : une requête
-- avec la seule clé publishable, sans session, doit renvoyer 401.
revoke all on public.items, public.categories, public.labels from anon;
grant select, insert, update, delete on public.items, public.categories, public.labels to authenticated;
