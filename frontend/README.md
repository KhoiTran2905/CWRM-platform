# CWRM frontend

Next.js UI cho CWRM. Auth/Workspace, Task, Team, Assignment, Execution, RACI/Review,
Milestone và Risk/AI dùng API backend thật qua proxy same-origin (`src/app/api`). Riêng
Risk/AI phụ thuộc SHA backend cuối của CWRM-53/46 và chỉ hiển thị dữ liệu backend trả;
không dùng mock/LOW mặc định. [Đối chiếu CWRM-14](../docs/ux/CWRM-14_Acceptance_Criteria_Verification.md)
và [Runbook FE CWRM-70](../docs/sprint4/CWRM-70_FE_Runbook_Check.md) ghi rõ phần đã kiểm tra
và bằng chứng còn thiếu.

## Hướng dẫn cài đặt và chạy Frontend

```powershell
# 1. Cài đặt các gói phụ thuộc
npm ci

# 2. Tạo file cấu hình môi trường (nếu chưa có)
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
# Nếu file đã tồn tại, kiểm tra CWRM_API_BASE_URL=http://localhost:3001/api/v1 trước khi sửa.

# 3. Chạy giao diện ở cổng bàn giao/demo local (3300)
npm run dev -- -p 3300
```

Khi chạy production local:

```powershell
npm run build
npm run start -- -p 3300
```

### Tài khoản mẫu đăng nhập (Dữ liệu seed Backend của Khôi)

Khi chạy cùng backend có kết nối cơ sở dữ liệu đã seed (`npm run db:seed`), bạn có thể sử dụng các tài khoản mẫu sau để đăng nhập:

| Vai trò | Tên hiển thị | Email đăng nhập | Mật khẩu mặc định |
| :--- | :--- | :--- | :--- |
| **Trưởng nhóm (Manager)** | Trưởng nhóm Marketing | `manager@example.com` | Giá trị `SEED_DEMO_PASSWORD` của môi trường demo |
| **Thành viên (Member - Content)** | Chuyên viên nội dung | `content@example.com` | Cùng giá trị `SEED_DEMO_PASSWORD` |
| **Thành viên (Member - Designer)** | Thiết kế đồ họa | `designer@example.com` | Cùng giá trị `SEED_DEMO_PASSWORD` |

* **Workspace mẫu:** Chọn **Marketing Demo** sau khi đăng nhập để truy cập bàn làm việc với các task mẫu.
* Bạn cũng có thể bấm **Đăng ký ngay** trên form đăng nhập để tạo tài khoản mới độc lập.

Chạy backend tại `http://localhost:3001` với `CORS_ORIGIN=http://localhost:3300`, rồi chạy FE với `npm run dev -- -p 3300` (hoặc `npm run build` rồi `npm run start -- -p 3300`) và mở `http://localhost:3300` (chuyển đến `/workspaces` và yêu cầu đăng nhập). `CWRM_API_BASE_URL=http://localhost:3001/api/v1` chỉ được đọc phía server, gồm tiền tố `/api/v1`. Đăng ký rồi đăng nhập; tạo hoặc chọn Workspace. Token nằm trong cookie HttpOnly (`cwrm_access`), không trả về JavaScript trình duyệt. Khi phiên hết hạn, ứng dụng chuyển về `/login`. Dùng `npm run lint` và `npm run build` để kiểm tra. Scripts dùng Webpack vì môi trường Windows hiện tại chặn SWC native của Turbopack.

Sau khi build, chạy `node scripts/smoke-auth-workspace.mjs` để kiểm tra luồng HTTP với backend giả lập cục bộ: bảo vệ trang, đăng ký, đăng nhập, liệt kê/tạo/chọn Workspace và đăng xuất. Kiểm tra này xác nhận giao diện ghép API đúng định dạng; bằng chứng Web–API–DB thật cần chạy thêm với backend (trên `main`) và PostgreSQL.

`src/lib/api/client.ts` là đầu mối dữ liệu minh họa cũ (không dùng cho màn nghiệp vụ hiện hành). Các màn Task/Risk dùng `src/lib/task` và `src/lib/risk` qua proxy server-side. Không đưa token hoặc API nội bộ vào biến `NEXT_PUBLIC`.

## Bàn giao tích hợp Sprint 2

Nhánh CWRM-26 đưa frontend skeleton đã nghiệm thu vào PR hướng `main`. [Bảng kiểm và điểm còn chờ](../docs/integration/CWRM-26_Frontend_Integration_Handoff.md) ghi đúng commit nguồn, kết quả build và xung đột cần xử lý khi ghép backend. Contract mục tiêu hiện là OpenAPI `0.3.3-draft` của CWRM-18; Auth/Workspace API và giao diện dùng API thật được triển khai, kiểm thử ở CWRM-24/CWRM-27. Giao diện và dữ liệu minh họa trong PR này chưa phải bằng chứng Web–API–DB.
