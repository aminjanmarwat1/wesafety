# Kiểm tra bàn giao source v333 — 01/11/2026

Phạm vi: xuất source từ commit `63c888ca77fce257fe718be3ed79ff1795678989`, đối chiếu với metadata Sites version 333, chạy một nhóm kiểm thử có sẵn và kiểm tra tính toàn vẹn gói. Không thay đổi mã ứng dụng, không sửa test để làm chúng vượt qua, không triển khai phiên bản mới.

Môi trường kiểm tra: Node.js v24.22.1, Linux. Các kiểm thử dưới đây dùng VM hoặc mock storage; chúng không chứng minh dữ liệu production đã được kiểm tra.

| Lệnh kiểm tra từ source/ | Kết quả |
|---|---|
| `node tests/culture-scale-policy.mjs` | PASS — giữ lịch sử thang trả lời, synthetic cohort tách riêng, migration idempotent |
| `node tests/culture-response-history.mjs` | PASS — response được ghép theo đúng version, lịch sử baseline/pulse giữ câu trả lời gốc |
| `node tests/culture-evidence-upload.mjs` | PASS — upload/list/download bytes và filename, kiểm tra owner/project với mock D1/R2 |
| `node tests/assessment-library.cjs` | PASS — thư viện câu hỏi, CRUD/archives, report gates và formula fixtures |
| `node tests/tst-example-seed.mjs` | FAIL — tại dòng 13, fixture actor không có quyền mong đợi HTTP 403 nhưng nhận 500 |
| `node tests/culture-method-upgrade.cjs` | FAIL — tại dòng 155, test mong lỗi chứa `confirmed against current sources`; lỗi thực tế là `Report cannot be issued: ...` với danh sách điều kiện chưa đáp ứng |

Hai bài kiểm thử FAIL cần IT đối chiếu fixtures, điều kiện kiểm tra và hành vi thực tế trước khi sửa. Ghi nhận này không tự kết luận nguyên nhân là lỗi bảo mật hay lỗi phương pháp. Bài method-upgrade đã in nhiều PASS trước khi dừng ở assertion nói trên; tổng thể bài đó vẫn được ghi FAIL.

Không thực hiện trong lần xuất source: cài dependency, full production build, chạy dev server, browser QA, kiểm tra PDF/Word pagination hoặc kiểm tra database đang vận hành. Không được diễn giải các PASS trên thành nghiệm thu toàn ứng dụng.

Tính toàn vẹn gói được kiểm tra riêng: tất cả 500 tệp source được đóng gói từ Git snapshot của v333; inventory lưu SHA-256 từng tệp. Mã nguồn không chứa `.git`, credentials phiên truy cập, `node_modules`, runtime state hoặc dữ liệu production export. Một lượt quét mẫu định dạng private key/token thông dụng không phát hiện ứng viên; đây không phải đánh giá bảo mật đầy đủ.

Các cải tiến mới nhất đã được yêu cầu dừng trước khi sửa mã. Bản bàn giao giữ nguyên v333 để IT tiếp tục từ đúng trạng thái hiện tại.
