const fs = require("node:fs");
const file = "audit/IMPLEMENTATION_ACCEPTANCE_MATRIX.md";
let text = fs.readFileSync(file, "utf8");
// Feature rows from final-code guarded runs (batch 28 API-only, batch 29 API + browser, 12 October).
const rows = {
  "ANN-MANAGE":
    "| ANN-MANAGE | Admin/Super Admin; draft/create/edit/publish/archive | Announcements API; permissions + CSRF; forward migration 023 | 23 API and 13 browser assertions on final code (batch 29); persisted mutation and reload, plaintext, error/retry, mobile audience coverage | PASS within executed scenarios; all inventory controls remain unverified |",
  "ANN-FEED":
    "| ANN-FEED | Learner/Affiliate/Sales feed/search/page | Published audience from authenticated role; forged filters ignored | Announcements API 23 and browser 13 assertions counted once across both rows; empty/paging/owner boundaries within source scenario | PASS within executed scenarios |",
  CAMPAIGNS:
    "| CAMPAIGNS | Affiliate; group own links, edit status, date/search | Campaigns API; owner scope + CSRF; existing campaigns/link storage and forward migration 024 | 22 API and 12 browser assertions PASS on final code (batch 29); foreign owner/link rejection, metrics, genuine zeros, membership/history, mobile and reload | PASS within executed scenarios |",
  MATERIALS:
    "| MATERIALS | Admin/Super Admin management; affiliate published downloads | Materials API; permission + CSRF; immutable uploads, authenticated hash-verified attachment downloads; forward migration 025 | 28 API and 12 browser assertions PASS on final code (batch 29); file validation, no draft access, publish/archive, exact downloaded bytes, plaintext, mobile and retry. Stale Super Admin /affiliates placeholder replaced with a link to the library (staffiliates-db override) | PASS within executed scenarios; content validation is not malware scanning |",
  MFA: "| MFA | Opt-in accounts and required staff policy; enroll, verify, rotate/recover and remove | Pinned RobThree 3.0.3; encrypted secret, hashed single-use recovery codes; user-row serialization; forward migration 026 | API on final backend (batch 29): apimfa 45 incl. six independent-PDO races, apimfastaff 25, recovery extras and two policy races. Browser on final source (batch 35): stmfa-db 12, stmfastaff-db 10, plus stauth/stpassword after two boundary defects were fixed (Super Admin sign-out destination; staff forced-change confirmation) with tests/mfa-boundary-session-change.test.cjs | PASS within executed scenarios; deployment key custody/staging recovery remain incomplete |",
  "DIGESTS-QUIET":
    "| DIGESTS-QUIET | Staff email frequency and quiet-hour preferences; producer and dispatch | Migration 027; explicit opt-in, durable events, PKT cutoffs, per-user locking, suppression watermarks, bounded CLI and outbox integration | On final code: apischedule 34 (incl. weekday-independent retention boundary), five mixed-digest checks, CLI dry run/invalid limits, both producer-race launch orders (batch 28); stschedule-db 9 browser checks (batch 29). Two retention defects found and fixed 12 October | PASS within executed local scenarios; deployed scheduler and mailbox acceptance BLOCKED |",
  MAINTENANCE:
    "| MAINTENANCE | Super Admin enable/disable; private recovery | Persistent setting; server business/public-registration/referral-tracking gate and frontend unavailable boundary | 26 API (incl. referral tracking blocked and resumed) and nine browser assertions PASS on final code (batch 29); private login recovery and learner-session resumption; CLI workers unaffected by design | PASS within executed scenarios |",
  ESCALATIONS:
    "| ESCALATIONS | Admin personal review notices; mandatory Super Admin critical alerts | NotificationService routing from real audit events; escalationVersion consent marker; owner scope; per source/entity/day dedup | apiescalations 17 PASS on final code (batch 28): consent + CSRF, routing, no broadcast, dedup, sensitive metadata excluded, opt-out, mandatory Super Admin, legacy values inert, routine self-notification suppression, pending escalation email suppressed after opt-out | PASS within executed scenarios |",
  SOUND:
    "| SOUND | Admin/Super Admin notification sound | soundVersion consent marker; newestAt/newestUnreadAt server-time cursor on GET /api/notifications/unread-count; useNotificationSound in both staff shells; gesture-unlocked Web Audio | 4 isolated decision/engine tests; apisound 15 (consent, CSRF, validation, persistence, legacy inert, owner-scoped cursor, re-marked/deleted rows) in batch 28; stsound-db 12 browser checks with a recording AudioContext in batch 29 | PASS within executed scenarios; audibility on real devices not claimed |",
  "REAL-DATA-ONLY":
    "| REAL-DATA-ONLY | All portals: KPIs, learner/sales learning data, seeding | Learner/sales APIs omit staff-recorded progress, learning hours and local certificate numbers; admin progress labelled staff-recorded; proposed start dates labelled; KPI error states; DatabaseSeeder::demoAllowed() local/testing only | tests/kpi-error-states.test.cjs and tests/production-seeder.test.cjs (both fail on prior code); apilearnerportal 97 incl. 6 local-certificate leak checks; stempty-db 105; batches 38–39 all affected suites PASS | PASS within executed scenarios; LMS data BLOCKED; working-DB cleanup awaits read-only inventory + user review |",
  "LMS-MOCK-GUARD":
    "| LMS-MOCK-GUARD | Super Admin LMS provider selection | LmsProviders: test-only provider offered only for APP_ENV testing/local | tests/lms-provider-environment.test.cjs (6 environments; fails on the previous non-production rule); apilms 96 PASS on final code | PASS; real provider BLOCKED |",
};
const order = Object.keys(rows);
const lines = text.split(/\r?\n/);
const seen = new Set();
let out = lines.map((line) => {
  const id = line.match(/^\| ([A-Z][A-Z-]+) \|/)?.[1];
  if (id && rows[id]) {
    seen.add(id);
    return rows[id];
  }
  return line;
});
// New rows go directly after the last existing feature row.
const missing = order.filter((id) => !seen.has(id)).map((id) => rows[id]);
if (missing.length) {
  const anchor = out.findIndex((line) => line.startsWith("| MAINTENANCE |"));
  out.splice(anchor + 1, 0, ...missing);
}
fs.writeFileSync(file, out.join("\n"));
console.log(
  `Feature rows updated (${seen.size} replaced, ${missing.length} added); historical control inventory remains unverified.`,
);
