-- Failed sign-in attempts, for throttling that works across serverless instances.
-- Stores a hash of the client IP, never the raw address. Rows older than a day are pruned by the app.
create table if not exists login_attempt (
  id bigserial primary key,
  email_key text not null,
  ip_hash text not null,
  at timestamptz not null default now()
);
create index if not exists login_attempt_email_idx on login_attempt(email_key, at);
create index if not exists login_attempt_ip_idx on login_attempt(ip_hash, at);
