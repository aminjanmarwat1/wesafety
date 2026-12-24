# Notification scheduling deployment boundary

This implementation requires forward-only migration 027 and two separate CLI steps. Neither a Windows task nor a cron entry has been installed. Real staging and SMTP acceptance remain pending.

```text
php api/database/schedule-notifications.php --dry-run --limit=50
php api/database/schedule-notifications.php --limit=50
php api/database/send-mail.php
```

The producer queues due optional notification mail; the existing dispatcher handles transport. Run with the same deployment configuration and least-privilege database identity as the application. A dry run reports due work without assigning events or creating outbox records. Limits are 1–200 users per invocation; each user contributes at most 50 events, and truncation requires a later invocation. Do not interpret a successful command as proof that an email reached a mailbox.

Scheduling is explicitly enabled by saving preferences. Historical daily defaults are treated as off until that save. Daily summaries use the chosen Asia/Karachi time; weekly summaries use Monday at that time. Events exactly at a cutoff belong to the next summary. A late invocation aggregates eligible retained events once rather than sending one message for every missed interval. Pending event payloads expire seven days after they became due, and in any case fifteen days after capture, with disposition `suppressed/retention`; assigned events retain their deduplication keys while their source payload is cleared. (Corrected 12 October 2026: measuring seven days from capture discarded weekly events captured just after a Monday cutoff whenever the producer ran late, and the SET order left the retention reason empty.)

Quiet hours defer optional email within a half-open PKT interval, including intervals crossing midnight. The end time permits sending, and equal endpoints are rejected. Security/account mail and in-app notification delivery remain independent. Category opt-out permanently suppresses existing pending events and queued items using server-generated boundaries; later opt-in permits new eligible events. Dispatch rechecks preferences, active account and role. Existing ambiguous delivery handling remains in effect: investigate an unknown outcome instead of blindly resending it.

Before release, verify the actual scheduler identity, environment, cadence, exit-code monitoring, bounded backlog continuation, retention, concurrency and an approved recipient's mailbox on designated staging. The producer and fake-transport tests do not establish those deployment claims. Captured events are durable; the pre-existing gap between business commit and its after-commit notification callback still requires separate reconciliation or a transactional source-event design.
