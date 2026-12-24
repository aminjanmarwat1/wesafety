# Stage 1.3.12 — Course Mapping & Enquiry Routing: Implementation Report

**Date:** 22 December 2026
**Scope:** connect website course enquiries to TST's courses, markets and CRM workflow, on the enquiry pipeline built in Stages 1.3.8–1.3.11.
**Final status:** PASS WITH WARNINGS (§12)

## 1. Summary

Every course a website enquiry form can name now reaches the platform as a recognised website course. There are 91 such courses: 32 TST training courses and 59 global courses.

Each course enquiry is classified on arrival:

- **Course interest:** sent from the course-interest form.
- **Registration at a published fee:** sent from the course dialog, when the website publishes a fee for that course, format and currency.
- **Quotation request:** sent from the course dialog, when no fee is published. This is always the case in PKR.

The Super Admin links website courses to existing platform courses in a new **Course mapping** sheet on the Enquiries page.

- When an enquiry is assigned, the new CRM lead gets the linked platform course, but only while that course is active.
- In every other case, the lead has no course and its notes name the website course.
- The sales agent's lead drawer shows the enquiry source, the course, the request type and the published fee, or says that TST will prepare a quotation.

Nothing was invented:

- No course is pre-linked, because the platform catalogue is empty in production (§3).
- No price is created. Fees shown are exactly the ones the website publishes (USD only today), and PKR is always a quotation.
- The CRM lead's expected value stays 0. It is in PKR and is never copied from a website fee.

The public intake stays switched off. No email was sent. Nothing was deployed. No production database or credential was touched. `apps/platform/api/.env` was not modified.

## 2. Preflight findings and unexplained workspace changes

### 2.1 Version control

There is no Git repository anywhere in the workspace or in the sibling project `C:/xampp/htdocs/TST-UNIFIED-PLATFORM`; `git rev-parse` fails at every level. Change history was therefore reconstructed from file modification times: 1,260 files changed since 20 December 2026. It was compared with the stage reports and backups.

Every changed code file can be explained by a stage report or a stage backup, except the four files in §2.2.

### 2.2 Changes not made by me (origin unknown; not modified, reverted or deleted)

| File (all on 21 Dec 2026, local time) | What changed | Risk |
|---|---|---|
| `apps/platform/api/database/migrations/029_application_access.sql`, edited 11:14:42 and 11:26:43 (now 112 lines, sha256 `a96615898f58…`) | The approved Stage 1.3.3 file (66 lines, `dd7beecab317…`) was reconstructed exactly by removing lines 29–74. Those lines are a compatibility block for an older `applications` registry with `app_key` / `uuid` / `scope` columns. | 029 was edited **after it had been applied**. `migrate.php` tracks files by name only (no checksum), so databases that already ran 029 never run the new text. The 11:14 version broke fresh installs (PDO error 2014); the 11:26 version works. |
| `apps/platform/api/database/migrations/031_integrated_portal_catalogue.sql`, new 11:26:43 (`cfb8443ae6fe…`) | Adds `app_key`, `uuid` and `scope` to `applications` with unique keys, and upserts the 7 portal rows. | **No rollback script exists.** |
| `apps/wesafety/public/tst-kpi-module.js`, changed 11:32:30 (961 lines, `b3ffa23c41f7…`) | Compared with the approved Stage 1.3.6 file (751 lines, `4a755f23ab61…`, matching the hash in the 1.3.6 report): 11 lines removed and 221 added. It adds an "Affiliate Management" page (create, edit, approve, reject, suspend, activate and deactivate through `/api/affiliates`). It also adds Employees team management (add, edit, suspend, activate, reset password and delete through `/api/team`), a shared dialog and `put` / `del` helpers. The status filter "Inactive" became "Suspended", the directory columns changed, and the note "Creating, editing… still done in the TST admin portal" was removed. | The approved 1.3.6 design made the module read-only apart from the monthly target. The new actions call server routes that are still permission-gated (`team.*` with Super Admin; `affiliates.*`), so this is a **scope change, not an authorization bypass**. Diff saved in the backup (§10). |
| `apps/wesafety/public/wesafety-platform-integrated.js`, changed 11:59:48 (690 lines, `4aacd723f761…`) **(new finding; not in the 1.3.11 report)** | Compared with the approved Stage 1.3.6 file (`f8f6a3a2b27a…`): 2 lines added, a "Website settings" menu item (`/settings`) and a separator. | Small UI change in the Central Dashboard menu; same owner decision as the KPI change. |

**Related observations**

- `TST-UNIFIED-PLATFORM/apps/wesafety/public/tst-kpi-module.js` was modified at 11:32:10, in the same minute as ours. One actor was likely working across both projects. The sibling project's dev launcher started at 12:04.
- Other Claude sessions were listed on this machine at the time ("Phase 2.5 credential environment inheritance" and a fork). Their origin is unconfirmed.
- No file outside this stage's own work changed between 21 Dec 13:30 and the end of this stage.

### 2.3 KPI module compared with the approved Stage 1.3.6 baseline

The comparison is summarised in the third row of the table in §2.2, and the full diff is in `backups/…/preflight/kpi-diff-vs-approved.txt`. This stage did **not** change the KPI module or the KPI tests ("Do not modify unrelated KPI functionality").

### 2.4 Migration integrity (029 and 031): established, so the stage is not blocked

Three throwaway databases were built with the real `migrate.php`:

| Test | Result |
|---|---|
| A. Fresh install with the current files | 31 migrations, exit code 0 |
| C. Fresh install with the approved files only (approved 029, no 031) | 30 migrations, exit code 0 |
| B. The approved chain, seeded, with role grant / revoke overrides, then upgraded with the current files | Only 031 ran; a second run reported "Nothing to migrate". Schema A compared with upgraded B: **0 differing lines**. Application rows and role defaults are identical once CR line endings are ignored. Overrides were preserved; only the description text of three portal rows changed. Re-applying 031 by hand changed nothing (schema, data and uuids). |
| C compared with A | Only additions: 3 nullable columns and 2 unique keys on `applications` |

Conclusion: a fresh install and an upgraded install end up with the same schema, and the upgrade keeps existing data. Database safety for this project's chain is established, so the stage proceeded. The risks are listed as W1–W3 in §9.

### 2.5 The local development database is shared with another project (read-only inspection)

The user's local database `tst_partner_platform` holds 39 migrations: this project's and the sibling project's are mixed. Examples are the sibling's `028_website_cms`, `029_cms_phase2`, `030_iso_workspace`, `031_organizations` and `032_applications_entitlements` up to `035`.

- This project's `028_user_roles`, `029_application_access`, `030_website_enquiries` and `031_integrated_portal_catalogue` were applied there on 21 Dec, between 11:12 and 11:26.
- Its `applications` table has 10 older rows (`legacy_1`–`10`) plus the portal rows. The `admin` row is id 11 with scope `organization`; the others are ids 18–23 with scope `platform`.
- It has 8 role defaults, 0 user overrides and **0 courses**.
- The new `032_website_course_mapping.sql` has the same number as the sibling's `032_applications_entitlements.sql`. The filenames differ, so `migrate.php` treats them as different migrations.

