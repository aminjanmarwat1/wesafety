# Bàn giao IT — WeSafety / TST Education

Ngày: 14/10/2026. Cập nhật: workflow phỏng vấn tinh gọn với 18 câu hỏi sẵn. Phạm vi bản bàn giao: Evidence Based Assessment, thư viện câu hỏi và Interview Session. Mã nguồn trong gói là mã thực tế của app, không chỉ là hình giao diện.

## 1. IT tiếp nhận như thế nào

1. Giải nén toàn bộ gói; đọc tài liệu này trước khi sửa mã.
2. Đưa mã vào repository Git do TST quản lý và tạo nhánh phát triển. Gói tải xuống không cấp quyền sửa Site đang chạy hoặc dữ liệu production.
3. Dùng Node theo `package.json` (>=22.13.0). Cài dependency theo lockfile đã có. `npm run install:ci` là script cài đặt của dự án; xem `scripts/install-ci.mjs` trước khi chạy trên hạ tầng IT.
4. Chạy các kiểm tra liệt kê ở mục 7. Chạy `npm run build`.
5. Chuẩn bị môi trường staging riêng. Backend dùng Cloudflare Workers, D1 (`DB`) và R2 (`BUCKET`); cần bindings, xác thực và chủ sở hữu riêng. Không dùng dữ liệu production để test.
6. IT rà soát bảo mật, thử workflow trên trình duyệt và cho TST nghiệm thu trước khi triển khai production. TST quản lý quyền repository và deployment riêng; không gửi token qua chat hoặc tài liệu.

Có thể dùng ChatGPT/Codex để hỗ trợ code. Prompt nên cấp cùng repository, yêu cầu đọc tài liệu này, giữ nguyên hợp đồng dữ liệu và chạy kiểm tra. Công cụ AI không thay trách nhiệm review của IT.

## 2. Workflow đã triển khai

Các bước Diagnose:
- CultureSAFE Assessment Plan
- CultureSAFE Assessment
- Evidence Based Assessment
- CultureSAFE Assessment Results
- CultureSAFE Report

Evidence Based Assessment có Collect / Verify và 4 loại nguồn: Interviews, Incident Reports, Documents, Observations.

Collect dùng danh mục riêng theo loại nguồn; Verify dùng 6 nhóm văn hóa / 18 nội dung / 322 tiêu chí nguồn. Một tiêu chí có một kết quả, dù liên kết nhiều loại nguồn.

Interview:
- Create interview session: nhập assessor, nhóm/mã người tham gia, số lượng, ngày, giờ bắt đầu-kết thúc, múi giờ, địa điểm, phòng/bộ phận, Individual/Group, On-site/Online.
- Bộ hướng dẫn có sẵn 18 câu hỏi tiếng Anh theo 6 nhóm/18 nội dung. Chọn Topic và câu hỏi trong danh sách; câu trả lời là ô nhập chính. Ví dụ/ghi chú là phần tùy chọn; Advanced evidence links được thu gọn. Nội dung văn hóa của câu hỏi hướng dẫn được điền sẵn, không phải một kết luận level.
- Save response hoặc Save & Next question. Thông tin buổi chỉ nhập một lần. Một session/question có tối đa một bản ghi đang hoạt động; sửa dùng cùng source ID.
- Bản nháp câu trả lời lưu ở sessionStorage trong phiên trình duyệt. Chỉ Save response mới đưa vào workspace và đồng bộ.
- Verify đối chiếu phỏng vấn với các nguồn khác, ghi Met/Not met/Insufficient evidence, liên kết nguồn, lý do và giới hạn.
- Step 4 tổng hợp khảo sát và bằng chứng để ghi nhận quyết định/review. Không ghi hai kết luận song song ở Collect và Verify.

## 3. File cần hiểu trước khi sửa

