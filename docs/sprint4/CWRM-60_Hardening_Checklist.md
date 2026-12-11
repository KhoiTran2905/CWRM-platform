# CWRM-60 — Frontend hardening (PR #36), 11/12/2026

Nhánh `feature/CWRM-60-fe-hardening`, nền `origin/main` `3b70622`.
Checklist này ghi đúng phạm vi của **PR #36**; phần Risk Dashboard (`/manager`, `/risk`) và AI Chat thuộc **PR #37 (CWRM-59)**.

## Phạm vi đã thực hiện trong PR #36

- `/review`: bỏ `demoTasks`/`isDemoWorkspace`, nối trực tiếp `listTasksServer({ status: "REVIEW" })` qua API thật, có phân trang, `TaskErrorPanel` khi lỗi và phân biệt nút `"Mở & nghiệm thu"` (A) / `"Xem chi tiết"`.
- `/tasks/[id]`: sửa lỗi hiển thị mã rút gọn Role/Skill bằng `resolveCatalogLabels` (không fallback ID rút gọn thay cho tên; báo rõ và cho thử lại khi danh mục lỗi/thiếu).
- Execution panel: GET/mutation mất quyền 401/403/404 ẩn snapshot/action đã lưu, có tải lại quyền; bổ sung mapping `EFFORT_ALLOCATION_EXCEEDED` vào ô ước lượng (`errors.ts` + `errors.test.ts`).
- Giao diện & điều hướng (`app-shell.tsx`, `globals.css`): skip link bàn phím, `aria-expanded` cho menu, bỏ thuật ngữ kỹ thuật `(UUID)` ở ô tìm kiếm nhanh.
- Tài liệu chạy FE (`frontend/.env.example`, `frontend/README.md`, `CWRM-70_FE_Runbook_Check.md`): đồng bộ FE `3300`, BE `3001`, `CWRM_API_BASE_URL=http://localhost:3001/api/v1`, `CORS_ORIGIN=http://localhost:3300`, bỏ cờ demo cũ `NEXT_PUBLIC_TASK_API_ENABLED`.
- Ghi chú phạm vi `lib/api/client.ts`: `/review` đã tách khỏi `lib/api/client.ts`; `/manager` và `/risk` nối API thật thuộc PR #37 (CWRM-59).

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
| Unit (`npm test`) | PASS 136/136 | Gồm test `EFFORT_ALLOCATION_EXCEEDED` và `resolveCatalogLabels` (`errors.test.ts`) |
| TypeScript (`npx tsc --noEmit`) | PASS | Không lỗi |
| ESLint (`npm run lint`) | PASS | Không lỗi/cảnh báo |
| Production build (`npm run build`) | PASS | 38/38 route dựng được |
| Dependency audit (`npm audit`) | PASS (0 vulnerabilities) | `cross-spawn` 7.0.6→7.1.2 & `typescript-eslint` 8.72.2→8.75.0 (chỉ dev tooling, giữ nguyên Next/React/production deps) |
| Browser 390/768/1440, sáng/tối, Manager/Member | NOT RUN | Chưa chạy trình duyệt trực quan trên build PR #36 |
| Web → proxy → API → DB (phạm vi `/review`, Role/Skill) | PASS (isolated QA) | Đã kiểm HTTP qua FE `3300` → BE `3001` (PR #31) → Postgres `55456`; chờ Ban smoke sau merge |

Kết luận: hardening ở mức mã nguồn + unit/lint/typecheck/build/audit đạt. **Chưa** đủ điều kiện
xác nhận UI đạt trên trình duyệt thật hoặc tuyên bố CWRM-60 Done.
