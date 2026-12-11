# CWRM-59 — Candidate UI/adapter và đầu vào còn thiếu

Nền frontend `50d6e9d`, nhánh `feature/CWRM-59-60-risk-ai-preparation`; chưa commit/push.
Nguồn đối chiếu ngày 10/12/2026:
- Risk API: PR #31 `feature/CWRM-53-risk-snapshot`, head `716a430` (fork Khôi).
- AI thread: PR #21 `feature/CWRM-46-ai-thread`, head `d4f8f7c`.
- Contract trong `docs/api/openapi.yaml`; PM CWRM-58 #10517 cho phép chuẩn bị độc lập.
Đây chưa là nghiệm thu Risk/Gemini thật.

## Đã chuẩn bị

- /risk: dùng `/dashboard/manager` (cho Manager) và `/dashboard/my-work` (cho Member) qua proxy `/api/risk/dashboard-manager/:workspaceId` và `/api/risk/dashboard-my-work/:workspaceId`; chọn Task bằng query `taskId`; không dùng demo store.
- Risk trên Task: `/tasks/[id]` hiển thị badge trạng thái Risk (`Chưa đánh giá` khi `risk === null`, `Đánh giá đã cũ` khi `!isCurrent`) và nhúng `RiskTaskPanel`; `/tasks` hiển thị cột `Rủi ro`.
- Workload chưa biết (`null`) hiển thị `"Chưa có dữ liệu"`, không ép thành `0`.
- Current/history snapshot, coverage/gap/evidence và cảnh báo theo người gọi; đánh dấu
  đã đọc không tự resolve alert. Không sửa mức Risk bằng tay hoặc suy nghĩa groupId.
- Thread riêng, loading/FAILED/processing, replay/explicit retry, xóa xác nhận,
  50 tin lưu/10 tin context/90 ngày theo server, mã lượt gửi phía client.
- Hiển thị evidence link chỉ khi snapshot và evidence hiện hành khớp; không hiển thị
  metadata nội bộ provider/model/usage không cần thiết.
- Cùng origin proxy tại /api/risk, quyền cuối do backend; không gửi history/context tự dựng.
- Panel đánh giá có trạng thái loading ban đầu; lỗi tải khác danh sách rỗng và khác
  “chưa đánh giá”. Response cũ bị hủy bằng sequence khi đổi Task.

## Ánh xạ contract (đã đối chiếu mã backend 716a430 và d4f8f7c)

| UI proxy | API backend | Kết quả đối chiếu |
| --- | --- | --- |
| GET current/:taskId | GET /tasks/:taskId/risk-snapshots/current | Khớp; `snapshot` có thể vắng khi null, adapter coi là null |
| GET history/:taskId | GET /tasks/:taskId/risk-snapshots | Khớp; items dùng `formatSnapshot` |
| POST evaluate/:taskId | POST /tasks/:taskId/risk-snapshots (body rỗng) | Khớp; backend trả 200, UI chỉ cần tín hiệu đã yêu cầu |
| GET alerts/:workspaceId | GET /alerts?workspaceId=... | Khớp; `workspaceId` do proxy thêm, không nhận từ browser |
| POST read/:alertId | POST /alerts/:alertId/read | Khớp; mark-read không đổi status alert |
| GET/DELETE thread/:taskId | GET/DELETE /tasks/:taskId/ai-thread | Khớp; DELETE trả 204 |
| POST message/:taskId | POST /tasks/:taskId/ai-thread/messages | Khớp; body chỉ `content`, `clientMessageId` |

DTO đã kiểm:
- `CurrentRisk`: `snapshot | null`, `isCurrent`, `evaluationError`
  (`RISK_INPUT_INVALID` / `RISK_EVALUATION_FAILED`).
- `Snapshot`: `riskLevel`, `baseLevel`, `triggeredRules`, `evaluationCoverage`,
  `notEvaluated[{ruleId, reasonCode, message}]`, `evidence[{id, source, ruleId?, field,
  value, unit?, groupId?}]`. Adapter bỏ qua field bổ sung `horizonAt`, `subjectUserId`,
  `inputFingerprint`, `triggerSource` và không suy nghĩa chúng.
- `AlertPage`: `id, taskId, milestoneId, type, riskLevel, status, openedAt, unread,
  taskTitle, milestoneName`; adapter bỏ qua `groupKey`, `ruleId`, `currentSnapshotId`,
  `resolvedAt`.
- AI thread: tối đa 50 tin, context 10 tin, TTL 90 ngày, `processing`, `expiresAt`;
  lỗi provider trả 502/503 kèm `details.messageId`, `retryable`, `fallbackExplanation`.
  UI **không** hiển thị `fallbackExplanation`; lỗi 409 `AI_CONTEXT_CHANGED` khóa thao tác
  và yêu cầu tải lại; 403/404 xóa history/nháp.

## Phần còn thiếu từ backend (không được coi là đã đạt)

- PR #31 `716a430` vẫn trả `risk: null` cho Task và trả 422 `FILTER_NOT_AVAILABLE` với
  `riskLevel` (finding C53-RV03 tại CWRM-53 #10601). UI hiển thị “Chưa đánh giá”,
  không suy ra LOW; chưa có dashboard/filter Risk thật để kiểm.
- PR #31 còn finding PM-10 C53-RV01..05; chưa có SHA Risk cuối được nghiệm thu.
- Gemini live chưa chạy; PR #21 mới có adapter, chưa có evidence provider thật.

## Cần đối chiếu khi bàn giao thật

Khôi: SHA/build CWRM-53 cuối, `Task.risk`/filter/dashboard, CurrentRisk,
RiskSnapshotPage/AlertPage, pagination, `evaluationError`, ACL/redaction hiện hành.
Bảo/Ban: SHA AI tích hợp, privacy của GET/POST/DELETE, FAILED/retryable/messageId,
dedup và release processing; kiểm xóa/retention thật, Gemini live qua backend.
Hiệp: nối candidate cuối, sửa DTO khi delta được duyệt, retest các nhánh ảnh hưởng.
Ban: QA runtime trên build thật; fixture UI chỉ là evidence cho render/guards.

## Ghi chú CWRM-45 (finding Milestone COMPLETED)

Nhánh chuẩn bị này **không chứa** mã CWRM-45. Góp ý còn lại tại CWRM-45 #10526
(phân biệt “chọn mốc đã hoàn thành” với “chuyển khỏi mốc hiện tại đã hoàn thành”)
được đóng gói thành patch riêng:

- Nền: `1b651e6cd8535157783850aed087eb9c2f8ef1f2` (head PR #25 đã duyệt).
- File: `docs/sprint4/CWRM-45_followup_1b651e6.patch`.
- SHA-256: `f5b6e702d8e4a9943a57376d49d605d8dee1c4ea293907300fb440c075a0a42a`.
- Áp dụng **sau** khi PR #25 được merge (hoặc trên nhánh mới cắt từ main sau merge).
- Không sửa SHA/PR #25; không gộp patch này vào diff 59/60.

## Ranh giới

Không sửa backend/contract/migration, không tạo provider giả hoặc seed giả trong source.
Không xác nhận R01–R13/event/hourly/Gemini live đã đạt vì UI dựng được hoặc fixture PASS.
Giữ riêng các nhánh 45, 55/56, 57/58; nhánh này có nền PR #30 nên cần tích hợp sau
các dependency đó. Không mở PR/merge hay ghi actual tự động trong lượt chuẩn bị.
