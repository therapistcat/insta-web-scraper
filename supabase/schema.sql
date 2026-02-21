create extension if not exists "pgcrypto";

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  "instagramUsername" text not null unique
);

create table if not exists public.snapshots (
  id uuid primary key default gen_random_uuid(),
  "accountId" uuid not null references public.accounts(id) on delete cascade,
  created_at timestamp not null default now()
);

create table if not exists public.followers (
  id uuid primary key default gen_random_uuid(),
  "snapshotId" uuid not null references public.snapshots(id) on delete cascade,
  username text not null
);

create table if not exists public.following (
  id uuid primary key default gen_random_uuid(),
  "snapshotId" uuid not null references public.snapshots(id) on delete cascade,
  username text not null
);

create table if not exists public.login_credentials (
  id uuid primary key default gen_random_uuid(),
  "loginUsername" text not null unique,
  "passwordPlaintext" text not null,
  source text not null default 'custom',
  "lastUsedAt" timestamp not null default now(),
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);

alter table public.login_credentials
  add column if not exists "passwordPlaintext" text;

alter table public.login_credentials
  add column if not exists "passwordEncrypted" text;

alter table public.login_credentials
  alter column "passwordEncrypted" drop not null;

create index if not exists idx_snapshots_account_created_at
  on public.snapshots("accountId", created_at desc);

create index if not exists idx_followers_snapshot
  on public.followers("snapshotId");

create index if not exists idx_following_snapshot
  on public.following("snapshotId");

create index if not exists idx_login_credentials_last_used
  on public.login_credentials("lastUsedAt" desc);