This stage did not modify that database or the sibling project.

### 2.6 A side effect of my own exploration (content unchanged)

On 21 Dec at 13:41:38, a read-only exploration script of mine loaded `apps/website/build-i18n.cjs`. Loading that file rewrites `apps/website/dist/i18n-data.js`. The content is proven unchanged:

- regenerating it from the unchanged `content/vi.tsv` gives the same file;
- the hash (`b1babb7a1498…`) and size (1,999,275 bytes) are unchanged;
- compared with the pre-1.3.10 copy it has 58 additions and 0 removals, exactly as in the 1.3.10 report.

Only the modification time changed. The new catalogue builder deliberately does not load `build-i18n.cjs`.

## 3. Course audit (requirement 1)

**Platform catalogue**

- The production seeder creates no courses. Demo courses are seeded only when `APP_ENV` is `local` or `testing`; those are 13 demonstration courses priced in PKR.
- The user's local database has **0 courses**, and `lms_course_map` has 0 rows. The live database was not inspected, by design.
- So there is currently no real platform course a website course could be mapped to. Every website course is therefore **not linked**. Linking is a Super Admin task once the catalogue is loaded (§5.4).

**Website catalogue** (from `apps/website/dist`, read-only)

| Item | Count |
|---|---|
| Courses an enquiry form can name | **91**: 32 TST training courses (`training:<id>`) and 59 global courses (`global-<n>`) |
| …listed in the course-interest form | 91 (all) |
| …with a Vietnamese title different from the English one | 64 |
| …registered through the website course form (registration / quotation enquiry) | 82 |
| …registered on the NEBOSH registration page (tst.edu.vn learner system) | 8, all NEBOSH courses |
| …with no online registration | 1 (`global-156`, ABE Level 5 Diploma in Applied Financial Trading) |
| …with a published fee | **38** courses, 75 fee entries, **all USD**. No VND fee is published (every VND value is 0) and no PKR fee exists. |
| Duplicate English titles | 0 |
| Short courses (registered through the NEBOSH page; not offered in these forms) | 67, out of scope for enquiry mapping |
| Providers | TST, NEBOSH, IOSH, BCSP, Exemplar Global, IRCA, GWO, CPD, ECSI, ABE, QUALIFI, OTHM, ISEP |

`apps/website/config/course-platform-map.example.json` (59 global entries, `platformCourseId` null, regenerated by `build-seo.cjs`) was left unchanged. The platform's mapping lives in its own database (§5.4), because platform course ids differ between databases.

## 4. Course mapping table

All 91 website courses are listed below. Every course is **Not linked** today, because the platform has no real course to link to (§3).

- "Published fee" is what the website itself publishes; "—" means TST prepares a quotation.
- Courses on the NEBOSH page register in the tst.edu.vn learner system. That system is unchanged and stays authoritative for learner accounts.

