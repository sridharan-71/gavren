-- GAVREN schema v1. Plain PostgreSQL (works on PGlite locally and any hosted Postgres).
-- Enterprise scoping is enforced in the server data layer: every query filters by enterprise_id.

-- gen_random_uuid() is built into PostgreSQL 13+; no extension needed.

create table enterprise (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  data_origin text not null check (data_origin in ('synthetic','assumed','reported','observed')),
  created_at timestamptz not null default now()
);

create table staff_user (
  id uuid primary key default gen_random_uuid(),
  enterprise_id uuid not null references enterprise(id) on delete cascade,
  email text not null unique,
  password_hash text not null,
  role text not null default 'operator' check (role in ('operator')),
  created_at timestamptz not null default now()
);

create table hub (
  id uuid primary key default gen_random_uuid(),
  enterprise_id uuid not null references enterprise(id) on delete cascade,
  code text not null check (code in ('A','B','C')),
  name text not null,
  component text not null,
  data_origin text not null check (data_origin in ('synthetic','assumed','reported','observed')),
  created_at timestamptz not null default now(),
  unique (enterprise_id, code)
);

create table engine_config (
  enterprise_id uuid primary key references enterprise(id) on delete cascade,
  input jsonb not null,
  meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  enterprise_id uuid not null references enterprise(id) on delete cascade,
  buyer_name text not null,
  product text not null,
  qty integer not null check (qty > 0),
  start_date date not null,
  deadline date not null check (deadline > start_date),
  threshold numeric(4,3) not null check (threshold >= 0.5 and threshold <= 0.99),
  status text not null default 'draft' check (status in ('draft','promised','in_production','delivered','cancelled')),
  data_origin text not null check (data_origin in ('synthetic','assumed','reported','observed')),
  client_event_id uuid not null unique,
  created_at timestamptz not null default now()
);
create index orders_enterprise_idx on orders(enterprise_id, created_at desc);

create table promise_snapshot (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  kind text not null check (kind in ('initial','repromise')),
  decision text not null check (decision in ('commit','counter','decline')),
  offer_label text not null,
  p_on_time double precision not null check (p_on_time >= 0 and p_on_time <= 1),
  q_safe integer not null check (q_safe >= 0),
  p50 date,
  p80 date,
  seed bigint not null,
  runs integer not null check (runs > 0),
  inputs jsonb not null,
  levers text[] not null default '{}',
  logged_days integer not null default 0,
  reason text,
  client_event_id uuid not null unique,
  created_at timestamptz not null default now()
);
create index promise_order_idx on promise_snapshot(order_id, created_at desc);

create table hub_assignment (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  hub_id uuid not null references hub(id),
  qty integer not null check (qty > 0),
  status text not null default 'proposed' check (status in ('proposed','accepted','declined')),
  reason text,
  decided_at timestamptz,
  source text check (source in ('web','whatsapp','seed')),
  client_event_id uuid not null unique,
  created_at timestamptz not null default now(),
  unique (order_id, hub_id),
  check (status <> 'declined' or (reason is not null and length(trim(reason)) > 0))
);

create table stage_log (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  log_date date not null,
  hub_code text not null check (hub_code in ('A','B','C')),
  stage_index integer not null check (stage_index >= 0 and stage_index <= 9),
  present integer not null check (present >= 0),
  done integer not null check (done >= 0),
  rejected integer not null check (rejected >= 0),
  starved boolean not null default false,
  material_usable integer not null default 0 check (material_usable >= 0),
  source text not null check (source in ('web','whatsapp','seed')),
  client_event_id uuid not null unique,
  created_at timestamptz not null default now(),
  unique (order_id, log_date, hub_code, stage_index),
  check (rejected <= done)
);

create table pack_log (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  log_date date not null,
  packed integer not null check (packed >= 0),
  source text not null check (source in ('web','whatsapp','seed')),
  client_event_id uuid not null unique,
  created_at timestamptz not null default now(),
  unique (order_id, log_date)
);

create table spec_item (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  hub_id uuid not null references hub(id),
  label text not null check (length(trim(label)) between 1 and 120),
  severity text not null check (severity in ('critical','major','minor')),
  description text,
  created_at timestamptz not null default now()
);

create table inspection_lot (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  hub_id uuid not null references hub(id),
  plan jsonb not null,
  result text not null default 'pending' check (result in ('pending','accepted','rejected')),
  inspected_at timestamptz,
  inspector_label text not null,
  data_origin text not null check (data_origin in ('synthetic','assumed','reported','observed')),
  client_event_id uuid not null unique,
  created_at timestamptz not null default now()
);

create table inspection_photo (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references inspection_lot(id) on delete cascade,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  bytes bytea not null,
  created_at timestamptz not null default now()
);

create table defect_finding (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references inspection_lot(id) on delete cascade,
  spec_item_id uuid not null references spec_item(id),
  count integer not null check (count >= 0),
  photo_id uuid references inspection_photo(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table delivery (
  order_id uuid primary key references orders(id) on delete cascade,
  delivered_on date not null,
  qty_delivered integer not null check (qty_delivered >= 0),
  buyer_rejects integer not null default 0 check (buyer_rejects >= 0 and buyer_rejects <= qty_delivered),
  data_origin text not null check (data_origin in ('synthetic','assumed','reported','observed')),
  created_at timestamptz not null default now()
);

create table share_link (
  token text primary key check (length(token) >= 40),
  order_id uuid not null references orders(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table event_log (
  id uuid primary key default gen_random_uuid(),
  enterprise_id uuid not null references enterprise(id) on delete cascade,
  order_id uuid references orders(id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  actor_label text not null,
  source text not null check (source in ('web','whatsapp','seed','system')),
  created_at timestamptz not null default now()
);

-- WhatsApp (phase 3)
create table coordinator (
  id uuid primary key default gen_random_uuid(),
  enterprise_id uuid not null references enterprise(id) on delete cascade,
  hub_id uuid not null references hub(id),
  phone_e164 text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  label text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table wa_inbound (
  wa_message_id text primary key,
  from_phone text not null,
  body text,
  status text not null default 'received' check (status in ('received','parsed','rejected','confirmed','ignored')),
  received_at timestamptz not null default now()
);

create table pending_update (
  id uuid primary key default gen_random_uuid(),
  coordinator_id uuid not null references coordinator(id) on delete cascade,
  kind text not null check (kind in ('stage_log','assignment_decision')),
  parsed jsonb not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled','expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
