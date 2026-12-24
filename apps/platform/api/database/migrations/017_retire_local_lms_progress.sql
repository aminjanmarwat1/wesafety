-- 017: retire the local module progress (014) now that learning happens in the external LMS.
--
-- enrollment_module_progress held learner "studied module" marks. The external LMS is the
-- authoritative record of learning progress, so TST no longer reads or writes it (the API,
-- service and UI code is removed with this migration). Migration 014 stays in history.
--
-- Safety: the table is dropped ONLY when it is empty. If it holds any row, it is kept, dormant,
-- and nothing reads it — remove it later by hand after exporting what it holds.
-- Nothing else references it (its only foreign key points at enrollments).

SET @prog_rows := -1;
SET @prog_exists := (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'enrollment_module_progress');
SET @prog_sql := IF(@prog_exists = 1, 'SELECT COUNT(*) INTO @prog_rows FROM enrollment_module_progress', 'DO 0');
PREPARE prog_stmt FROM @prog_sql;
EXECUTE prog_stmt;
DEALLOCATE PREPARE prog_stmt;
SET @prog_sql := IF(@prog_rows = 0, 'DROP TABLE enrollment_module_progress', 'DO 0');
PREPARE prog_stmt FROM @prog_sql;
EXECUTE prog_stmt;
DEALLOCATE PREPARE prog_stmt;