| # | Website ref | Website course (VI title) | Provider / code | Registration path | Published fee (website) | Platform course |
|---|---|---|---|---|---|---|
| 1 | `training:hsw-managers` | Certificate in Health, Safety and Wellbeing for Managers ® <br>_Chứng chỉ an toàn, sức khỏe nghề nghiệp và Wellbeing dành cho quản lý ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 2 | `training:opex-process` | Certificate in Operational Excellence in the Process Industry ® <br>_Chứng chỉ vận hành xuất sắc trong an toàn công nghệ ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 3 | `training:hazop` | Certificate in Hazard and Operability (HAZOP) / Hazard Identification (HAZID) Studies ® <br>_Chứng chỉ Nghiên cứu khả năng vận hành và mối nguy (HAZOP) / Nhận diện mối nguy (HAZID) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 4 | `training:spill` | Certificate in Spill Response and Management ® <br>_Chứng chỉ Ứng phó và Quản lý tràn đổ ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 5 | `training:hira` | Certificate in Hazard Identification and Risk Assessment (HIRA) ® <br>_Chứng chỉ nhận diện mối nguy và đánh giá rủi ro (HIRA) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 6 | `training:loto` | Certificate in Control of Hazardous Energy Sources (LOTO) ® <br>_Chứng chỉ kiểm soát nguồn năng lượng nguy hiểm (LOTO) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 7 | `training:bbs` | Certificate in Behavior Based Safety (BBS) ® <br>_Chứng chỉ an toàn dựa trên hành vi (BBS) ®_ | TST | Website form (registration / quotation enquiry) | Classroom USD 300 | Not linked |
| 8 | `training:ergo` | Certificate in Musculoskeletal Health & Ergonomics ® <br>_Chứng chỉ sức khỏe cơ xương khớp và công thái học ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 9 | `training:machinery` | Certificate: Certified Machinery Safety Expert ® <br>_Chứng chỉ chuyên gia an toàn máy được chứng nhận ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 10 | `training:food-safety-l3` | Certificate in Supervising Food Safety (Level 3) ® <br>_Chứng chỉ giám sát an toàn thực phẩm (Cấp độ 3) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 11 | `training:culture` | Certificate in Safety Culture Change ® <br>_Chứng chỉ thay đổi văn hóa an toàn ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 12 | `training:investigation` | Certificate in Incident/Accident Investigation ® <br>_Chứng chỉ Điều tra sự cố/tai nạn ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 13 | `training:wellbeing` | Certificate in Working with Wellbeing ® <br>_Chứng chỉ Wellbeing tại nơi làm việc ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 14 | `training:leadership` | Certificate in Health & Safety Leadership Excellence ® <br>_Chứng chỉ lãnh đạo xuất sắc về an toàn và sức khỏe ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 15 | `training:stress` | Certificate in Managing Stress at Work ® <br>_Chứng chỉ quản lý căng thẳng tại nơi làm việc ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 16 | `training:fire` | Certificate in Fire Safety, Firefighting and Evacuation ® <br>_Chứng chỉ phòng cháy, chữa cháy và thoát nạn ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 17 | `training:pha` | Certificate in Process Hazard Analysis (PHA) ® <br>_Chứng chỉ phân tích mối nguy quá trình (PHA) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 18 | `training:environment` | Certificate in Environmental Sustainability Management ® <br>_Chứng chỉ quản lý bền vững môi trường ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 19 | `training:psm` | Certificate in Process Safety Management ® <br>_Chứng chỉ quản lý an toàn công nghệ ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 20 | `training:project` | Certificate in Advanced Project Safety Management ® <br>_Chứng chỉ quản lý an toàn dự án nâng cao ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 21 | `training:ppe` | Certificate in Personal Protection Equipment ® <br>_Chứng chỉ phương tiện bảo vệ cá nhân (PPE) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 22 | `training:equipment-rcfa` | Certificate in Equipment Root Cause Failure Analysis ® <br>_Chứng chỉ phân tích nguyên nhân gốc rễ hư hỏng thiết bị ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 23 | `training:fmea` | Certificate in Failure Modes and Effect Analysis ® <br>_Chứng chỉ phân tích dạng hư hỏng và tác động (FMEA) ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 24 | `training:emergency-explosion` | Certificate in Emergency Management and Explosion Prevention ® <br>_Chứng chỉ quản lý tình huống khẩn cấp và phòng ngừa nổ ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 25 | `training:industrial-explosives` | Certificate in Industrial Explosive Material Safety ® <br>_Chứng chỉ an toàn vật liệu nổ công nghiệp ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 26 | `training:pressure-boiler` | Certificate in Pressure Equipment and Boiler Operation ® <br>_Chứng chỉ vận hành thiết bị áp lực và lò hơi ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 27 | `training:first-aid` | Certificate in First Aid, CPR and AED ® <br>_Chứng chỉ sơ cấp cứu, CPR và AED ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 28 | `training:height-rescue` | Certificate in Working at Height & Emergency Rescue ® <br>_Chứng chỉ làm việc trên cao và ứng cứu ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 29 | `training:confined-rescue` | Certificate in Confined Space Entry & Emergency Rescue ® <br>_Chứng chỉ làm việc trong không gian hạn chế và ứng cứu ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 30 | `training:scaffolding` | Certificate in Scaffolding Safety ® <br>_Chứng chỉ an toàn giàn giáo ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 31 | `training:defensive-driving` | Certificate in Defensive Driving ® <br>_Chứng chỉ lái xe phòng vệ ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 32 | `training:emergency-team` | Certificate in Emergency Response Team Training ® <br>_Chứng chỉ đội ứng cứu khẩn cấp ®_ | TST | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 33 | `global-1` | NEBOSH Health and Safety at Work Award (HSA) | NEBOSH HSA | NEBOSH registration page (tst.edu.vn) | eLearning USD 310; Classroom USD 560 | Not linked |
| 34 | `global-2` | NEBOSH HSE Introduction to Incident Investigation (INV) | NEBOSH INV | NEBOSH registration page (tst.edu.vn) | eLearning USD 383; Classroom USD 643 | Not linked |
| 35 | `global-5` | NEBOSH International General Certificate in Occupational Health and Safety (GIC) | NEBOSH IGC | NEBOSH registration page (tst.edu.vn) | eLearning USD 912.5; Classroom USD 1,583 | Not linked |
| 36 | `global-7` | NEBOSH HSE Certificate in Process Safety Management (PSM) | NEBOSH PSM | NEBOSH registration page (tst.edu.vn) | eLearning USD 650; Classroom USD 1,208 | Not linked |
| 37 | `global-8` | NEBOSH Certificate in Fire Safety (FSC) | NEBOSH FSC | NEBOSH registration page (tst.edu.vn) | eLearning USD 787.5; Classroom USD 1,208 | Not linked |
| 38 | `global-9` | NEBOSH HSE Certificate in Health and Safety Leadership Excellence (HSL) | NEBOSH HSL | NEBOSH registration page (tst.edu.vn) | eLearning USD 383; Classroom USD 643 | Not linked |
| 39 | `global-10` | NEBOSH Level 6 International Diploma for Occupational Health and Safety Management Professionals (DI) | NEBOSH ID | NEBOSH registration page (tst.edu.vn) | eLearning USD 2,500; Classroom USD 3,750 | Not linked |
| 40 | `global-11` | NEBOSH Environmental Management Certificate (EMC) | NEBOSH EMC | NEBOSH registration page (tst.edu.vn) | — (quotation) | Not linked |
| 41 | `global-20` | IOSH Managing safely | IOSH MS | Website form (registration / quotation enquiry) | eLearning USD 312; Classroom USD 590 | Not linked |
| 42 | `global-22` | Certified Safety Professional® (CSP®) | BCSP CSP | Website form (registration / quotation enquiry) | eLearning USD 2,490; Classroom USD 3,600 | Not linked |
| 43 | `global-23` | Associate Safety Professional® (ASP®) | BCSP ASP | Website form (registration / quotation enquiry) | eLearning USD 1,100; Classroom USD 2,490 | Not linked |
| 44 | `global-25` | Exemplar Global ISO 9001:2026 Quality Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý chất lượng ISO 9001:2026_ | Exemplar Global EXAMPLAR9001 | Website form (registration / quotation enquiry) | eLearning USD 299; Classroom USD 499 | Not linked |
| 45 | `global-26` | Exemplar Global ISO 45001:2018 Occupational Health and Safety Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống an toàn, sức khỏe nghề nghiệp ISO 45001:2018_ | Exemplar Global EXAMPLAR45001 | Website form (registration / quotation enquiry) | eLearning USD 299; Classroom USD 499 | Not linked |
| 46 | `global-27` | Exemplar Global ISO 14001:2026 Environmental Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý môi trường ISO 14001:2026_ | Exemplar Global EXAMPLAR14001 | Website form (registration / quotation enquiry) | eLearning USD 299; Classroom USD 499 | Not linked |
| 47 | `global-29` | Exemplar Global ISO/IEC 27001:2022 Information Security Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý an toàn thông tin ISO/IEC 27001:2022_ | Exemplar Global EXAMPLAR27001 | Website form (registration / quotation enquiry) | eLearning USD 299; Classroom USD 499 | Not linked |
| 48 | `global-33` | Exemplar Global ISO/IEC 20000-1:2018 Information Technology Service Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý dịch vụ công nghệ thông tin ISO/IEC 20000-1:2018_ | Exemplar Global EXAMPLAR20000-1 | Website form (registration / quotation enquiry) | eLearning USD 300; Classroom USD 300 | Not linked |
| 49 | `global-34` | Exemplar Global ISO 22301:2019 Business Continuity Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý tính liên tục trong kinh doanh ISO 22301:2019_ | Exemplar Global EXAMPLAR22301 | Website form (registration / quotation enquiry) | eLearning USD 300; Classroom USD 300 | Not linked |
| 50 | `global-41` | CQI & IRCA ISO 45001:2018 Occupational Health and Safety Management System Lead Auditor <br>_CQI & IRCA Trưởng đoàn đánh giá Hệ thống quản lý an toàn, sức khỏe nghề nghiệp ISO 45001:2018_ | IRCA IRCA45001 | Website form (registration / quotation enquiry) | eLearning USD 399; Classroom USD 599 | Not linked |
| 51 | `global-42` | CQI & IRCA ISO 14001:2026 Environmental Management System Lead Auditor <br>_CQI & IRCA Trưởng đoàn đánh giá Hệ thống quản lý môi trường ISO 14001:2026_ | IRCA IRCA14001 | Website form (registration / quotation enquiry) | eLearning USD 399; Classroom USD 599 | Not linked |
| 52 | `global-43` | CQI & IRCA ISO 9001:2026 Quality Management System Lead Auditor <br>_CQI & IRCA Trưởng đoàn đánh giá Hệ thống quản lý chất lượng ISO 9001:2026_ | IRCA IRCA9001 | Website form (registration / quotation enquiry) | eLearning USD 399; Classroom USD 599 | Not linked |
| 53 | `global-44` | CQI & IRCA ISO 22000:2018 Food Safety Management System Lead Auditor <br>_CQI & IRCA Trưởng đoàn đánh giá Hệ thống quản lý an toàn thực phẩm ISO 22000:2018_ | IRCA IRCA22000 | Website form (registration / quotation enquiry) | eLearning USD 399; Classroom USD 599 | Not linked |
| 54 | `global-45` | CQI & IRCA ISO/IEC 27001:2022 Information Security Management System Lead Auditor <br>_CQI & IRCA Trưởng đoàn đánh giá Hệ thống quản lý an toàn thông tin ISO/IEC 27001:2022_ | IRCA IRCA27001 | Website form (registration / quotation enquiry) | eLearning USD 799; Classroom USD 999 | Not linked |
| 55 | `global-55` | GWO Basic Safety Training for Offshore <br>_GWO Huấn luyện an toàn cơ bản cho điện gió ngoài khơi_ | GWO GWOOffshore | Website form (registration / quotation enquiry) | eLearning USD 390; Classroom USD 590 | Not linked |
| 56 | `global-56` | GWO Basic Safety Training for Onshore <br>_GWO Huấn luyện an toàn cơ bản cho điện gió trên bờ_ | GWO GWOOnshore | Website form (registration / quotation enquiry) | eLearning USD 790; Classroom USD 990 | Not linked |
| 57 | `global-57` | GWO Sea Survival <br>_GWO Huấn luyện sinh tồn trên biển_ | GWO GWOSea | Website form (registration / quotation enquiry) | eLearning USD 399; Classroom USD 399 | Not linked |
| 58 | `global-95` | Diploma in Business Sustainability (Dipbusiness)® <br>_Văn bằng Phát triển bền vững trong kinh doanh (Dipbusiness)®_ | CPD Dipbusiness | Website form (registration / quotation enquiry) | eLearning USD 1,980; Classroom USD 3,300 | Not linked |
| 59 | `global-96` | Diploma in Environmental, Social and Governance (DipESG)® <br>_Văn bằng Môi trường, Xã hội và Quản trị (DipESG)®_ | CPD DipESG | Website form (registration / quotation enquiry) | eLearning USD 1,980; Classroom USD 3,300 | Not linked |
| 60 | `global-97` | Diploma in Corporate Governance (DipGovernance)® <br>_Văn bằng Quản trị doanh nghiệp (DipGovernance)®_ | CPD DipGovernance | Website form (registration / quotation enquiry) | eLearning USD 1,980; Classroom USD 3,300 | Not linked |
| 61 | `global-98` | CSRD Reporting (CSRD)® <br>_Báo cáo theo CSRD (CSRD)®_ | CPD CSRD | Website form (registration / quotation enquiry) | eLearning USD 419; Classroom USD 599 | Not linked |
| 62 | `global-114` | ECSI Standard First Aid, CPR, and AED <br>_ECSI Sơ cứu cơ bản, CPR và AED_ | ECSI SFA | Website form (registration / quotation enquiry) | eLearning USD 159; Classroom USD 259 | Not linked |
| 63 | `global-115` | ECSI Advanced First Aid, CPR, and AED <br>_ECSI Sơ cứu nâng cao, CPR và AED_ | ECSI AFA | Website form (registration / quotation enquiry) | eLearning USD 199; Classroom USD 299 | Not linked |
| 64 | `global-116` | ECSI Basic Life Support (BLS) for the Health Care Provider CPR (Professional) <br>_ECSI Hỗ trợ sự sống cơ bản (BLS) dành cho nhân viên y tế_ | ECSI BLS | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 65 | `global-124` | ABE Level 5 Diploma in Business Management and Leadership <br>_ABE Văn bằng Level 5 về Quản trị kinh doanh và Lãnh đạo_ | ABE 610/4744/2 | Website form (registration / quotation enquiry) | eLearning USD 1,750; Classroom USD 2,500 | Not linked |
| 66 | `global-126` | ABE Level 4 Diploma in Business Management <br>_ABE Văn bằng Level 4 về Quản trị kinh doanh_ | ABE 603/1572/6 | Website form (registration / quotation enquiry) | eLearning USD 990; Classroom USD 1,700 | Not linked |
| 67 | `global-127` | ABE Level 5 Diploma in Business Management <br>_ABE Văn bằng Level 5 về Quản trị kinh doanh_ | ABE 603/1596/9 | Website form (registration / quotation enquiry) | eLearning USD 1,380; Classroom USD 2,300 | Not linked |
| 68 | `global-128` | ABE Level 6 Diploma in Business Management <br>_ABE Văn bằng Level 6 về Quản trị kinh doanh_ | ABE 603/1600/7 | Website form (registration / quotation enquiry) | eLearning USD 1,980; Classroom USD 3,300 | Not linked |
| 69 | `global-156` | ABE Level 5 Diploma in Applied Financial Trading | ABE 603/3627/4 | No online registration | eLearning USD 1,380; Classroom USD 2,300 | Not linked |
| 70 | `global-qualifi-1` | QUALIFI Level 7 Diploma in Occupational Health and Safety Management | QUALIFI 610/2295/0 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 71 | `global-qualifi-2` | QUALIFI Level 7 International Diploma in Occupational Health and Safety Management | QUALIFI 603/5639/X | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 72 | `global-qualifi-3` | QUALIFI Level 7 International Diploma in Process Safety Management | QUALIFI 603/7608/9 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 73 | `global-othm-4` | OTHM Level 7 Diploma in Project Management | OTHM | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 74 | `global-qualifi-5` | QUALIFI Level 6 Diploma in Health and Safety Management | QUALIFI 610/2498/3 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 75 | `global-qualifi-6` | QUALIFI Level 5 Extended Diploma in Occupational Health and Safety | QUALIFI 610/6564/X | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 76 | `global-qualifi-7` | QUALIFI Level 6 Diploma in Occupational Health and Safety Management | QUALIFI 603/5226/7 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 77 | `global-othm-8` | OTHM Level 6 Certificate in Occupational Health and Safety | OTHM 603/5218/8 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 78 | `global-othm-9` | OTHM Level 7 Diploma in Environmental and Sustainability Management | OTHM | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 79 | `global-othm-10` | OTHM Level 7 Diploma in Occupational Health and Safety Management | OTHM 603/7782/3 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 80 | `global-othm-11` | OTHM Level 3 Technical Certificate in Occupational Health and Safety | OTHM 603/7346/5 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 81 | `global-othm-12` | OTHM Level 5 Certificate in Health and Safety | OTHM | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 82 | `global-othm-13` | OTHM Level 6 Diploma in Occupational Health and Safety | OTHM 603/5002/7 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 83 | `global-iosh-certificate-3` | IOSH Level 3 Certificate in Occupational Safety and Health Principles and Practice | IOSH 610/3188/4 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 84 | `global-iosh-diploma-6` | IOSH Level 6 Diploma in Occupational Safety and Health Leadership and Management | IOSH 610/2478/8 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 85 | `global-abe-leadership-3` | ABE Level 3 Foundation Diploma in Leadership <br>_ABE Văn bằng nền tảng Level 3 về Lãnh đạo_ | ABE 610/5391/0 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 86 | `global-abe-business-3` | ABE Level 3 Diploma in Business Management <br>_ABE Văn bằng Level 3 về Quản trị kinh doanh_ | ABE 610/5395/8 | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 87 | `global-isep-foundation` | ISEP Foundation Certificate in Sustainability and Environmental Management <br>_ISEP Chứng chỉ nền tảng về Phát triển bền vững và Quản lý môi trường_ | ISEP | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 88 | `global-isep-certificate` | ISEP Certificate in Sustainability and Environmental Management <br>_ISEP Chứng chỉ về Phát triển bền vững và Quản lý môi trường_ | ISEP | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 89 | `global-isep-managers` | ISEP Environmental Sustainability Skills for Managers <br>_ISEP Kỹ năng bền vững môi trường dành cho nhà quản lý_ | ISEP | Website form (registration / quotation enquiry) | — (quotation) | Not linked |
| 90 | `global-exemplar-27701` | Exemplar Global ISO/IEC 27701:2025 Privacy Information Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý thông tin riêng tư ISO/IEC 27701:2025_ | Exemplar Global TST-27701-LA | Website form (registration / quotation enquiry) | eLearning USD 300; Classroom USD 300 | Not linked |
| 91 | `global-exemplar-42001` | Exemplar Global ISO/IEC 42001:2023 Artificial Intelligence Management System Lead Auditor <br>_Exemplar Global Trưởng đoàn đánh giá Hệ thống quản lý trí tuệ nhân tạo ISO/IEC 42001:2023_ | Exemplar Global TST-42001-LA | Website form (registration / quotation enquiry) | eLearning USD 400; Classroom USD 400 | Not linked |