| File | Trách nhiệm |
|---|---|
| public/index.html | App legacy chính; các module Culture được inline trong closure lớn |
| public/culture-interview-guide.js | 18 câu hỏi TST theo 6 nhóm/18 nội dung, guide upgrade, UI tinh gọn, Next qua các danh mục |
| public/culture-interview-session.js | Session CRUD, inline response, bản nháp, upsert, sample và fingerprint metadata session |
| public/culture-evidence-iso.js | 12 danh mục/24 câu hỏi mặc định, thư viện CRUD, dropdown Collect/Verify, biểu đồ và source form |
| public/culture-evidence-layout.js | 4 nhóm nguồn, source metadata, icon/thẻ bước |
| public/culture-evidence-crud.js | Lưu/sửa/archive/restore nguồn; fingerprint; mở lại verification khi nguồn thay đổi |
| public/culture-method-upgrade.js | Workbook formulas, tiêu chí nguồn, kết quả bằng chứng, report |
| public/culture-decision-workspace.js | Tổng hợp khảo sát/bằng chứng, quyết định, bổ sung evidence và review |
| public/culture-workflow-ux.js | Canonical routes và shell 5 bước |
| public/culture-scale-migration.js + lib/culture-scale-policy.mjs | Đổi khảo sát sang A/D/N, lưu lịch sử theo thang cũ |
| public/culturesafe-reference.js | Công thức và tiêu chí từ file nguồn; không sửa trực tiếp để đáp ứng UI |
| scripts/sync-culture-upgrade.py | Đồng bộ các module vào public/index.html theo marker |
| lib/culture-service.mjs | API owner workspace, survey invitation, merge response version, evidence, R2/D1 |
| lib/tst-example-*.mjs | Dữ liệu mẫu giả lập và nâng cấp mẫu không ghi đè sửa đổi của user |

**Quan trọng:** module không được load như ES module độc lập. Chúng được inline trong main app closure. Sau khi sửa một file module Culture, chạy:

```sh
python3 scripts/sync-culture-upgrade.py
```

Không chỉnh phần inline rồi bỏ quên module nguồn. Có nhiều wrapper/override được áp dụng theo thứ tự; không di chuyển block tùy tiện. Kiến trúc hiện tại phù hợp giữ tương thích nhưng cần refactor có kế hoạch nếu IT phát triển dài hạn; không rewrite app trong lần tiếp nhận đầu tiên.

## 4. Hợp đồng dữ liệu

Workspace owner chứa `projects`; mỗi culture project chứa `cultureEvidence`.

```js
cultureEvidence = {
  interviewSessions: [{
    id, assessor, group, participantCodes, count,
    date, start, end, timezone, duration,
    location, area, format, mode,
    version, by, at, archived
  }],
  collectionLibrary: {
    version: 1,
    categories: [{id, kind, name, archived}],
    questions: [{id, kind, category, text, archived}]
  },
  sources: [{
    id, kind, title, date, scope, content,
    category, dimension,
    collectionCategory, collectionQuestion, questionSnapshot,
    role, reference, suggestedCriteria,
    sessionId, interviewResponse, recentExample, assessorNotes,
    version, by, at, archived, archivedAt
  }],
  ratings: {
    [criterionId]: {status, sources, sourceVersions, note, by, at}
  },
  conclusions: {/* dimensionId -> level/rationale/by/at */},
  requests: [], review: null, reviewSubmission: null,
  history: []
}
```

- `status`: Y=Met, N=Not met, U=Insufficient evidence.
- `category` của source là A1–A6, khác với `collectionCategory` riêng của từng loại nguồn.
- `suggestedCriteria` chỉ là liên kết gợi ý; không tự tạo rating Y.
- `sessionId` là reference tới session, không sao chép toàn bộ header vào từng response. Hàm `tstEvidenceSources` thêm snapshot session khi dựng nguồn đánh giá, vì vậy sửa header sẽ làm fingerprint đổi.
- Khi question template sửa, `questionSnapshot` đã lưu vẫn giữ nguyên.
- Session edit và source edit mở lại các ratings đã liên kết; independent review cũ bị vô hiệu.
- Archive session giữ lịch sử, archive câu trả lời liên quan và mở lại verification. Không xóa cứng dữ liệu.
- Source cũ không có `sessionId` vẫn ở Previous interview records. Không tự dựng giờ, assessor hoặc người tham gia cho dữ liệu cũ.
- Bản nháp dùng key `TST-INTERVIEW-DRAFT:<project>:<session>:<question>`; không phải bản ghi đã lưu trên server.

## 5. API và lưu trữ

Giữ nguyên owner-only authorization, kiểm tra origin, revision/CAS, instrument hash và scope survey invitation. Workspace API và R2 snapshot là cơ chế lưu app hiện tại; tính năng session không thêm một API công khai mới. Khảo sát dùng invitation riêng; không cấp quyền workspace cho người trả lời.

Workspace hiện có giới hạn 10 MB. Nếu lượng interview lớn, IT cần tách session/response thành bảng và pagination có migration rõ; không tăng giới hạn tùy tiện. File bằng chứng dùng luồng R2 có sẵn.

Không xuất dữ liệu owner, secrets, runtime database hay token trong gói source. Gói này không bao gồm backup dữ liệu production, credentials hoặc quyền deployment.

## 6. Phương pháp tính level — giới hạn cần giữ rõ

