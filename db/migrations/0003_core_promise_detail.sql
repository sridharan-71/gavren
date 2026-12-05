-- GAVREN schema v1.1 (core operations).
-- Store the engine output and frozen actuals beside each promise snapshot, so the order page can
-- draw the stored result (and explore fixes from the same state) without re-running the engine.
alter table promise_snapshot add column if not exists detail jsonb;
alter table promise_snapshot add column if not exists state jsonb;

create index if not exists event_log_order_idx on event_log(enterprise_id, order_id, created_at desc);
create index if not exists stage_log_order_idx on stage_log(order_id, log_date);
create index if not exists pending_update_coord_idx on pending_update(coordinator_id, status, created_at desc);