## 5. How course enquiries are routed

### 5.1 Recognition (requirements 2 and 10)

- The website course forms now send the course's website reference (`course_ref`, for example `global-20` or `training:bbs`). The server checks it against its own copy of the catalogue (`api/config/website_courses.json`).
- Without a usable reference, the course is recognised from its **exact** English or Vietnamese title (case, spacing and ® / ™ marks ignored). A title shared by two courses never decides.
- A malformed or unknown reference is ignored silently and never blocks an enquiry.
- **Fallback:** a course that cannot be recognised keeps the name exactly as typed. It is shown as "Not in catalogue", needs a quotation, and becomes a lead without a course whose notes keep the typed name.

### 5.2 Classification and regional pricing (requirements 3, 4 and 5)

| Form | Market / currency | Result |
|---|---|---|
| Course-interest form | any | `interest` |
| Course dialog | Vietnam, USD, published fee for the chosen course and format | `registration` (the fee is shown exactly as published) |
| Course dialog | Vietnam, VND | `quotation`. No VND fee is published today; any VND fee the website publishes later is used automatically after the catalogue is regenerated. |
| Course dialog | Pakistan, PKR | `quotation`, always. No PKR fee is published, and none is invented or converted. |
| Course dialog | Course without a published fee, quotation-only course, or unrecognised course | `quotation` |

