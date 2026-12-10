# CWRM-60 — Frontend hardening candidate, 10/12/2026

Nhánh riêng `feature/CWRM-59-60-risk-ai-preparation`, nền `50d6e9d`. Chưa phải RC.
Đây là checklist hardening độc lập; không thay QA/UAT tích hợp.

## Phần độc lập đã thực hiện

- Risk page dùng Task API thật, không tiếp tục nhập dữ liệu demo/R01–R03 cũ làm dữ liệu sản phẩm.
- Proxy Risk/AI giữ token ở server, whitelist body/query, same-origin, no-store;
  không nhận history, snapshot, role, evaluatedAt hoặc riskLevel tự đặt từ browser.
- UI tách loading/error/empty; chỉ 200 hợp lệ mới được trình bày danh sách rỗng.
  Bổ sung trạng thái loading ban đầu cho panel đánh giá (trước đó khoảng trắng trong lúc chờ CurrentRisk).
- Hủy response cũ bằng sequence; đổi Task remount, không trộn thread hai Task.
- ACL/context lỗi: bỏ nội dung hội thoại, bản nháp và dữ liệu cũ; không hiện fallback từ lỗi 403/409.
- Execution panel: GET/mutation mất quyền 401/403/404 ẩn snapshot/action đã lưu, có tải lại quyền.
- Dữ liệu AI hiển thị như text, không dựng HTML từ nội dung provider, không gọi Gemini từ browser.
- Nội dung assistant bị server redact thành chuỗi rỗng không giữ suggestions/evidence phụ trợ.
- Có liên kết bỏ qua điều hướng cho bàn phím và thông tin mở/đóng menu cho trình đọc màn hình.
- Rà soát `frontend/src/lib/api/client.ts` (vẫn fallback `demoTasks`/`demoRiskSnapshot` khi thiếu `NEXT_PUBLIC_API_BASE_URL` hoặc `NEXT_PUBLIC_TASK_API_ENABLED`): đã gỡ bỏ 2 call site cuối cùng khỏi luồng người dùng (`/manager` chuyển hướng sang `/risk` hoặc `/tasks` theo quyền; `/review` đọc trực tiếp `listTasksServer({ status: "REVIEW" })` từ API thật và dẫn tới chi tiết Task để nghiệm thu). Không còn trang nào dùng `isDemoWorkspace` hay `demoTasks`.

## Kiểm thử mục tiêu

1. CurrentRisk rỗng, PARTIAL, stale, evaluationError độc lập; không suy ra LOW khi API lỗi.
2. Load alert/history 503 khác 200 rỗng; retry và phân trang không dùng danh sách thiếu.
3. Thread 50 tin, prompt 10 tin, retention 90 ngày theo server; browser không tự cắt/đoán context.
4. Gửi lặp sau lỗi mạng dùng cùng clientMessageId; FAILED đã lưu thử lại dùng ID mới.
5. Mất quyền lúc tải/gửi, 409 đổi context và phản hồi muộn không làm lộ nội dung cũ.
6. Keyboard skip link, 390/768/1440px, tiếng Việt, text dài và không tràn ngang.
7. Execution reload ACL không còn dữ liệu/action cũ, kể cả response tải chậm trước đó.

## Gate RC còn thiếu

- Contract/implementation cuối của CWRM-53, 46/47; không lấy fixture làm nghiệm thu live.
- Tích hợp PR #25/#26/#30/#21/#31/#32 và backend tương ứng trên main, theo quyết định PM.
- Xác nhận payload/redaction thực tế, event <=5s/hourly <=60min thuộc backend, Gemini live.
- Audit dependency theo lockfile và đánh giá remediation; không tự nâng major hoặc audit fix hàng loạt.
- Regression/QA/UAT, evidence SHA RC, actual/worklog/Master không tính trùng 59/60.

Tách effort: xây UI/adapter Risk/AI ghi ở 59; sửa guard privacy, responsive/a11y và
kiểm tra RC độc lập ghi ở 60. Không ghi cùng một lần sửa/test vào cả hai task.

## Dependency audit trong phiên chuẩn bị

- Full audit trước sửa: 8 finding (1 critical, 7 moderate); critical thuộc cross-spawn 7.0.6,
  dependency dev của eslint (^7.0.6), không phải dependency production.
- Đã cập nhật có mục tiêu cross-spawn lên 7.1.2, vẫn cùng major và đúng dải parent cho phép;
  package-lock chỉ đổi version/resolved/integrity của package này. Không audit fix hàng loạt.
- Full audit sau sửa: 7 moderate trong chuỗi dev tooling TypeScript-ESLint/minimatch;
  production audit --omit=dev: 0. Số liệu audit không tự quy thành Sev hoặc release Go.
- Giữ remediation dev tooling còn lại làm đầu vào review hardening; cần kiểm tra tương thích
  dependency parent trước khi nâng. Lint, test và build được chạy lại sau thay đổi lockfile.

### Kết quả remediation cuối phiên

- Đã kiểm tra parent eslint-config-next 16.4.6 cho phép typescript-eslint ^8.56.0;
  cập nhật có mục tiêu từ 8.72.2 lên 8.75.0 (cùng major), tương thích Node v24.14.0.
  Bản này vẫn dùng minimatch ^11.0.1; lockfile giải quyết bản vá đã hết finding.
- Full npm audit cuối: 0; production audit checkpoint: 0. Không đổi Next.js/React
  hoặc version major. Không thực hiện audit fix hàng loạt.
- Kết quả này chỉ là dependency audit, không thay thế security QA/UAT hoặc release approval.

## Kết quả kiểm chứng lượt 10/12 (trên nền `origin/main` `3b70622`)

Môi trường: Windows, worktree `C:\Users\admin\.codex\worktrees\sprint4-fe-main\CWRM-platform`, chưa commit.

| Hạng mục | Kết quả | Ghi chú |
| --- | --- | --- |
| `git diff --check` | PASS | Không lỗi whitespace/conflict |
| Unit (`npm test`) | PASS 149/149 | Gồm 3 test mới cho `managerDashboard`, `myWorkDashboard`, `formatRiskStatus`, `formatWorkloadMetric`, `resolveDashboardPanelState` |
| TypeScript (`npx tsc --noEmit`) | PASS | Không lỗi |
| ESLint (`npm run lint`) | PASS | Không lỗi/cảnh báo |
| Production build (`npm run build`) | PASS | 38/38 route dựng được, gồm `/risk`, `/api/risk/[...segments]`, `/tasks`, `/tasks/[id]` |
| Dependency audit (`npm audit`) | PASS (0 vulnerabilities) | `cross-spawn` 7.0.6→7.1.2 & `typescript-eslint` 8.72.2→8.75.0 (chỉ dev tooling, giữ nguyên Next/React/production deps) |
| Browser 390/768/1440, sáng/tối, Manager/Member | NOT RUN | Chưa có Playwright/Chromium và backend/DB QA chạy trong lượt này |
| Live Risk Engine / Gemini | NOT RUN | PR #31 (`01a6790`) và PR #21 (`d4f8f7c`) chưa tích hợp vào `main`; chưa có Gemini live |
| Web → proxy → API → DB | NOT RUN | Port 3001/3300 đóng; không đụng DB development trên 5432 |

Kết luận: hardening ở mức mã nguồn + unit/lint/typecheck/build/audit đạt. **Chưa** đủ điều kiện
xác nhận UI đạt trên trình duyệt thật hoặc tuyên bố CWRM-60 Done.
