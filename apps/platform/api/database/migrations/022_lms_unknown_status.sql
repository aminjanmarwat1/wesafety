-- 022: LMS enrollment status "unknown" — non-destructive (adds one ENUM value at the end; existing
-- rows and values are unchanged).
--
-- "unknown" marks an LMS enrollment request that may have been applied without confirmation (a
-- timeout after sending, a 5xx answer, an unconfirmed reply, or an interrupted attempt) when the
-- adapter has no reliable lookup. Such a counterpart is never re-sent automatically: staff verify
-- in the LMS and retry with explicit confirmation (LmsIntegrationService::retry). Required before
-- the LMS integration is switched on.

ALTER TABLE lms_enrollments
  MODIFY status ENUM('pending','processing','enrolled','unenrolled','failed','not_mapped','unknown') NOT NULL DEFAULT 'pending';