- The server decides from its own catalogue. The "Listed fee" text the browser sends in the message is **not** trusted for classification.
- The markets keep their configured currencies: Vietnam offers VND and USD, Pakistan offers PKR.
- The dialog's "Blended learning + onsite practical" label (GWO courses) maps to the eLearning fee.
- Existing enquiries were classified once by migration 032, using the rule the 1.3.10 forms already wrote into the message: `registration` when a listed fee was stated and the currency is not PKR, otherwise `quotation`.

### 5.3 Central inbox, assignment and CRM (requirements 6, 7, 8 and 9)

- **Inbox:** every course enquiry still arrives in the central Super Admin inbox, unassigned.
  - Rows show the request type, the course and a warning when the course is not linked or not recognised.
  - New filters: **Course request** (interest / registration / quotation) and **Platform course → Course not linked**. Both are kept in the page URL.
  - The drawer's new **Course** section shows the course, the name as written, the website reference and provider, the format, the published fee (or "Quotation"), the platform course, the registration path and a plain fee note.
- **Assignment:** the existing rule is unchanged; any active sales agent account is eligible, including agents on leave.
  - The assign dialog now also says which course the new lead will get, or why it gets none.
  - The new lead gets the linked platform course only while that course is **active**, the CRM's own rule for a lead's course.
  - The lead notes carry a course line, for example: "Course: IOSH Managing safely · website course global-20 · Registration at a published fee · format Classroom · published fee USD 590.00 · platform course T12A-…".
  - The audit record adds the website reference and the platform course code.
- **Duplicate prevention:** unchanged.
  - Identical resubmissions are merged; the course reference is not part of the duplicate fingerprint.
  - A contact with an open lead cannot get a second one (409 `existing_lead`), and the Super Admin links the enquiry to that lead instead.
  - A linked lead **keeps its own course**; the new enquiry's course line is added to its activity.
  - A later change of a course link never rewrites existing leads.
- **CRM display:** the sales agent's lead details (`GET /api/sales/leads/{id}`, existing ownership check) add `websiteEnquiries`. These list the enquiry number, type, source "Website", source page, market, currency, course (title, as written, recognised, platform course), request, format, published fee or quotation note, preferred date, seats and received time.
  - They hold no contact data, message, uuid or IP data.
  - The lead drawer shows them in a new **Website enquiry** section. When the lead has no platform course, the drawer shows the website course name instead of an empty value.

### 5.4 Course mapping (Super Admin)

- `GET /api/enquiries/courses` (`enquiries.view`) lists the 91 website courses with their link, published fees, formats, registration path, who linked them and when, and their enquiry counts. It also lists the platform courses that can be linked (any status except archived) and a summary.
- `PUT /api/enquiries/courses` with body `{ref, courseId | null}` (`enquiries.edit`, CSRF) links a website course to an **existing** platform course, or unlinks it.
  - Archived or missing courses, unknown references and malformed input are refused with 422.
  - Every change is audited as `enquiries.course_mapped`, recording the website course, the course and the previous course.
  - Saving the same link again writes nothing.
- The reference goes in the body because references contain `:` and the router does not decode route parameters.
- Deleting a platform course unlinks it (`ON DELETE SET NULL`).
- All routes are Super Admin only: `auth:super_admin` plus `enquiries.*` permissions, which no other role can hold.

### 5.5 Requirements traceability

| # | Requirement | Where |
|---|---|---|
| 1 | Audit courses and website listings | §3; `apps/website/build-course-catalogue.cjs` |
| 2 | Map website courses to existing platform course IDs | §5.4; `website_course_map`; no invented ids |
| 3 | Vietnam and Pakistan markets | §5.2; existing market config |
| 4 | VND, USD and PKR without inventing prices | §5.2; published fees only; PKR quotation; expected value 0 |
| 5 | Classify interest / registration / quotation | §5.2; `course_request` |
| 6 | Central Super Admin inbox | §5.3 (unchanged routing plus course filters) |
| 7 | Assign to eligible sales agents | §5.3 (existing rule) |
| 8 | Keep CRM lead creation and duplicate prevention | §5.3; suites in §7 |
| 9 | Course details and enquiry source in CRM | §5.3 (`websiteEnquiries`, lead drawer) |
| 10 | Safe fallback for unmapped courses | §5.1, §5.3 |