- Khảo sát hiện tại: Agree / Disagree / I don't know; không Skip, N/A hay câu mô tả maturity 5 lựa chọn.
- Câu trả lời cũ giữ nguyên thang và nằm trong history; không recode sang A/D/N.
- Reference engine giữ công thức workbook đã cấp. Mapping ngữ nghĩa giữa câu hỏi TST hiện tại và các vị trí nguồn phải được hoàn thiện và review trước khi dùng official survey result.
- Tiêu chí bằng chứng: tất cả tiêu chí black và hơn một nửa tiêu chí blue phải đạt để một scenario được hỗ trợ. Không giả định scenarios tích lũy.
- Không có cơ sở trong source đang dùng để tự floor Index thành level tổng thể. Không thêm quy tắc phân loại hoặc claim “validated” chỉ vì UI đã hoàn tất.
- Sample comparison và example interviews được đánh dấu SYNTHETIC, không phải kết quả thật của TST Education.

## 7. Kiểm tra tự động và nghiệm thu

```sh
node tests/culture-method-upgrade.cjs
node tests/assessment-library.cjs
node tests/culture-scale-policy.mjs
node tests/culture-response-history.mjs
node tests/culture-evidence-upload.mjs
node tests/tst-example-seed.mjs
npm run build
```

Checklist trình duyệt trên staging:
1. Create session; chọn assessor và participant codes; thử sai giờ và Individual với nhiều người.
2. Ghi câu trả lời Q1; đổi Q2 rồi quay lại Q1 trước khi Save: draft còn trong phiên trình duyệt.
3. Save Q1; sửa Q1 và Save lần hai: cùng source ID, không thêm bản trùng.
4. Save & Next đi đúng câu kế tiếp trong danh mục. Bộ 18 câu hỏi hướng dẫn chuyển tiếp liên tục qua danh mục; câu cuối thông báo hoàn tất.
5. Reload workspace đã đồng bộ: session và câu trả lời còn nguyên.
6. Liên kết response ở Verify; sửa session/header hoặc response: rating mở lại và review hết hiệu lực.
7. Archive session: dữ liệu không mất trong history, nguồn không còn dùng để hỗ trợ kết luận.
8. Câu hỏi mẫu sửa/xóa không làm mất snapshot trong response đã lưu.
9. User không có quyền không thể tạo/sửa; survey invitation không đọc được interview workspace.
10. Các nguồn legacy và báo cáo đã đóng băng vẫn còn; mẫu giả lập không ghi đè dữ liệu thật.
11. UI desktop/mobile, keyboard navigation và không có lỗi console; kiểm tra Chrome/Edge.

Đã kiểm tra logic qua VM và build ở môi trường phát triển. Browser QA thực tế chưa thực hiện trong phiên bàn giao này; IT cần hoàn tất checklist browser trước nghiệm thu.

## 8. Prompt gợi ý để IT dùng với Codex

“Đọc docs/IT-HANDOFF.md và các quy định repository. Tiếp nhận app WeSafety hiện tại, giữ dữ liệu và API owner-only, không thay công thức/tiêu chí xác định level. Kiểm tra Interview Session → Questions & Responses, source fingerprint và historical snapshots. Chạy các tests của tài liệu, thử staging trên trình duyệt. Chỉ sửa lỗi quan sát được; báo rõ thay đổi và giới hạn kiểm tra. Không deploy production trước khi TST nghiệm thu.”

## Cập nhật guide tinh gọn

`INTERVIEW_GUIDE_TEXT` là câu hỏi thu thập do TST thiết kế, không lấy nội dung questionnaire Excel và không claim bộ câu hỏi đã validated. Mỗi question `IG-AxDy` có `guideDimension`, dùng gợi ý tổ chức nguồn; không tự set rating. Guide upgrade thêm 6 categories/18 questions vào thư viện hiện có, không ghi đè câu hỏi user đã sửa hoặc đã archive. Các câu hỏi 12-category/24-prompt ban đầu vẫn được giữ; tổng defaults có 18 categories/42 prompts trên 4 loại nguồn. Guide quản lý qua phần Manage question library, ngoài màn hình tác nghiệp chính.

## Dữ liệu test phỏng vấn đầy đủ

`public/culture-interview-examples.js` bổ sung một lần 3 buổi giả lập Managers/Supervisors/Workers, mỗi buổi 18 câu trả lời đủ response, example, notes, reference và dimension (54 records). Marker `fullInterviewExampleVersion=1` tránh ghi đè hoặc tạo lại khi user đã sửa/xóa. Chỉ chạy khi project có `exampleData`; không áp dụng dự án thật. Các tiêu chí liên quan chỉ là gợi ý, không tự tạo kết quả Verify. Chọn session có mã SYN-FULL-M/S/W để test.

