-- 019: indexes for the two date-range filters that scanned whole tables.
--
--   payments.paid_at              every revenue figure (dashboard, analytics, reports, partner
--                                 dashboards) filters payments by a paid_at period. Measured on
--                                 200k payments: full scan of 199k rows → range of 6k rows,
--                                 ~240 ms → ~25 ms per query.
--   user_activity_logs.created_at the Activity Center lists and counts a created_at period across
--                                 all modules. Measured on 300k rows: full scan + filesort →
--                                 range of 20k rows, ~300 ms → ~1 ms (list), ~155 ms → ~12 ms (KPIs).
--
-- Add-only (no data changes). Each index is created only if it isn't there yet, so a re-run or
-- a database where it was added by hand is safe. Rollback: DROP INDEX on the two names below.

SET @ix := (SELECT COUNT(*) FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'payments' AND index_name = 'idx_payments_paid_at');
SET @ix_sql := IF(@ix = 0, 'ALTER TABLE payments ADD KEY idx_payments_paid_at (paid_at)', 'DO 0');
PREPARE ix_stmt FROM @ix_sql;
EXECUTE ix_stmt;
DEALLOCATE PREPARE ix_stmt;

SET @ix := (SELECT COUNT(*) FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'user_activity_logs' AND index_name = 'idx_activity_created');
SET @ix_sql := IF(@ix = 0, 'ALTER TABLE user_activity_logs ADD KEY idx_activity_created (created_at)', 'DO 0');
PREPARE ix_stmt FROM @ix_sql;
EXECUTE ix_stmt;
DEALLOCATE PREPARE ix_stmt;
