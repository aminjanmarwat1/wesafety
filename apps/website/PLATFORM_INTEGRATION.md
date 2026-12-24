# Learning platform integration — prepared, not connected

Website language uses **Learning Portal**, never the platform vendor name. The current deployment is static. The server adapter is source preparation and is deliberately outside `dist/`; there is no live enrolment, payment callback, account creation endpoint or progress synchronization yet.

## Deployment contract

Public catalogue → authenticated server API → Moodle REST API. Tokens stay in server secrets. Browser clients must never receive them. The source module `server/moodle-client.mjs` supports course lookup, learner lookup/creation, manual enrolment and completion lookup. Use `config/course-platform-map.example.json` to map the 48 public course IDs to actual platform course IDs.

Before activation supply the platform base URL, version, a dedicated external-service account/token with only the required functions, course IDs and the student role ID. Configure these via server secrets, not chat messages or public JavaScript. Confirm that manual enrolment is enabled in each mapped course.

Required backend work before production: authenticated sessions and authorization, durable learner/course mapping, reviewed signup/enrolment approval, idempotent orders and payment verification if used, job retries and audit trail, CSRF/rate limits, privacy policy, and synchronization monitoring. Enrolment must require an approved registration or a verified paid order. Do not let a public request pick arbitrary users, roles or courses. Single sign-on requires its own approved configuration; a REST token does not provide SSO.

Public SEO course records and platform course records remain separate. Catalogue descriptions may be edited without changing assessments, enrolments or completion history. Detailed syllabus content remains awaiting TST confirmation.

References: https://docs.moodle.org/503/en/How_to_enable_web_services_for_an_external_system and https://docs.moodle.org/dev/Web_service_API_functions . Validate function availability and permissions against the installed platform version before activation.


## Separate NEBOSH registration workflow
Public preview: /nebosh-registration/ . Learner, course/assessment and review stages run only in memory; no local storage, ID uploads, API calls or bookings. Final handoff opens the existing https://tst.edu.vn/courseregistration.php without transmitting the draft. The original page could not be retrieved, so the exact required fields, declarations and privacy wording are unverified. Obtain its HTML/PDF/screenshots and TST's approved registration rules before enabling the new form to submit. A future registration backend needs its own authorized processing, review state, retention and explicit learner notice. It must not automatically equate Moodle enrolment with NEBOSH exam registration.

### Eight-step intake source now supplied
The owner supplied eight screenshots and complete terms on 20 October 2026. The front-end now follows those eight stages; the earlier statement that original fields were unavailable is superseded. This remains a draft, not a live intake endpoint. Before enabling submission, implement authenticated/authorized staff access, server-side revalidation, protected document storage, malware/type/size checks, retention/deletion, versioned terms and individual consent timestamps, a durable pending-review receipt, and separate written-confirmation controls. Never return a registration-confirmed status merely because a form or payment slip was received. Course-version/unit checks and awarding-body entry remain separate from learning enrolment.

## Course prices and payment selection (21 October 2026)
`dist/course-offers.js` owns mode/currency prices imported from the user supplied Price List EN, columns D/E (USD). Missing values are 0 at the owner's instruction, with explicit price-pending wording. No FX rate or taxes are invented. Both eLearning and Classroom are selectable. The quote form collects company invoice fields only when requested, and keeps the draft in memory. Its final action opens an email draft to sales@tst.edu.vn; it does not transmit to a new backend, store an order, capture money or issue an invoice.
Currency policy: VND -> OnePAY; USD -> PayPal. Bank transfer is a separate method. Real checkout remains disabled until the production merchant configuration and company bank accounts are supplied through secure settings. Required deployment work: authenticated order API, server-side authoritative pricing/tax validation, reject zero/unapproved prices for capture, durable pending orders and idempotent capture, PayPal Orders v2 create/capture with verified amount/currency/merchant, OnePAY signed requests and validated server callbacks per the merchant's current integration package, reconciliation of bank receipts, and an invoice provider integration. Browser redirects alone must never mark payment paid or auto-enrol learners.
Official references: https://developer.paypal.com/checkout/integrate and https://mtf.onepay.vn/developer/resource/documents/docx/introduction_merchant_integration.pdf . Production credentials and bank beneficiary data are not present in this project.