Màu các bước dùng theme tokens `--primary`, `--surface`, `--primary-soft`, `--muted`, `--ok`; bỏ màu phân biệt theo số bước, dùng màu để thể hiện trạng thái.

## Kiểm soát kỹ thuật theo loại nguồn

`public/culture-evidence-technical.js` định nghĩa metadata riêng cho Incident report / Document / Observation, lưu trong `source.assessmentDetails`; metadata tham gia fingerprint nguồn. Kết quả Y mới yêu cầu rationale. Rating Y cũ thiếu rationale không bị sửa trực tiếp trong history nhưng được xem là U khi đánh giá scenario hiện tại; báo cáo snapshot đã phát hành giữ nguyên. Form lưu thông tin kiểm tra, không tự suy diễn level từ trạng thái hành động/phiên bản tài liệu/số lượng quan sát.

## Chuẩn hóa bốn kỹ thuật

`public/culture-evidence-standard.js` định nghĩa hướng dẫn và output riêng cho từng loại nguồn. Observation có 3 focus: conditions/controls, system implementation, behaviour/interactions; trường responseToIssue bắt buộc nếu có deviation. Thư viện thêm 3 observation categories/6 prompts, giữ bản cũ. File upload dùng API đã có; source có evidenceFileId; chọn mới phải thuộc project files đã tải và chưa archived. Không tạo một điều tra sự cố thứ hai từ review. Controls quản lý thư viện được thu gọn ngoài màn hình tác nghiệp.

## Verify trực tiếp

`public/culture-evidence-verify.js` thay popup bằng form inline theo category/topic/scenario/criterion. Các nguồn chia 4 nhóm cùng lúc; linked và available được đếm riêng. Candidate theo dimension chỉ là gợi ý. Checkbox không tự set kết quả. Draft lưu sessionStorage theo project/criterion; Save gọi `tstEvidenceSave` với các gate hiện tại. Next đi qua criteria/scenarios trong dimension. Step 4 giữ một dimension conclusion.

## Correction: record-first Documents / Incident Reports

`public/culture-evidence-records.js` replaces question-filtered registers for customer documents/incident reports. Upload stores original file using the existing API and registers a pending-review source automatically; existing project file registration is idempotent. Review stores page/section and findings in `recordReview`; sources remain reusable. A Pending review upload cannot be used to confirm Y. Observation begins from activity/location and shows all observation records. Old prompt libraries remain optional. Browser upload/review testing is required on staging.

API upload/list/download đã được kiểm tra bằng mock D1/R2, giữ đúng bytes/filename và owner/project authorization. Không thay thế kiểm tra upload trên trình duyệt staging. Verify chỉ gợi ý sources từ Collect (record/workflow), cộng nguồn từng được liên kết trong history để giữ traceability.

## Unified workflow v2

`public/culture-evidence-unified.js` tạo cùng 4 tabs cho Collect/Verify. Non-interview header lưu tại collectionSessions (record set/observation session), mỗi ghi nhận nằm ở collectionFindings theo session/question và liên kết sourceIds. File/source giữ một ID; không upload lại cho mỗi câu hỏi. Observation tạo một source ID cho mỗi ghi nhận và cập nhật cùng ID khi sửa. Source snapshots chứa context/findings để fingerprint thay đổi khi header hoặc ghi nhận sửa.

Verify lưu sourceChecks theo source key, kèm fingerprint/basis/actor/date. “Verified for use” xác nhận nguồn đủ để xem xét, không có nghĩa criterion Met. Với workflowVersion=2, Met cần mọi nguồn liên quan có check hiện hành; scenario engine coi rating Y dựa trên check thiếu/stale là U mà không sửa lịch sử. Nguồn chưa có mã/truy xuất hoặc file Pending review không được xác nhận Verified for use.

Tiêu chí vẫn có một rating chung, phần shared criterion assessment dùng engine gốc; quyết định dimension chỉ tại step 4. Evidence register/History là hai điểm truy cập chung; dữ liệu/files/control review cũ ở History. Archive/restore session giữ findings và nguồn gốc, mở lại checks. Bản nháp collection/source-check nằm sessionStorage. Dữ liệu giả lập bổ sung 3 bộ/session với >=18 findings, không ghi đè bản ghi user.

## Question-level evidence workspace

Incident Reports, Documents and Observations display category questions in a table with status, linked evidence, Record findings / Evaluate update, Upload evidence and Link existing evidence. The editor opens under the table. Uploads use the existing project-scoped evidence API and file storage. Upload/reuse retains a question draft; Save / Save & Next completes the finding link. For document and incident questions the original source record is reused, never cloned per question. Observation photo/checklist references flow through the observation source into Verify. Upload does not verify a source or establish a culture criterion.