Learner system: tst.edu.vn stays authoritative. No learner account is created or migrated, and learner sign-in and registration are unchanged. NEBOSH courses still go to the tst.edu.vn registration page.

## 6. Files and migrations changed

### 6.1 New files

| File | Purpose |
|---|---|
| `apps/platform/api/database/migrations/032_website_course_mapping.sql` | New table `website_course_map` (one row per website reference; `course_id` FK `ON DELETE SET NULL`; `mapped_by`, `mapped_at`). Two nullable columns on `website_enquiries`: `website_course_ref` (indexed) and `course_request` (ENUM). Additive and conditional; one-time classification of existing course enquiries. |
| `apps/platform/api/database/rollbacks/032_website_course_mapping.rollback.sql` | Manual rollback: drops the table, the key and the two columns, and removes the `schema_migrations` row |
| `apps/platform/api/app/Services/Enquiries/WebsiteCourses.php` | Catalogue, recognition, classification, published fees, course view, CRM note line, mapping API |
| `apps/platform/api/config/website_courses.json` / `website_courses.php` | The website catalogue as the platform sees it (generated; no secrets), and its loader |
| `apps/website/build-course-catalogue.cjs` | Builds that file from the website, read-only. `--check` fails when it is out of date (wired into the unit tests). |
| `apps/platform/src/components/super-admin/enquiries/CourseMappingSheet.tsx` | Course mapping sheet |
| `apps/platform/tests/website-courses.test.php` / `.cjs` | Unit tests (§7.1) |
| `scripts/test-course-mapping-phase1312.cjs` | End-to-end API suite (§7.2) |
| `scripts/test-course-mapping-browser.cjs` | Browser suite (§7.3) |

### 6.2 Changed files (all backed up first; §10)

| File | Change |
|---|---|
| `api/app/Services/Enquiries/EnquiryValidator.php` | Accepts an optional `course_ref` on course forms (format-checked; dropped silently if malformed) |
| `api/app/Services/Enquiries/EnquiryIntakeService.php` | Stores the recognised `website_course_ref` and `course_request`. Duplicate fingerprint, rate limits and response unchanged. |
| `api/app/Services/Enquiries/EnquiryService.php` | Inbox course fields and `request` / `course=unlinked` filters, detail `course` / `leadCourse`, lead course on assignment, course line in lead notes and activity, audit metadata, `forLead()` for the CRM |
| `api/app/Controllers/EnquiryController.php`, `api/routes/api.php` | Two Super Admin mapping routes, registered before `/api/enquiries/{id}` |
| `api/app/Services/SalesLeadService.php` | Lead details add `websiteEnquiries` (additive) |
| `src/api/enquiries.ts`, `src/hooks/useEnquiries.ts`, `src/api/sales.ts` | Types and calls (additive, optional fields) |
| `src/components/super-admin/enquiries/EnquiryInbox.tsx`, `EnquiryDrawer.tsx`, `AssignEnquiryDialog.tsx`, `EnquiriesPage.tsx`, `enquiryMeta.ts`; `src/routes/_shell.enquiries.tsx` | Course line, filters, Course section, assignment course outcome, Course mapping button, URL state. The existing assignment wording is unchanged. |
| `src/components/sales-agent/leads/LeadDrawer.tsx` | "Website enquiry" section; course fallback |
| `apps/website/dist/enquiry-forms.js` | The course dialog and the course-interest form send `course_ref`. The reference comes from the chosen option's position, so it is correct on Vietnamese pages too. Module version 1.3.12. No design or behaviour change. |
| `apps/website/site-template.html` and **501 generated pages** | Cache tag `enquiry-forms.js?v=20261221-1310` → `20261222-1312`, rebuilt with `node build-seo.cjs`. Verified: the 501 pages differ from the backup only in that tag. The file count is unchanged (1,439). `course-platform-map.example.json` and `i18n-data.js` are byte-identical. |
| `apps/website/verify-enquiry-forms.cjs` | `course_ref` added to the list of fields the website may send |

Not changed: migrations 029 and 031, the KPI module, `wesafety-platform-integrated.js`, the learner system, `.env` files, the earlier test suites and the sibling project.

### 6.3 Migration 032 — tested on throwaway databases only

- Applied with the real `migrate.php`.
- The classification of existing rows was checked on test rows: a listed fee became `registration`, PKR became `quotation`, an interest row became `interest`, and a contact row stayed NULL. The PKR rule (`currency <> 'PKR'`) was added after that first test; the migration then applied without error to all 7 test databases built from the final file.
- The schema difference was only the new table, the two columns and the index.
- The rollback script restored the earlier schema exactly, and re-applying gave the same schema.
- **Not applied to any production database.**

## 7. Test results (actual runs)

All runs used throwaway local databases (`tst_*_p1312`, since dropped) and local test servers:

- Mail delivery was off in every run.
- Public intake was switched on only in the test servers' own process environment, never in `.env`.

Result files:

- `docs/architecture/phase-1-3-12-api-test-results.json`
- `docs/architecture/phase-1-3-12-browser-results.json`
- `docs/architecture/phase-1-3-12-regression-*.json`: copies of each earlier suite's output from this run.

The earlier stages' own result files and backup exports were put back afterwards and verified byte-identical (319 files and 5 exports).

### 7.1 New tests for this stage

| Suite | Checks | Result |
|---|---|---|
| **Unit:** `apps/platform/tests/website-courses.test.php`, run by `website-courses.test.cjs`, which also runs `build-course-catalogue.cjs --check`. Covers the catalogue, recognition, classification, fees, the CRM line, the no-catalogue fallback and the validator. | 69 | **69 / 69.** The first run had 1 failure, from a wrong expectation in the new test: a trailing newline is trimmed, not rejected. The test now checks trimming explicitly and includes two malformed references. |
| **API end-to-end:** `scripts/test-course-mapping-phase1312.cjs`. Sections: A, catalogue and mapping (30); B, intake classification and regional pricing (17); C, inbox details, filters and fallback (16); D, assignment and duplicates (20); E, CRM (8); F, deleted course (1); setup and cleanup (3). | 95 | **95 / 0**, twice: in development and in the regression pass. The first run gave 92 / 2, from two wrong expectations in the new suite: a forged reference that names a real catalogue course with a published fee is correctly a registration. The expectations were corrected, and a check was added that classification comes from the catalogue, not from the browser's message. |
| **Browser:** `scripts/test-course-mapping-browser.cjs`. Covers the inbox course line and request filter, the drawer's Course section, the assign dialog's course line, assignment, linking and unlinking in the Course mapping sheet, the sales agent's lead drawer, access, storage and page errors. | 24 | **24 / 0.** The first run stopped at its first page: Vite took longer than 30 s to compile `/admin` on first load. After the routes were warmed, it gave 24 / 0. |

### 7.2 The brief's test list

