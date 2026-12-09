-- Tender-Connect: Neon (Postgres) database schema
-- Neon ke SQL Editor me poora file paste karke Run karein.

create extension if not exists pgcrypto;

-- ===== Log-in aur users =====
create table if not exists contractors (
  id            uuid primary key default gen_random_uuid(),
  firm_name     text not null,
  owner_name    text,
  mobile        text not null unique,           -- 10 digit, OTP login isi se
  email         text,
  state         text,
  district      text,
  reg_class     smallint check (reg_class between 1 and 5),  -- 1 = Class-I ... 5 = Class-V
  turnover      bigint default 0,                -- rupees
  gstin         text,
  plan          text not null default 'trial' check (plan in ('trial','pro','free')),
  trial_ends_at timestamptz default now() + interval '7 days',
  pro_until     timestamptz,
  lead_status   text default 'New',
  internal_note text,                            -- sirf team dekhegi
  created_at    timestamptz not null default now()
);

create table if not exists team_members (        -- aapki team (admin site)
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  mobile     text unique,
  email      text unique,
  role       text not null default 'staff' check (role in ('owner','manager','staff')),
  work       text,                                -- "Bid filing", "Documents + accounts"
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists contractor_users (     -- contractor ki team (munshi, accountant)
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  name          text not null,
  mobile        text not null unique,
  role          text not null default 'Munshi',
  created_at    timestamptz not null default now()
);

create table if not exists otp_codes (
  mobile     text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   smallint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists otp_mobile_idx on otp_codes (mobile, created_at desc);

-- ===== Location toggles =====
create table if not exists contractor_locations (
  contractor_id uuid not null references contractors(id) on delete cascade,
  kind          text not null check (kind in ('central','state','district')),
  name          text not null,                    -- 'Bihar', 'Patna', 'Central'
  is_on         boolean not null default true,
  primary key (contractor_id, kind, name)
);

-- ===== Tenders =====
create table if not exists tenders (
  id             uuid primary key default gen_random_uuid(),
  source         text not null,                   -- 'eProc Bihar', 'CPPP', 'GeM', 'Manual'
  source_ref     text,                            -- portal ka tender ID
  title          text not null,
  department     text not null,
  level          text not null check (level in ('Central','State','Local')),
  state          text,
  district       text,
  category       text,                            -- Civil / Electrical / Supply ...
  value          bigint,
  emd            bigint,
  tender_fee     bigint,
  work_period    text,
  bid_end_at     timestamptz,
  prebid_at      timestamptz,
  opening_at     timestamptz,
  min_class      smallint,
  min_turnover   bigint,
  ai_summary     text,
  nit_flags      jsonb,                           -- AI NIT reader: [{k, v, level, tip}]
  boq            jsonb,                           -- [{item, unit, qty, rate}]
  docs_required  jsonb,                           -- ['reg','gst','pan','itr','to','exp','dsc']
  document_url   text,
  status         text not null default 'review' check (status in ('review','live','closed','cancelled')),
  is_new         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (source, source_ref)
);
create index if not exists tenders_live_idx on tenders (status, state, district, bid_end_at);

create table if not exists corrigenda (
  id         uuid primary key default gen_random_uuid(),
  tender_id  uuid not null references tenders(id) on delete cascade,
  note       text not null,
  old_bid_end_at timestamptz,
  new_bid_end_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists tender_results (       -- AOC / past results (L1 analysis ke liye)
  id          uuid primary key default gen_random_uuid(),
  tender_id   uuid references tenders(id) on delete set null,
  department  text,
  district    text,
  category    text,
  estimate    bigint,
  l1_amount   bigint,
  l1_bidder   text,
  bidders     smallint,
  awarded_on  date
);

create table if not exists saved_tenders (
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid not null references tenders(id) on delete cascade,
  tracker       jsonb not null default '[false,false,false,false,false,false]',
  boq_inputs    jsonb,
  created_at    timestamptz not null default now(),
  primary key (contractor_id, tender_id)
);

-- ===== Document vault (client upload -> team verify & lock) =====
create table if not exists documents (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  doc_key       text not null,                    -- 'gst','pan','reg','dsc','itr','to','exp','elic','oth'
  doc_name      text not null,
  expires_on    date,
  file_key      text,                             -- cloud storage (R2/S3) object key, file DB me nahi
  file_name     text,
  file_size     integer,
  status        text not null default 'pending' check (status in ('pending','locked','rejected')),
  reject_note   text,
  uploaded_by   text not null check (uploaded_by in ('client','team')),
  reviewed_by   uuid references team_members(id),
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists docs_review_idx on documents (status, created_at);

-- ===== Apply tender (filing service) =====
create table if not exists applications (
  id            uuid primary key default gen_random_uuid(),
  app_no        serial unique,                    -- APP-5101 jaisa number dikhane ke liye
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid not null references tenders(id),
  contact_name  text,
  contact_mobile text,
  call_time     text,
  note          text,
  filing_fee    integer not null,
  fee_paid      boolean not null default false,
  stage         smallint not null default 0 check (stage between 0 and 5),
  -- 0 Request aayi, 1 Team ne contact kiya, 2 Documents mil gaye, 3 Filing fee paid, 4 Bid submit, 5 Result
  assigned_to   uuid references team_members(id),
  result        text check (result in ('won','lost')),
  created_at    timestamptz not null default now(),
  first_contact_at timestamptz                    -- SLA ke liye
);
create index if not exists apps_queue_idx on applications (stage, created_at);

create table if not exists application_events (   -- timeline + messages
  id             bigserial primary key,
  application_id uuid not null references applications(id) on delete cascade,
  by_team        boolean not null,
  kind           text not null default 'note' check (kind in ('note','status','doc_request','doc_sent','payment','result')),
  body           text not null,
  done           boolean,                         -- doc_request ke liye
  created_at     timestamptz not null default now()
);

-- ===== Support (Ask: AI -> Team) =====
create table if not exists tickets (
  id            uuid primary key default gen_random_uuid(),
  ticket_no     serial unique,
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid references tenders(id),
  kind          text not null default 'question' check (kind in ('question','service')),
  question      text not null,
  reply         text,
  replied_by    uuid references team_members(id),
  created_at    timestamptz not null default now(),
  replied_at    timestamptz
);

create table if not exists chat_messages (
  id            bigserial primary key,
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid references tenders(id),
  sender        text not null check (sender in ('me','ai','team','sys')),
  body          text not null,
  created_at    timestamptz not null default now()
);

-- ===== Hisab: bills, receipts, ledger =====
create table if not exists bills (
  id            uuid primary key default gen_random_uuid(),
  bill_no       text not null unique,             -- TC/26-27/041
  contractor_id uuid not null references contractors(id) on delete cascade,
  application_id uuid references applications(id),
  bill_date     date not null default current_date,
  description   text not null,
  sac_code      text,
  taxable       numeric(12,2) not null,
  cgst          numeric(12,2) not null default 0,
  sgst          numeric(12,2) not null default 0,
  igst          numeric(12,2) not null default 0,
  total         numeric(12,2) generated always as (taxable + cgst + sgst + igst) stored,
  cancelled     boolean not null default false,   -- delete nahi, cancel (audit trail)
  created_by    uuid references team_members(id),
  created_at    timestamptz not null default now()
);

create table if not exists receipts (
  id            uuid primary key default gen_random_uuid(),
  receipt_no    text not null unique,             -- RC-0187
  contractor_id uuid not null references contractors(id) on delete cascade,
  receipt_date  date not null default current_date,
  amount        numeric(12,2) not null check (amount > 0),
  mode          text not null check (mode in ('UPI','Cash','Bank transfer','Cheque','Razorpay','Play Billing')),
  reference     text,
  created_by    uuid references team_members(id),
  created_at    timestamptz not null default now()
);

create or replace view ledger as
  select contractor_id, bill_date as entry_date, bill_no as ref, description, total as debit, 0::numeric as credit, created_at
    from bills where not cancelled
  union all
  select contractor_id, receipt_date, receipt_no, 'Payment (' || mode || ')', 0, amount, created_at
    from receipts;

create or replace view contractor_dues as
  select c.id as contractor_id, c.firm_name,
         coalesce((select sum(total) from bills b where b.contractor_id = c.id and not b.cancelled), 0) as billed,
         coalesce((select sum(amount) from receipts r where r.contractor_id = c.id), 0) as received,
         coalesce((select sum(total) from bills b where b.contractor_id = c.id and not b.cancelled), 0)
       - coalesce((select sum(amount) from receipts r where r.contractor_id = c.id), 0) as due
    from contractors c;

-- ===== JV / subcontract posts =====
create table if not exists partner_posts (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  tender_id     uuid references tenders(id),
  post_type     text not null check (post_type in ('JV partner chahiye','Subcontract dena hai','Subcontract kaam chahiye')),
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

-- ===== Subscriptions, notifications, settings =====
create table if not exists subscriptions (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  provider      text not null check (provider in ('razorpay','play_billing')),
  provider_ref  text,
  amount        integer not null,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  status        text not null default 'active',
  created_at    timestamptz not null default now()
);

create table if not exists notifications (
  id            bigserial primary key,
  contractor_id uuid references contractors(id) on delete cascade,  -- null = admin ke liye
  title         text not null,
  body          text,
  link          text,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);
insert into settings (key, value) values
  ('alert_email', '""'), ('alert_whatsapp', '""'), ('sla_minutes', '30'), ('subscription_price', '199'),
  ('filing_fee_slabs', '[{"upto":1000000,"fee":1499},{"upto":5000000,"fee":2899},{"upto":10000000,"fee":4999},{"upto":null,"fee":8499}]')
on conflict (key) do nothing;
