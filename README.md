# CWRM Platform

> **Collaborative Work Coordination and Risk Management Platform**
> *Nền tảng điều phối công việc và quản trị rủi ro đa lĩnh vực dựa trên phân công trách nhiệm.*

---

## 📖 1. Giới Thiệu Dự Án

**CWRM Platform** là sản phẩm phần mềm thực tế thuộc đồ án môn học **Quản lý Dự án Phần mềm** (Học kỳ 7). Hệ thống được thiết kế nhằm giải quyết bài toán phân định trách nhiệm, theo dõi tiến độ và phát hiện sớm rủi ro trong quá trình phối hợp công việc giữa các đội ngũ đa lĩnh vực (Phần mềm, Marketing, Vận hành, Nhóm dự án).

### Điểm nổi bật cốt lõi:

* **Mô hình RACI nghiêm ngặt:** Mỗi công việc luôn có duy nhất **01 Accountable (A)** chịu trách nhiệm cuối cùng và phê duyệt; quyền **Responsible (R)** được sinh ra tự động khi thành viên chính thức chấp nhận việc.
* **Kênh nhận việc linh hoạt:** Kết hợp song song giữa **Giao việc trực tiếp (Direct Assignment)** và **Chợ việc tự do (Open Work)**. Vai trò và kỹ năng hỗ trợ đối chiếu mức phù hợp; thiếu kỹ năng không chặn gửi yêu cầu.
* **Quản trị tắc nghẽn (Blocker):** Theo dõi chặt chẽ các trở ngại khách quan và ràng buộc thứ tự công việc (*Finish-to-Start Dependency*).
* **Động cơ rủi ro xác định (Rule-based Risk Engine):** Phân loại rủi ro (*Low / Medium / High*) theo rule và lưu evidence đối chiếu được. Bộ rule R01–R13 chạy ở backend, mỗi kết quả kèm phiên bản rule và mức đủ dữ liệu.
* **Cố vấn AI (Human-in-the-Loop):** AI phân tích nguyên nhân gốc rễ và đề xuất phương án xử lý; quyết định can thiệp hoàn toàn do Quản lý thực hiện và lưu lại nhật ký kiểm toán (*Audit Log*).

---

## 🎯 2. Repository Này Dùng Để Làm Gì?

Repository này là **kho lưu trữ mã nguồn chính thức (Monorepo)** của nhóm dự án CWRM, bao gồm:

* `frontend/`: Giao diện người dùng Web Client xây dựng bằng **Next.js (App Router), TypeScript và Tailwind CSS**.
* `backend/`: REST API xây dựng bằng **NestJS 12, Prisma 7 và PostgreSQL 17**. Chi tiết: [backend/README.md](backend/README.md).
* `docs/`: Kiến trúc, ERD, ADR, API contract (OpenAPI), tài liệu rủi ro, QA và UX.

---

## 👥 3. Thành Viên Nhóm Dự Án

Dự án được thực hiện bởi nhóm 4 sinh viên:

| Họ và Tên                | Vai Trò Chính                          | Trách Nhiệm Chuyên Môn                                                                                                        |
| --------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Lê Đình Bảo**   | **Project Manager (PM) / BA Lead** | Điều phối tiến độ, quản lý Backlog trên Jira, đặc tả yêu cầu nghiệp vụ và chủ biên hồ sơ dự án.            |
| **Trần Minh Khôi**  | **Tech Lead / Backend Engineer**   | Thiết kế kiến trúc hệ thống, xây dựng cơ sở dữ liệu (PostgreSQL), phát triển REST API và hạ tầng.                |
| **Đặng Văn Hiệp** | **Frontend Lead / UI/UX Designer** | Thiết kế User Flow, Wireframe (Figma), xây dựng giao diện Web Client (Next.js) và kịch bản demo.                          |
| **Lê Quốc Ban**     | **Risk Engine & AI Lead / QA**     | Phát triển thuật toán đánh giá rủi ro (Risk Engine R01–R13), tích hợp API AI server-side và kiểm thử chất lượng. |

---

## 🚀 4. Hướng Dẫn Cài Đặt & Chạy Hệ Thống

Hệ thống bao gồm hai thành phần chính: **Backend API (NestJS + PostgreSQL)** và **Frontend Client (Next.js)**. Bạn có thể khởi chạy toàn bộ luồng Web–API–DB theo các bước dưới đây.

### 4.1. Danh Sách Tài Khoản Mẫu

Sau khi chạy `npm run db:seed` ở backend, cơ sở dữ liệu có sẵn 5 tài khoản và workspace **Marketing Demo**:

| Email đăng nhập | Vai trò trong Marketing Demo |
| --- | --- |
| `manager@example.com` | Manager của workspace, thành viên team Marketing và Ads |
| `content@example.com` | Thành viên team Marketing, nội dung |
| `designer@example.com` | Thành viên team Marketing, thiết kế |
| `ads@example.com` | An, thành viên team Ads |
| `outsider@example.com` | Tài khoản ngoài workspace, dùng để thử phân quyền |

* **Mật khẩu chung:** giá trị `SEED_DEMO_PASSWORD` trong `backend/.env` (mặc định trong `.env.example` là `change_me_demo_only`).
* **Dữ liệu mẫu:** milestone Campaign Launch gồm hai việc viết nội dung và thiết kế poster của team Marketing; việc chạy quảng cáo của team Ads phải chờ poster xong.
* *Lưu ý:* seed đưa ba việc mẫu về trạng thái ban đầu, chỉ chạy trên database demo. Bạn cũng có thể bấm **"Đăng ký ngay"** trên giao diện Web để tạo tài khoản mới.