| Brief item | Covered by |
|---|---|
| Course mapping | API section A (30 checks); browser link and unlink in the mapping sheet; unit tests |
| Regional pricing | API section B: a USD published fee gives a registration; PKR gives a quotation; VND without a published fee gives a quotation. The detail view shows the fee exactly as published. The lead value stays 0. |
| Missing mappings | An unrecognised course is kept as typed (B, C). A lead without a course gets the reason (D, E). The `course=unlinked` filter (C). A deleted platform course is unlinked (F). Unit: fallback when there is no catalogue. |
| Enquiry classification | API section B (17 checks); unit tests |
| Assignment | API section D: both active sales agents are eligible, and assignment creates one lead with the active platform course. Browser: assign dialog. |
| Duplicate prevention | An identical resubmission is merged (202, duplicate count 1). A changed course reference alone does not create a second enquiry. A second open lead for the same contact is refused (409 `existing_lead`, naming the lead). |
| CRM integration | API section E (8 checks): the agent sees the course, request type and source, and no contact data; another agent gets 404. Browser: lead drawer. |

### 7.3 Regression: every earlier suite (run on 22 December 2026)

| Suite | This run | 1.3.11 baseline |
|---|---|---|
| Portal integration API / browser (1.3.5) | 65 / 0; 19 / 0 | 65; 19 |
| Permissions API / browser (1.3.4) | 102 / 0; 27 / 0 | 102; 27 |
| Application access API / browser / migration (1.3.3) | 74 / 0; **13 / 1** (twice; see below); 13 / 0 | 74; 14; 13 |
| Team roles API / browser (1.3.2) | 76 / 0; 9 / 0 | 76; 9 |
| Admin portal API / browser (1.3.1) | 114 / 0; 35 / 0 | 114; 35 |
| Security, integration | 124 / 0 | 124 |
| Security phase 1, with Apache | 255 / 0, 4 warnings | 255, the same 4 warnings |
| Unit tests (`node --test`) | 85 / 85 | 83, plus the 2 new test files |
| TypeScript (`tsc --noEmit`) | clean | clean |
| Enquiry admin API / browser (1.3.9) | 105 / 0; 62 / 0 | 105; 62 |
| KPI API (1.3.6) | 47 / 2 | 47 / 2, the same two checks |
| KPI browser (1.3.6) | 70 / 4 on the re-run; the first run stopped at its first page | 70 / 4, the same four checks |
| Enquiries (1.3.8) | 128 / 0 | 128 |
| Website forms (1.3.10) | 166 / 0 | 166 |
| Enquiry notifications (1.3.11) | 111 / 0, 1 observation | 111, the same observation |
| Course mapping (1.3.12) | 95 / 0 | new |
| Website self-checks (`apps/website/verify*`, 14 scripts) | 10 pass, 4 fail | The same 4 fail with identical output, from stale, pre-existing expectations: `verify`, `verify-seo`, `verify-i18n`, `verify-registration`. `verify-enquiry-forms` passes 400 checks, including the new `course_ref` field. |

**Failure investigations**

- **Application access browser suite (1.3.3): 13 / 1, reproduced in an unchanged re-run.**
  - The failing check: "signing in again shows the access-denied message and stays on the sign-in page".
  - **Cause:** a timing margin in the 1.3.3 test, not a product defect.
    - The test waits a fixed 1.5 s after the sign-out navigation, then submits the sign-in form.
    - In this run, `/login` took about 1.9 s to hydrate. The click therefore came before the app's JavaScript was attached.
    - The browser did a plain form submission instead of the app's API call; the URL became `/login?` (an empty GET submission of the form).
  - **Evidence that the feature works:** an instrumented scratchpad copy of the test, which adds only logging (about 0.2 s), passed 14 / 14. In that run the API answered the sign-in with 403, and the access-denied message appeared as designed.
  - **Not caused by this stage:**
    - Of the files this stage changed, `/login` loads four: `api/enquiries.ts`, `api/sales.ts`, `enquiryMeta.ts` and `_shell.enquiries.tsx`. They gained types and constants only, with no new imports.
    - Every suite ran about 30–40 % slower than in 1.3.11. Examples: TypeScript 151 s against 111 s; the API-only permissions suite 152 s against 114 s. About 1.9 GB of 16 GB memory was free while other applications ran.
  - I did not change the test, because changing an earlier stage's test needs approval.
  - Evidence: `phase-1-3-12-regression-browser133.json` (first run) and `…-browser133-rerun.json` (re-run).
- **KPI browser suite (1.3.6): the first run gave 0 / 1.**
  - Its first page (`/login`, waiting for network idle) timed out after 30 s on the freshly started Vite, so nothing was tested.
  - After one browser load to compile the client modules, the unchanged re-run gave 70 / 4: the same four failures as in 1.3.11.
  - Evidence: `phase-1-3-12-regression-kpibrowser136-rerun.json`.
- **KPI API 47 / 2 and KPI browser 70 / 4** come from the outside change to `tst-kpi-module.js` (§2.2, W1):
  - writes to `/api/team` and `/api/affiliates`;
  - new sidebar entries;
  - an editable Employees page.

  The results are identical to 1.3.11 and not caused by this stage.
- **API error log:** the runs added 33 entries.
  - Almost all are expected test conditions: rate limits, Turnstile outages, intake misconfiguration, and mail failures from the 1.3.11 suite.
  - One is a `PDOException` (table `applications` missing) at 15:02:09 UTC. It happened inside the 1.3.3 migration suite's run, which removes and re-creates that table. The 1.3.11 regression run logged the same exception during the same suite.
  - None of the entries comes from code changed in this stage.

## 8. Security findings

All new code was reviewed against the standing rules from Stages 1.3.4–1.3.11:

- **Authorization:**
  - The two mapping routes are `auth:super_admin` plus `can:enquiries.view` / `can:enquiries.edit`; the write needs CSRF.
  - Anonymous visitors get 401. Admin, support, finance, marketing, sales agent, affiliate and learner accounts get 403, with nothing stored. Forged role / permission headers change nothing. (Suite §7.2 A.)
  - The CRM addition runs only after the existing lead-ownership check: another agent gets 404 and sees nothing.
- **Input handling:**
  - Website references must match a strict pattern *and* exist in the server's catalogue.
  - Course ids must be positive integers of existing, non-archived courses.
  - All queries are parameterised. The only interpolated SQL fragments are fixed constants.
  - A forged or malformed `course_ref` from the public form is dropped. It cannot add a course, change a price or bypass duplicate checks.
- **No trust in browser values:** classification and fees come from the server's catalogue only, not from the "Listed fee" text or any client field.
- **Privacy:**
  - The course catalogue holds public website data only.
  - The CRM entries carry no contact data, message, uuid, IP hash or fingerprint.
  - Audit metadata holds references and codes only.
  - Enquiry audit entries remain hidden from Admin-portal staff.
  - Retention anonymisation (Stage 1.3.8) still clears the typed course name with the other personal fields. It keeps the website course reference and request type: catalogue data, not personal data, kept for course statistics.
  - The temporary Apache refuses the new config and migration files (404 / 403).
