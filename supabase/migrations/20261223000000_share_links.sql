-- Links for clients to a project's progress page or to one report (app/s/[token]).
-- Only adds this table; nothing that exists is changed. Run once in the SQL editor, or with `supabase db push`.
--
-- Browsers can't read or write it, signed in or not: only the server does, with the service-role key. The address of a
-- link holds a random token; the table keeps only its SHA-256, so the links can't be worked out from the database.

create table if not exists public.share_links (
  id              text primary key,
  project_id      text        not null,
  kind            text        not null check (kind in ('project', 'report')),
  target_id       text,
  label           text        not null default '',
  token_hash      text        not null unique,
  password_hash   text,
  options         jsonb       not null default '{}'::jsonb,
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  created_by      text        not null,
  created_at      timestamptz not null default now(),
  views           integer     not null default 0,
  last_viewed_at  timestamptz,
  failed_attempts integer     not null default 0,
  locked_until    timestamptz
);

create index if not exists share_links_project on public.share_links (project_id, created_at desc);

-- Row level security without any policy, and no table rights: closed to everyone but the server.
alter table public.share_links enable row level security;
revoke all on table public.share_links from anon, authenticated;
grant all on table public.share_links to service_role;
