-- Tender-Connect: database schema (Neon / Postgres)
-- Vercel build ke time scripts/migrate.mjs ise apne aap chalata hai.
-- Har statement "if not exists" hai, isliye baar-baar chalne se data nahi mitega.

create extension if not exists pgcrypto;

create table if not exists contractors (
  id            uuid primary key default gen_random_uuid(),
  firm_name     text not null default 'Naya contractor',
  owner_name    text,
  mobile        varchar(10) not null unique,
  email         text,
  district      text,
  reg_class     smallint not null default 5 check (reg_class between 1 and 5),
  turnover      bigint not null default 0,
  gstin         text,
  plan          text not null default 'trial' check (plan in ('trial','pro','free')),
  trial_ends_at timestamptz not null default now() + interval '7 days',
  pro_until     timestamptz,
  lead_status   text not null default 'New',
  internal_note text,
  alerts        jsonb not null default '{"push":true,"wa":true,"digest":true}',
  remind_at     timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists team_members (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  mobile     varchar(10) not null unique,
  role       text not null default 'staff' check (role in ('owner','manager','staff')),
  work       text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists contractor_users (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  name          text not null,
  mobile        varchar(10) not null,
  role          text not null default 'Munshi',
  created_at    timestamptz not null default now()
);

-- OTP-Login-Kit wali table (rate limit + 2Factor session)
create table if not exists otp_codes (
  phone         varchar(10) primary key,
  session_id    text,
  expires_at    timestamptz,
  send_count    int not null default 0,
  window_start  timestamptz not null default now(),
  fail_count    int not null default 0
);

create table if not exists contractor_locations (
  contractor_id uuid not null references contractors(id) on delete cascade,
  name          text not null,
  is_on         boolean not null default true,
  primary key (contractor_id, name)
);

create table if not exists tenders (
  id             uuid primary key default gen_random_uuid(),
  source         text not null,
  source_ref     text not null,
  title          text not null,
  department     text not null,
  level          text not null check (level in ('Central','State','Local')),
  state          text,
  district       text,
  category       text not null default 'Civil',
  value          bigint not null default 0,
  emd            bigint not null default 0,
  tender_fee     bigint not null default 0,
  bid_end_at     timestamptz not null,
  min_class      smallint not null default 5,
  min_turnover   bigint not null default 0,
  ai_summary     text,
  corrigendum    text,
  corr_ext_days  smallint,
  status         text not null default 'review' check (status in ('review','live','closed','cancelled')),
  is_new         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (source, source_ref)
);
create index if not exists tenders_live_idx on tenders (status, bid_end_at);

create table if not exists saved_tenders (
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid not null references tenders(id) on delete cascade,
  tracker       jsonb not null default '[false,false,false,false,false,false]',
  boq_inputs    jsonb,
  saved         boolean not null default true,
  created_at    timestamptz not null default now(),
  primary key (contractor_id, tender_id)
);

create table if not exists documents (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  doc_key       text not null,
  doc_name      text not null,
  expires_on    date,
  file_name     text,
  file_size     integer,
  file_type     text,
  status        text not null default 'none' check (status in ('none','pending','locked','rejected')),
  reject_note   text,
  uploaded_by   text check (uploaded_by in ('client','team')),
  reviewed_by   uuid references team_members(id),
  reviewed_at   timestamptz,
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists docs_owner_idx on documents (contractor_id);
create index if not exists docs_review_idx on documents (status, updated_at);

-- File ka data alag table me (testing ke liye DB me; baad me R2/S3 pe shift)
create table if not exists document_files (
  document_id uuid primary key references documents(id) on delete cascade,
  data        bytea not null
);

create table if not exists applications (
  id            uuid primary key default gen_random_uuid(),
  app_no        integer generated by default as identity (start with 5101) unique,
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid not null references tenders(id),
  contact_name  text,
  contact_mobile varchar(10),
  call_time     text,
  note          text,
  filing_fee    integer not null,
  fee_paid      boolean not null default false,
  missing_docs  jsonb not null default '[]',
  stage         smallint not null default 0 check (stage between 0 and 5),
  assigned_to   text,
  result        text check (result in ('won','lost')),
  created_at    timestamptz not null default now()
);
create index if not exists apps_queue_idx on applications (stage, created_at);

create table if not exists application_events (
  id             bigserial primary key,
  application_id uuid not null references applications(id) on delete cascade,
  by_team        boolean not null,
  kind           text not null default 'note',
  body           text not null,
  done           boolean,
  created_at     timestamptz not null default now()
);

create table if not exists tickets (
  id            uuid primary key default gen_random_uuid(),
  ticket_no     integer generated by default as identity (start with 3047) unique,
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid references tenders(id),
  kind          text not null default 'q' check (kind in ('q','svc')),
  question      text not null,
  reply         text,
  created_at    timestamptz not null default now(),
  replied_at    timestamptz
);

create table if not exists chat_messages (
  id            bigserial primary key,
  contractor_id uuid not null references contractors(id) on delete cascade,
  sender        text not null check (sender in ('me','ai','team','sys')),
  body          text not null,
  escalate      boolean not null default false,
  created_at    timestamptz not null default now()
);

create sequence if not exists bill_seq start 41;
create sequence if not exists receipt_seq start 187;

create table if not exists bills (
  id            uuid primary key default gen_random_uuid(),
  bill_no       text not null unique,
  contractor_id uuid not null references contractors(id) on delete cascade,
  bill_date     date not null default current_date,
  description   text not null,
  taxable       numeric(12,2) not null,
  gst           numeric(12,2) not null default 0,
  cancelled     boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists receipts (
  id            uuid primary key default gen_random_uuid(),
  receipt_no    text not null unique,
  contractor_id uuid not null references contractors(id) on delete cascade,
  receipt_date  date not null default current_date,
  amount        numeric(12,2) not null check (amount > 0),
  mode          text not null,
  reference     text,
  created_at    timestamptz not null default now()
);

create table if not exists partner_posts (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid references contractors(id) on delete cascade,
  posted_by     text not null,
  tender_id     uuid references tenders(id) on delete set null,
  post_type     text not null,
  body          text not null,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create table if not exists partner_interests (
  post_id       uuid not null references partner_posts(id) on delete cascade,
  contractor_id uuid not null references contractors(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (post_id, contractor_id)
);

-- Admin ke alerts (nayi apply request, document upload, sawaal) aur email log
create table if not exists admin_alerts (
  id         bigserial primary key,
  title      text not null,
  body       text,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);

-- WhatsApp-style chat between contractor and team (Ask)
alter table chat_messages add column if not exists ticket_no integer;
alter table chat_messages add column if not exists staff text;
alter table chat_messages add column if not exists to_team boolean not null default false;
alter table chat_messages add column if not exists team_seen boolean not null default true;
alter table chat_messages add column if not exists client_seen boolean not null default true;
create index if not exists chat_messages_contractor_idx on chat_messages (contractor_id, id);

-- Document files: Cloudflare R2 me (r2_key); purani files bytea me rehti hain jab tak shift na hon
alter table document_files add column if not exists r2_key text;
alter table document_files alter column data drop not null;

-- Asli tender: portal link
alter table tenders add column if not exists url text;