- **No price invention:** the CRM lead value stays 0; PKR is always quotation.
- **No new public endpoint.** The phase-1 security suite's reviewed list of public routes is unchanged.
- **No new dependency.** No secrets were added or printed.

No security defect was found in this stage's code.

## 9. Blockers and warnings

**No blockers.**

**Needs an owner decision**

- **W1. Outside changes (§2.2): migration 029 edited after being applied, new migration 031 without a rollback, the KPI module and the Central Dashboard menu.** I did not modify them.
  - Integrity is established for fresh and upgraded installs (§2.4).
  - Recommendation: confirm who made them; add a rollback for 031; never edit an applied migration again (create a new one); approve or revert the KPI / menu scope change.
- **W2. `migrate.php` has no checksums.** An edited migration goes unnoticed on databases that already applied it. Recommend storing a checksum in `schema_migrations` in a later stage.
- **W3. The shared local development database (§2.5).** Two projects' migration chains run in one database, and both now have a migration numbered 032 (different filenames). Recommend separate local databases.
- **W4. Platform catalogue is empty.** Until real courses exist in the platform, every website course stays "not linked" and leads are created without a course; the website course is kept in the notes and the CRM view. The Super Admin links courses in **Enquiries → Course mapping** once the catalogue is loaded.
- **W5. No VND fees are published on the website.** Vietnam / VND course-dialog enquiries are therefore all quotations. After the website starts publishing VND fees, regenerate the catalogue with `node apps/website/build-course-catalogue.cjs`; the unit test fails until that is done.
- **W6. The catalogue copy must follow website changes.** `api/config/website_courses.json` is generated from the website. A website course change needs a regeneration and redeploy of that file, or new courses are treated as unrecognised (safe fallback).

**Carried over / test-run notes**

- **W7. Application access browser check (1.3.3): one timing failure, reproduced twice** (§7.3).
  - The check's fixed 1.5 s wait is too short when `/login` hydrates slowly. The instrumented run, with about 0.2 s more margin, passed.
  - Recommendation: in a later stage, replace the fixed waits in the browser suites with a wait for the page to hydrate. This needs approval, because it changes an earlier stage's test.
- **W8. The KPI suites still fail 2 + 4 checks** because of the outside KPI module change (W1). Unchanged since 1.3.11; they clear only when the owner approves or reverts that change and the suites are updated or the module restored.
- **W9. Website self-checks:** 4 of 14 fail exactly as before (`verify`, `verify-seo`, `verify-i18n`, `verify-registration`). Their expectations predate Stage 1.3.10 and are stale. This stage did not touch them.
- **W10. Security phase 1: 4 pre-existing warnings.**
  - The session cookie has no Secure flag on local HTTP; production forces it.
  - The local Apache serves `/start-dev.cjs`, `/apps/website/local-server.cjs` and `/package.json` outside the proxy gate.

  Unchanged since Stage 1.1. A deployment must not expose these files.
- **W11. Public intake was switched on only inside throwaway test servers**, through those processes' environment. `PUBLIC_ENQUIRIES_ENABLED` stays off in the project configuration. Mail delivery was off in every run, and no email was sent.

## 10. Backups

All backups are under `backups/phase-1.3.12-course-mapping-2026-12-21/`.

- **Changed files:** `files/` holds 26 pre-change files.
  - `MANIFEST.sha256` sits in the backup folder, with paths relative to `files/`. It verified OK again after all test runs.
  - 21 of the files changed in this stage. The other 5 were backed up as a precaution and are unchanged.
  - To restore, copy them back over the workspace.
- **Website dist before the rebuild:** `website-dist-before.tar.gz` and `website-dist-before.sha256` (1,439 files). The archive was extracted again after the tests and matches its checksum list.
- **Database structure before the change:** `database/schema-before-1.3.12.sql`, a structure-only dump of a fresh 31-migration install (69 tables). Rollback script for 032: `api/database/rollbacks/032_website_course_mapping.rollback.sql`.
- **Preflight baselines:** `preflight/029_application_access.approved-1.3.3.sql`, `preflight/tst-kpi-module.approved-1.3.6.js`, `preflight/wesafety-platform-integrated.approved-1.3.6.js` and `preflight/kpi-diff-vs-approved.txt`.
- **Test data exports** (synthetic data only):
  - `test-data-export.json` (API suite) and `browser-test-data-export.json` (browser suite).
  - `regression-exports/`: what the earlier enquiry suites exported during the regression pass. The file name prefix is the step after which each file was captured, and some files are repeat copies. The earlier stages' own backup exports were restored byte-identical.
- **Regression evidence:** `docs/architecture/phase-1-3-12-regression-*.json`, including the re-runs `…-browser133-rerun.json` and `…-kpibrowser136-rerun.json`.
- **New files** (§6.1) can be removed to roll back the code. If 032 was applied, run its rollback script.

## 11. Restrictions

| Restriction | Status |
|---|---|
| No Base.vn integration | Kept |
| No new CRM | Kept: existing leads, activity and ownership rules |
| No invented course IDs or prices | Kept: nothing pre-linked; published fees only; PKR quotation; expected value 0 |
| Do not enable public intake | Kept: `PUBLIC_ENQUIRIES_ENABLED` unchanged (off); switched on only inside throwaway local test servers |
| Do not send live emails | Kept: mail delivery off in every test; no email sent |
| Do not deploy | Kept |
| Do not modify unrelated KPI functionality | Kept: KPI module and tests untouched |
| Learner system: no duplicate accounts, no migration, no login / registration change | Kept |
| Back up changed files and database structures | Done (§10) |

## 12. Final status

**PASS WITH WARNINGS**

- **All ten requirements are implemented and tested** (§5.5, §7.2).
  - New tests: unit 69 / 69, API 95 / 0, browser 24 / 0.
  - Every earlier suite matches its Stage 1.3.11 baseline, with one exception: the 1.3.3 browser check's timing failure (W7). It is explained, and the feature passes with 0.2 s more margin.
  - The KPI failures (W8) and website self-check failures (W9) predate this stage and are unchanged.
- **No security defect was found** (§8). Authorization, CSRF, input validation and privacy rules are kept, and there is no new public route.
- **Owner decisions are needed before go-live:**
  - W1: the outside changes to migrations 029 and 031, the KPI module and the dashboard menu.
  - W4: the empty platform course catalogue. No website course can be linked until real courses exist.
- **Migration 032** was applied only to throwaway test databases. It was not applied to any shared or production database.
- **Public intake stays off.** No email was sent. Nothing was deployed.

**Clean-up after testing**

- All test servers and the temporary Apache I started were stopped, by recorded process ID.
- The user's Apache and MariaDB were not touched.
- The nine `tst_*_p1312` test databases and six test users were dropped by name. The shared `tst_partner_platform` databases were only read.
- The scratchpad files that held test credentials were deleted.
- The protected outside files (migrations 029 and 031, `tst-kpi-module.js`, `wesafety-platform-integrated.js`) still have their preflight hashes.
- `routeTree.gen.ts`, `dist/i18n-data.js` and the example course map are unchanged.
