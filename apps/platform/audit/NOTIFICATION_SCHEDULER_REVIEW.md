# Notification scheduler implementation review

The scheduler is installed in application source with forward-only migration 027. Thirteen pure scheduling boundary checks and the current 57-test isolated suite pass. The corrected guarded API/service suite passes 32 assertions and the mobile browser workflow passes nine. Five additional mixed-category checks, one CLI boundary check and two independent producer races pass in batch 16. Each race proves two waiting workers and exactly one persisted digest, in both launch orders. These eight additional scenarios are separate from the repeated base 32 assertions. The first run's fixture-only audit-column mismatch and the notification fixture's response-wrapper mistake remain archived. This is not real-provider delivery or deployment acceptance.

The proposed consumer captures eligible optional mail events independently of in-app notification rows. Daily and weekly aggregation uses the latest PKT cutoff, never one message for every missed day. Per-event persisted eligibility times exclude future work from the bounded user scan, avoiding starvation by users whose digest is not due. A per-user transaction lock and retained event key coordinate immediate queues, scheduling capture, preference updates and concurrent producers. Queued events are assigned once and their personal payload is cleared. Empty digests are not queued.

Executed local boundaries, with staging acceptance still required:

- All optional queue paths must use the same per-user serialization and deduplication check. A previously queued immediate event must not become a second copy in a later digest.
- Opt-out must permanently suppress already pending events and messages even if the recipient opts back in before the next worker run. Server-generated per-category event/outbox ID watermarks can establish this boundary without deleting history. Client-supplied suppression metadata must be ignored.
- Dispatch must recheck active account, current role, global mode, category preferences and suppression boundaries. A mixed digest must remove opted-out items, and skip if empty. Quiet hours defer optional mail without consuming a SMTP retry or touching ambiguous claims.
- Suppression and producer transactions must not send SMTP. Existing pending/sending/sent/failed/skipped retention and ambiguous-delivery semantics remain authoritative.
- A dry run must mutate neither event assignments nor outbox records. Batches report truncation and continue eligible work in later invocations. No task or cron entry is installed by implementation.

The existing notification-to-mail callback runs after business commit. Persisting a scheduled event makes it durable once captured; it does not by itself close the existing crash gap between business commit and callback execution. Do not claim lossless business-event delivery from these changes. That gap requires separate reconciliation or a transactional source-event design and acceptance.