---

### 4.2. Bước 1: Khởi Chạy Backend API (Port 3001)

Yêu cầu: Đã cài đặt **Docker Desktop** (để chạy PostgreSQL) và **Node.js 22.22.3+ (dòng 22), 24.15+ (dòng 24) hoặc 26+**.

```powershell
# 1. Di chuyển vào thư mục backend
cd backend

# 2. Tạo file cấu hình môi trường từ mẫu
Copy-Item .env.example .env
# (Trên macOS/Linux: cp .env.example .env)
# Mở backend/.env và đặt CORS_ORIGIN=http://localhost:3300 (file mẫu đang để cổng 3000)
# Muốn dùng trợ lý AI: điền thêm GEMINI_API_KEY; để trống thì các phần khác vẫn chạy

# 3. Khởi động cơ sở dữ liệu PostgreSQL 17 qua Docker
docker compose up -d

# 4. Cài đặt các gói phụ thuộc
npm ci

# 5. Triển khai schema cơ sở dữ liệu (Migration)
npm run db:deploy

# 6. Nạp dữ liệu mẫu (5 tài khoản và workspace demo)
npm run db:seed

# 7. Khởi động máy chủ backend NestJS
npm run start:dev
```

Backend API sẽ hoạt động tại: **`http://localhost:3001`**
Tài liệu Swagger API: **`http://localhost:3001/api/docs`**

---

### 4.3. Bước 2: Khởi Chạy Frontend Web Client (Port 3300)

Mở một cửa sổ Terminal mới:

```powershell
# 1. Di chuyển vào thư mục frontend
cd frontend

# 2. Tạo file cấu hình môi trường
Copy-Item .env.example .env.local
# (Trên macOS/Linux: cp .env.example .env.local)

# 3. Cài đặt các gói phụ thuộc
npm ci

# 4. Khởi chạy máy chủ giao diện Next.js
npm run dev -- -p 3300
```

Frontend Web Client sẽ hoạt động tại: **`http://localhost:3300`**

---

### 4.4. Bước 3: Đăng Nhập & Trải Nghiệm Hệ Thống

1. Mở trình duyệt và truy cập: **`http://localhost:3300`** (hệ thống sẽ tự động chuyển hướng đến `/login`).
2. Sử dụng tài khoản mẫu:
   - **Email:** `manager@example.com`
   - **Mật khẩu:** giá trị `SEED_DEMO_PASSWORD` trong `backend/.env`
3. Sau khi đăng nhập thành công, chọn Workspace **Marketing Demo** để vào Bàn làm việc điều hành dự án.
4. Để đăng xuất, bấm vào nút **Đăng xuất** ở góc dưới thanh Sidebar hoặc trên thanh Header.

---

> **Môi trường demo riêng, sao lưu và rollback:** xem [Runbook WP-046](docs/delivery/CWRM-70-runbook.md).

---

### 4.5. Kiểm Tra Chất Lượng Mã Nguồn & Tích Hợp

* **Kiểm tra Frontend:**
  ```powershell
  cd frontend
  npm run lint       # Kiểm tra quy chuẩn mã nguồn
  npx tsc --noEmit   # Kiểm tra kiểu TypeScript
  npm run build      # Biên dịch tối ưu hóa Next.js
  node scripts/smoke-auth-workspace.mjs  # Chạy test smoke luồng Auth/Workspace
  ```
* **Kiểm tra Backend:**
  ```powershell
  cd backend
  npm run lint       # Kiểm tra mã nguồn bằng oxlint
  npm run typecheck  # Kiểm tra kiểu TypeScript
  npm run test       # Chạy Unit Tests
  npm run test:e2e   # Chạy E2E Tests
  npm run test:int   # Test tích hợp, cần PostgreSQL và TEST_DATABASE_URL
  ```

---

## 🔗 5. Liên Kết Quản Trị & Thiết Kế

* **Bảng công việc Jira:** [CWRM Scrum Board #34](https://ddinhbao05.atlassian.net/jira/software/projects/CWRM/boards/34/backlog)
* **Sơ đồ User Flow (FigJam):** [FigJam CWRM — 4 luồng chi tiết bản nháp](https://www.figma.com/board/AufawHy38HFF2cYXJ0oxZD)
* **Bản vẽ Wireframe (Figma):** [Figma Design — 6 màn ban đầu, SC-02b đang chỉnh](https://www.figma.com/design/qXIOGnqtzXJyJB4Tv4GYFQ)
* **Nguồn flow và wireframe local để review:** [CWRM-13](docs/ux/CWRM-13-user-flow-wireframes.md) — SC-06 còn cần đồng bộ vào Figma.
* **Frontend local:** Có trang `/review` cho nghiệm thu và dependency, bên cạnh các màn Manager/Member; `/review` đã dùng API thật.

---

## 🌿 6. Quy Ước Nhánh & Commit (Git Workflow)

* **Đặt tên nhánh:** `feature/CWRM-<ticket_id>-<tên_ngắn_gọn>` (ví dụ: `feature/CWRM-14-nextjs-ui-skeleton`).
* **Quy tắc Commit:** `<type>(CWRM-<id>): <nội dung>` (ví dụ: `feat(CWRM-14): setup nextjs layout and mock data`).
* **Đóng góp mã nguồn:** Tạo Pull Request vào nhánh `main` và cần ít nhất 01 thành viên duyệt trước khi merge.
