# Single-organization trust boundary

The user confirmed that this installation serves one organization, TST Education. Internal staff and partner/learner accounts share this platform. There is no organization subscription or tenant-isolation requirement. Do not introduce an organization tenant_id migration. Commercial purchases and external LMS identity/mapping abstractions remain in scope.

Protected API operations must authenticate a server-side session, check permissions independently of navigation visibility, and enforce resource ownership. Sales agents must remain scoped to their assigned customers/orders/enrollments. Affiliates must remain scoped to their links/referrals/commissions/wallets/payouts. Learners must resolve their student identity from the session rather than request identifiers. Super Admin actions require the existing distinct privileged permissions. CSRF applies to state-changing cookie-authenticated requests.

The boundary is internal role/owner isolation, not organization isolation. Historical API suites are recorded in COMPLETE_APPLICATION_AUDIT.md. Fresh implementation acceptance must cite specific suites and current source state. Passing a security suite does not establish that every inventoried endpoint has exhaustive negative-case coverage.

No working database connection, schema change or production configuration change is needed to adopt this product decision.
