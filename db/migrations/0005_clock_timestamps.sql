-- Record creation times with the real clock, not the transaction start time.
-- now() is fixed for a whole transaction, so rows written together (for example the demo data, which is
-- created in one transaction) got identical timestamps and "latest" could not be told apart.
-- clock_timestamp() advances within a transaction. Only column defaults change; no data is modified.
do $$ declare r record; begin
  for r in select table_name, column_name from information_schema.columns
           where table_schema = current_schema() and column_name in ('created_at', 'received_at', 'at')
             and data_type = 'timestamp with time zone' and table_name <> 'schema_migrations' loop
    execute format('alter table %I alter column %I set default clock_timestamp()', r.table_name, r.column_name);
  end loop;
end $$;
