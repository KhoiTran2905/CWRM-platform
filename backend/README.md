# Backend CWRM

Khung API NestJS 12 dùng PostgreSQL và Prisma 7 cho nền tảng điều phối công việc và quản trị rủi ro CWRM.

## Yêu cầu máy

- Node.js 22.22.3 trở lên (dòng 22), 24.15 trở lên (dòng 24) hoặc từ 26. Đây là yêu cầu của Nest CLI; bản thấp hơn vẫn cài được nhưng `npm ci` báo `EBADENGINE`. Đã kiểm chứng trên Node 24.22.2; Node 24.13 và 24.14 chạy được kèm cảnh báo.
- Docker Desktop đang chạy.
- npm đi kèm Node.js.

## Chạy lần đầu

Chạy các lệnh theo thứ tự từ thư mục `backend/`.

> **Kiểm tra trước khi chạy:**
>
> - Nếu đã có `.env`, bỏ qua lệnh sao chép để không ghi đè cấu hình đang dùng.
> - Trước `db:deploy` và `db:seed`, xem `DATABASE_URL` và tên cụm Docker (`docker compose ls`) có đúng môi trường định dùng không.
> - Không chạy `db:seed` trên database dev hoặc UAT đang có dữ liệu làm việc: lệnh này đưa ba task mẫu về trạng thái ban đầu. Để demo, dùng môi trường riêng theo [Runbook WP-046](../docs/delivery/CWRM-70-runbook.md).

PowerShell:

```powershell
Copy-Item .env.example .env
npm ci
npm run db:up
npm run db:deploy
npm run db:seed
npm run start:dev
```

macOS/Linux:

```bash
cp .env.example .env
npm ci
npm run db:up
npm run db:deploy
npm run db:seed
npm run start:dev
```

`npm ci` chạy `prisma generate` tự động. Migration deploy áp dụng schema hiện có; seed được chạy riêng và có thể lặp lại. Lệnh seed cần `SEED_DEMO_PASSWORD` trong `.env`.

PostgreSQL chạy trong Docker và chỉ mở trên `127.0.0.1` của máy thật ở cổng **5433** (không phải 5432), để không đụng PostgreSQL khác có sẵn trên máy. Cụm Docker tên `cwrm`, container là `cwrm-db-1`.

Nếu PowerShell báo `npm.ps1 cannot be loaded because running scripts is disabled`, hãy gõ `npm.cmd` thay cho `npm` (ví dụ `npm.cmd ci`), hoặc chạy các lệnh trong Command Prompt hay Git Bash.

Sau khi ứng dụng khởi động, kiểm tra:

- Health API: <http://localhost:3001/api/v1/health>
- Swagger UI: <http://localhost:3001/api/docs>

Health thực hiện truy vấn `SELECT 1` để xác nhận kết nối PostgreSQL. Nếu database chưa sẵn sàng, API trả HTTP 503.

## Lệnh thường dùng

| Lệnh | Tác dụng |
|---|---|
| `npm run start:dev` | Chạy NestJS ở chế độ theo dõi thay đổi |
| `npm run build` | Sinh Prisma Client và build ứng dụng |
| `npm run typecheck` | Kiểm tra kiểu TypeScript |
| `npm run lint` | Kiểm tra mã nguồn bằng oxlint |
| `npm test` | Chạy unit test bằng Vitest |
| `npm run test:e2e` | Chạy e2e test bằng Vitest, không cần database |
| `npm run db:up` | Khởi động PostgreSQL bằng Docker Compose |
| `npm run db:down` | Dừng PostgreSQL; giữ nguyên volume dữ liệu |
| `npm run db:generate` | Sinh Prisma Client từ schema |
| `npm run db:migrate` | Tạo và áp dụng migration khi phát triển |
| `npm run db:deploy` | Áp dụng các migration đã có |
| `npm run db:seed` | Tạo hoặc cập nhật dữ liệu demo |

Chạy unit test bằng `npm test` và e2e không cần database bằng `npm run test:e2e`. Test tích hợp dùng PostgreSQL thật qua `npm run test:int`; cần khởi động Docker bằng `npm run db:up` và cấu hình `TEST_DATABASE_URL` trỏ tới database riêng có tên kết thúc bằng `_test`. Bộ test tạo database nếu chưa có, áp dụng migration và xóa các bảng dữ liệu của database đó trước từng test.

## Tài khoản demo

Seed FINAL-05 tạo năm tài khoản giả dùng chung mật khẩu từ `SEED_DEMO_PASSWORD` ở `.env`:

- `manager@example.com` là Manager của Marketing Demo, thành viên của cả team Marketing và Ads, đồng thời là A của cả ba task.
- `content@example.com` thuộc Marketing, Main Role Content, skill Copywriting, capacity đã duyệt 20 giờ.
- `designer@example.com` thuộc Marketing, Main Role Designer, skill Figma, capacity khai 15 giờ đang chờ duyệt.
- `ads@example.com` là An, Member của Marketing Demo và thành viên team Ads.
- `outsider@example.com` là tài khoản ngoài Marketing Demo.

Milestone Campaign Launch thuộc Marketing, gồm Content (Direct) và Poster (Open Work). Task Ads (Direct) thuộc team Ads, không có milestone, và phụ thuộc Finish-to-Start vào Poster.

Mỗi lần chạy lại seed, ba task về `TO_DO`, progress 0 và hạn tính lại từ thời điểm chạy (Poster còn 40 giờ). Assignment, blocker, audit và capacity đã phát sinh vẫn được giữ, nên seed không phải lệnh reset.

Muốn làm lại demo từ đầu, tạo một database demo mới hoặc khôi phục bản sao baseline vào database riêng, theo [mục 3](../docs/delivery/CWRM-70-runbook.md#3-cấu-hình-và-cài-backend) và [mục 7](../docs/delivery/CWRM-70-runbook.md#7-rollback--cơ-chế-đề-xuất-để-kiểm-chứng-độc-lập) của Runbook.

## Cấu hình môi trường

Sao chép `.env.example` thành `.env` rồi điều chỉnh các giá trị cho máy cá nhân. Các giá trị mẫu trong file chỉ phục vụ phát triển cục bộ. Nếu đổi `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` hoặc `POSTGRES_PORT`, hãy cập nhật `DATABASE_URL` tương ứng.

`DATABASE_URL` và `JWT_SECRET` bắt buộc. `JWT_SECRET` sau khi bỏ khoảng trắng hai đầu phải dài ít nhất 32 ký tự; giá trị mẫu trong `.env.example` chỉ dùng trên máy cá nhân. `JWT_EXPIRES_IN_SECONDS` mặc định là `3600` và nhận số nguyên từ `60` đến `86400`. `BCRYPT_COST` mặc định là `10` và nhận số nguyên từ `4` đến `15`. `PORT` mặc định là `3001`, `CORS_ORIGIN` mặc định là `http://localhost:3000`, và `NODE_ENV` mặc định là `development`. `CORS_ORIGIN` nhận nhiều origin, phân tách bằng dấu phẩy. Mật khẩu demo bắt buộc khi chạy seed.

`GEMINI_API_KEY` và `GEMINI_MODEL` dùng cho chat AI, không bắt buộc. Thiếu key thì gửi câu hỏi trả 502 `AI_PROVIDER_ERROR`, các phần khác vẫn chạy. Model mặc định là `gemini-3.1-flash-lite`.

`TEST_DATABASE_URL` chỉ dùng cho `npm run test:int`. Database trong URL này phải riêng cho kiểm thử và tên phải kết thúc bằng `_test`; ví dụ trong `.env.example` trỏ tới `cwrm_test` trên cổng `5433`.

## Cấu trúc thư mục

```text
backend/
├── prisma/
│   ├── migrations/       # Migration PostgreSQL có phiên bản
│   ├── schema.prisma     # Mô hình dữ liệu và enum
│   └── seed.ts           # Dữ liệu demo có thể chạy lại
├── src/
│   ├── audit/            # audit_logs append-only dùng chung
│   ├── auth/             # Đăng ký, đăng nhập, JWT, guard toàn cục
│   ├── capacity/         # Capacity tuần: khai báo và duyệt
│   ├── common/           # Phong bì lỗi, đồng hồ ứng dụng, phân trang
│   ├── config/           # Kiểm tra biến môi trường
│   ├── health/           # Endpoint kiểm tra API và database
│   ├── prisma/           # PrismaService và module dùng chung
│   ├── task/             # Task CRUD Core: danh sách, tạo, xem, sửa, requiredPeople
│   ├── team/             # Team, Main Role, danh mục role/skill, my-skills
│   ├── workspace/        # Workspace, member, invitation, guard phân quyền
│   ├── generated/        # Prisma Client được sinh tự động
│   ├── app.module.ts
│   ├── app.setup.ts
│   └── main.ts
├── test/                 # E2E test và test tích hợp (*.int-spec.ts)
├── .env.example
└── docker-compose.yml
```

## Phạm vi hiện tại

Backend hiện có đăng ký, đăng nhập, đăng xuất, đọc/cập nhật tài khoản hiện tại, tạo/liệt kê/đọc/cập nhật workspace, health API, Swagger, xử lý lỗi, migration và seed. Mọi route đều cần Bearer token trừ `GET /api/v1/health`, `POST /api/v1/auth/register` và `POST /api/v1/auth/login`. Workspace chỉ cho phép thành viên ACTIVE; đổi tên yêu cầu vai trò MANAGER. WP-014B (CWRM-33) thêm member, invitation, team và Main Role, danh mục role/skill, my-skills và capacity tuần theo contract `0.3.4-draft` (PM nghiệm thu nội dung contract 30/11/2026 ở CWRM-33 #10245; thành baseline khi PR #10 merge), cùng bảng `audit_logs` dùng chung. WP-015A (CWRM-34) thêm Task CRUD Core (5 endpoint) theo cùng contract, P-02 cho bộ lọc chưa hỗ trợ. WP-015B thêm Milestone API (4 endpoint) theo revision `0.3.6-draft`. WP-024A (CWRM-44) thêm Direct Assignment (6 endpoint), WP-025 (CWRM-50) thêm Open Work (10 endpoint), WP-024B (CWRM-49) thêm withdrawal và replacement (6 endpoint). WP-026 (CWRM-51) thêm RACI, checklist, xác nhận của R và luồng Start/Review/Approve/Return (12 endpoint). WP-036 (CWRM-52) thêm progress, can thiệp của Manager, effort theo R, blocker, BLOCKED/unblock, comment, Work Update và dependency (19 endpoint). WP-037 (CWRM-53) thêm risk snapshot hiện hành, lịch sử và đánh giá MANUAL (3 endpoint), cùng alert của người nhận (2 endpoint), dashboard Manager và My Work (2 endpoint), trường `risk` và bộ lọc `riskLevel` của Task trên dữ liệu thật. WP-040A/WP-040B (CWRM-46, CWRM-47) thêm hội thoại AI riêng theo task (3 endpoint), gọi Gemini từ server.

Các endpoint đã có:

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `PATCH /api/v1/auth/me`
- `GET /api/v1/workspaces`
- `POST /api/v1/workspaces`
- `GET /api/v1/workspaces/{workspaceId}`
- `PATCH /api/v1/workspaces/{workspaceId}`
- `GET /api/v1/health`

Thêm ở WP-014B (30 endpoint):

- Member: `GET /workspaces/{workspaceId}/members`, `GET`/`PATCH`/`DELETE /workspaces/{workspaceId}/members/{userId}`
- Invitation: `GET`/`POST /workspaces/{workspaceId}/invitations`, `GET /workspace-invitations`, `POST /workspace-invitations/{invitationId}/accept`, `POST /workspace-invitations/{invitationId}/decline`
- Team: `GET`/`POST /workspaces/{workspaceId}/teams`, `GET`/`PATCH /teams/{teamId}`, `GET`/`POST /teams/{teamId}/members`, `DELETE`/`PATCH /teams/{teamId}/members/{userId}` (PATCH đặt Main Role)
- Role/Skill: `GET`/`POST /workspaces/{workspaceId}/roles`, `PATCH`/`DELETE /roles/{roleId}`, `GET`/`POST /workspaces/{workspaceId}/skills`, `PATCH`/`DELETE /skills/{skillId}`, `PUT /workspaces/{workspaceId}/my-skills`
- Capacity: `GET`/`PUT /workspaces/{workspaceId}/my-capacity`, `GET /workspaces/{workspaceId}/capacities`, `POST /workspaces/{workspaceId}/members/{userId}/capacity/approve`

Thêm ở WP-015A (5 endpoint):

- `GET /tasks?workspaceId=…`, `POST /tasks`, `GET`/`PATCH /tasks/{taskId}`, `PATCH /tasks/{taskId}/required-people`

Thêm ở WP-015B (4 endpoint):

- `GET`/`POST /teams/{teamId}/milestones`, `PATCH /milestones/{milestoneId}`, `POST /milestones/{milestoneId}/confirm-completion`

Thêm ở WP-024A (6 endpoint):

- `GET /assignments`, `GET /tasks/{taskId}/assignments`, `POST /tasks/{taskId}/direct-assignments`, `POST /assignments/{assignmentId}/respond`, `POST /assignments/{assignmentId}/manager-end`, `PATCH /assignments/{assignmentId}/task-role`

Thêm ở WP-025 (10 endpoint):

- `POST /tasks/{taskId}/open-work/open|close`, `GET /tasks/{taskId}/open-work/eligibility`, `GET`/`POST /tasks/{taskId}/open-work/requests`, `GET /open-work-requests`, `GET /workspaces/{workspaceId}/open-work-requests`, `POST /open-work-requests/{requestId}/withdraw|approve|reject`

Thêm ở WP-024B (6 endpoint):

- `POST /assignments/{assignmentId}/withdrawal-requests`, `GET /workspaces/{workspaceId}/withdrawal-requests`, `POST /withdrawal-requests/{requestId}/cancel|approve|reject`, `POST /assignments/{assignmentId}/replacements`

Thêm ở WP-040A (3 endpoint):

- `GET`/`DELETE /tasks/{taskId}/ai-thread`, `POST /tasks/{taskId}/ai-thread/messages`

Tất cả nằm dưới tiền tố `/api/v1`.

Thiết kế gốc nằm trong tài liệu CWRM-11: ERD ở `docs/architecture/CWRM-11_ERD.md`, hợp đồng API ở `docs/api/openapi.yaml`, quyết định công nghệ ở `docs/architecture/adr/ADR-001-tech-stack.md`. Khi mã và các tài liệu này khác nhau thì phải nêu ra để thống nhất, không tự sửa một bên.

Khác với hợp đồng hiện tại ở một điểm: khi mất kết nối database, `GET /health` trả 503 với mã lỗi `SERVICE_UNAVAILABLE`; mã này sẽ được bổ sung vào `openapi.yaml` ở lần cập nhật tới.

Hành vi dưới đây theo quyết định của PM ở CWRM-33 #10219 (C33-01.1–C33-03.3, 27/11/2026) và được ghi vào contract `0.3.4-draft` ở PR #10 (mục "Hoàn thiện theo PM #10219" trong `CWRM-11_Review_Log.md`). Contract này thành baseline trên main khi PR #10 được merge ngày 03/12/2026 (`615d63f`):

1. C33-01.1: tên team/role/skill trùng trong cùng workspace (không phân biệt hoa thường), khi tạo hoặc đổi tên, trả 409 `UNIQUE_CONFLICT` và giữ nguyên dữ liệu.
2. C33-01.2: Accept/Decline lời mời không còn PENDING, duyệt capacity chưa khai hoặc không ở PENDING_APPROVAL trả 422 `INVALID_STATE_TRANSITION`.
3. C33-01.3: tham chiếu sai trong body trả 400 `VALIDATION_ERROR` kèm `details.fields`: `userId` chưa là thành viên ACTIVE của workspace khi thêm vào team, `mainRoleId` thuộc workspace khác, `skillIds` không thuộc workspace (kèm `details.unknownSkillIds`).
4. C33-01.4: xóa role/skill đang được dùng trả 409 `UNIQUE_CONFLICT` với `details.reason = IN_USE` và số tham chiếu.
5. C33-02.1: `TEAM_ACCESS` không đạt trả 404 giống team không tồn tại. Thao tác Manager trên team mà Member không thuộc (ví dụ `PATCH /teams/{teamId}`) cũng trả 404; Member của team đó nhận 403. Lời mời của người khác và `my-capacity` gọi từ ngoài workspace trả 404.
6. C33-02.2: gỡ hoặc vô hiệu hóa thành viên workspace thì các team membership của người đó trong workspace cũng chuyển INACTIVE. Tham gia lại workspace không khôi phục team; thêm lại vào team thì Main Role về null.
7. C33-02.3: hạ quyền, vô hiệu hóa hoặc gỡ Manager đang là A của task chưa DONE trả 422 `RESPONSIBILITY_REQUIRED`; gỡ khỏi team người đang là A của task chưa DONE trong team đó cũng vậy. Guard R (không để task mất R Accepted cuối) chưa có vì chưa có bảng `assignments`; làm và kiểm ở WP-024A/B, WP-026.
8. C33-03.1: số giờ capacity nhận từ 0 đến 168, tối đa 2 chữ số thập phân; sai miền trả 400, không làm tròn.
9. C33-03.2: đặt Main Role kiểm `mainRoleId`, rồi `expectedVersion`, rồi mới xét no-op. Đặt lại đúng Main Role đang có là no-op, không tăng version, không ghi audit.
10. C33-03.3: `GET /workspace-invitations` trả mọi trạng thái, mới nhất trước, cùng thời điểm thì theo `id`.

Task (WP-015A) theo contract `0.3.4-draft`, revision `0.3.5-draft` (37 quy tắc C34-01–C34-07, PM duyệt hướng hoàn thiện ở CWRM-34 #10233; thành baseline trên main khi PR #15 được merge ngày 04/12/2026, `544a5da`) và Scope v0.2 Final:

- Quyền: `GET /tasks` cần membership ACTIVE (`workspaceId` trên query); Manager thấy task mọi team, Member chỉ task của team mình đang là thành viên ACTIVE. `GET /tasks/{taskId}` theo `TASK_ACCESS`; Member ngoài team nhận 404 như task không tồn tại. Sửa task cần Manager; Member trong team nhận 403, ngoài team nhận 404.
- `POST /tasks` không có `workspaceId` trên URL; workspace lấy từ `teamId` trong body. A phải là Manager ACTIVE của workspace và thành viên ACTIVE của team (422 `ACCOUNTABLE_NOT_MANAGER`); milestone khác team trả 422 `MILESTONE_TEAM_MISMATCH`.
- `PATCH /tasks/{taskId}` không nhận `status`, `accountableUserId`, `openWork` (400). Task DONE trả 422 `INVALID_STATE_TRANSITION`. Thứ tự kiểm: tham chiếu trong body, `expectedVersion`, trạng thái, lý do khi đổi deadline (C34-05.1), rồi no-op (không tăng version, không ghi audit).
- Mọi bộ lọc chạy trên dữ liệu thật, kể cả `riskLevel` từ WP-037; giá trị sai miền trả 400.
- Phần thuộc module chưa có trả đúng hiện trạng, không bịa: không có R, chỗ giữ, request, dependency, blocker hay C/I (mảng rỗng, số đếm 0); `openWork.state` lấy từ cột `open_work_*` (NOT_OPENED/OPEN/CLOSED). `availableActions` chỉ gồm action đã có endpoint: `EDIT_TASK`, `UPDATE_REQUIRED_PEOPLE` cho Manager khi task chưa DONE. Chưa có assignment nên `PATCH required-people` chưa có chỗ nào đang giữ để chặn giảm.
- Migration `20261128000000_wp015a_task_core` thay `open_work_open` bằng `open_work_opened_at`/`open_work_closed_at`/`open_work_closed_reason` và thêm các mốc R13 theo ERD. CHECK: task IN_PROGRESS phải có `current_in_progress_since`, task REVIEW phải có `current_review_since` (cam kết ở CWRM-37 #10209).

Quyết định PM cho các điểm contract 0.3.4-draft chưa quy định (CWRM-34 #10233, 28/11/2026). Bảy điểm WP-015A tự chọn ở `05fe230` khớp với quyết định, trừ C34-05.1 đã sửa:

1. C34-01: `deadlineAfter`/`deadlineBefore` là khoảng nửa mở `deadlineAt >= deadlineAfter` và `deadlineAt < deadlineBefore`, dùng riêng hoặc cùng nhau, so sánh thời điểm sau khi chuẩn hóa múi giờ.
2. C34-02: danh sách sắp theo `deadlineAt` tăng dần, cùng hạn thì theo `id`; lọc theo quyền và bộ lọc trước, rồi mới sắp và phân trang. Không tự ưu tiên risk, priority hay status.
3. C34-03: `POST /tasks` với team không tồn tại hoặc ngoài phạm vi caller được thấy (workspace khác, Member không thuộc team) trả cùng một lỗi 400 `VALIDATION_ERROR` với `details.fields.teamId`. Thấy team nhưng không phải Manager của workspace chứa team trả 403. Endpoint truy cập task trực tiếp vẫn trả 404 ngoài phạm vi.
4. C34-04: milestone không tồn tại hoặc thuộc workspace khác trả 400 (`fields.milestoneId`); cùng workspace nhưng khác team trả 422 `MILESTONE_TEAM_MISMATCH`. Role/skill yêu cầu ngoài workspace trả 400 kèm `details.unknownRoleIds`/`unknownSkillIds`. Tham chiếu sai thì không ghi gì. Role/skill của task không chặn Member apply Open Work. Ca phụ thuộc Milestone API kiểm ở WP-015B.
5. C34-05: cần `reason` khi đổi `deadlineType` (FIXED → FLEXIBLE và FLEXIBLE → FIXED) hoặc đổi `deadlineAt` của task đang FIXED. Không cần khi chỉ đổi thời điểm của deadline FLEXIBLE, chỉ sửa trường khác, hoặc deadline không đổi thật. `reason` rỗng hoặc chỉ có khoảng trắng trả 400. **Sửa so với `05fe230`:** trước đây đổi FLEXIBLE → FIXED không cần `reason` (Ban báo FAIL ở CWRM-34 #10239).
6. C34-06: giới hạn kỹ thuật của DB, không phải giới hạn nghiệp vụ: `effortEstimateHours` từ 0 đến 999999.99, tối đa 2 chữ số thập phân (DECIMAL(8,2)), null khác 0; `requiredPeople` nguyên từ 1 đến 2147483647. Vượt miền trả 400, không làm tròn. `deadlineAt` phải có giờ và múi giờ, lưu UTC. Không giảm `requiredPeople` dưới `occupiedSlots`: chưa có assignment nên kiểm ở WP-024A/B.
7. C34-07: Member chỉ thấy task của team mình là thành viên ACTIVE. Lọc theo `teamId` ngoài phạm vi hoặc không tồn tại trả 200 với trang rỗng, không lộ tên team hay số task. Caller không có membership ACTIVE trong workspace nhận 404. Bộ lọc chưa hỗ trợ vẫn trả 422 `FILTER_NOT_AVAILABLE`, không dùng 200 rỗng để che.
8. C34-08 (CWRM-34 #10268, 01/12/2026): `description` tối đa 10000 ký tự ở cả tạo và sửa (không trim; `null` khi sửa là xóa mô tả). `reason` dài 1–2000 ký tự tính sau khi bỏ khoảng trắng đầu và cuối. Độ dài đếm theo ký tự (code point), giống `maxLength` của OpenAPI. Vượt giới hạn trả 400 `VALIDATION_ERROR` theo đúng trường, không cắt chuỗi, không đổi dữ liệu và không ghi audit. Đây là giới hạn kích thước đầu vào; cột DB vẫn là `TEXT`.

Milestone (WP-015B, CWRM-43) theo M-01–M-08 PM duyệt ở CWRM-39 #10349 (M-05 đã điều chỉnh), revision `0.3.6-draft` (thành baseline trên main khi PR #18 được merge ngày 06/12/2026, `9307eba`):

- Quyền: list theo `TEAM_ACCESS` (Manager của workspace hoặc thành viên ACTIVE của team; ngoài phạm vi 404). Tạo, sửa, xác nhận cần Manager; Member trong team nhận 403, ngoài team 404.
- Chỉ lưu `OPEN`/`COMPLETED`; `READY`, `doneTaskCount`, `totalTaskCount` tính khi đọc. READY khi có ít nhất một task và mọi task DONE. COMPLETED không quay lại trạng thái khác.
- `name` 1–160 ký tự sau trim, `description` tối đa 10000 (chuỗi rỗng lưu null; PATCH thiếu `description` thì giữ nguyên), `deadlineAt` phải có múi giờ. PATCH bắt buộc `expectedVersion` (M-01).
- Sửa milestone COMPLETED, hoặc xác nhận khi chưa READY hay đã COMPLETED, trả 422 `INVALID_STATE_TRANSITION`. Thứ tự kiểm: quyền, `expectedVersion` (409), trạng thái. PATCH no-op không tăng version, không ghi audit.
- M-05: tạo task vào milestone COMPLETED, hoặc sửa task để chuyển vào hay ra khỏi milestone COMPLETED, trả 422 `INVALID_STATE_TRANSITION` (`details.milestoneId`, `details.milestoneStatus`) và không ghi gì. Gửi lại đúng milestone đang có là no-op. Thứ tự kiểm ở `PATCH /tasks/{taskId}`: tham chiếu, `expectedVersion`, task DONE, milestone COMPLETED, lý do, no-op.
- Khóa: xác nhận khóa milestone `FOR UPDATE`; tạo/sửa task khi đổi milestone khóa milestone cũ và mới `FOR SHARE` theo thứ tự id. Vì vậy tập task không đổi được giữa lúc đếm và lúc ghi COMPLETED, và không có deadlock. API đổi status task (WP khác) cũng phải khóa milestone như vậy.
- Audit `MILESTONE_CREATED`, `MILESTONE_UPDATED`, `MILESTONE_COMPLETED`. Migration `20261205000000_wp015b_milestone` thêm `status`, `confirmed_at`, `confirmed_by_user_id`, `version` và CHECK: COMPLETED đi cùng đủ hai mốc xác nhận.

Direct Assignment (WP-024A, CWRM-44):

- `expectedVersion` của `direct-assignments` là version của **task**; thành công tăng version task vì `occupiedSlots` đổi. `respond`, `manager-end`, `task-role` dùng version của **assignment**. Respond và manager-end cũng tăng version task.
- Mọi thao tác ghi khóa task `FOR UPDATE` rồi mới khóa assignment, nên hai request tranh slot không vượt `requiredPeople` (409 `CAPACITY_EXCEEDED` hoặc `VERSION_CONFLICT`). `occupiedSlots` = R Accepted hiệu lực + Direct Pending.
- Người nhận phải là thành viên ACTIVE của team và workspace (400 kèm `details.invalidUserIds`); đã là R hoặc đang có Direct Pending trả 409 `UNIQUE_CONFLICT`. Accept tạo R nhưng không Start task; Decline không bắt buộc lý do, lưu `responseReason` nếu có và trả slot. Hủy đề nghị giữ status `PENDING_ACCEPTANCE` với `endedReason=CANCELLED_BY_MANAGER`; kết thúc R cuối trả 422 `RESPONSIBILITY_REQUIRED`.
- Task REVIEW trả 422 `ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW`, task DONE trả 422 `INVALID_STATE_TRANSITION`. `PATCH /tasks/{taskId}/required-people` không giảm dưới `occupiedSlots` (409 `CAPACITY_EXCEEDED`, C34-06.5). Role đang là Task Role thì không xóa được.
- Audit `ASSIGNMENT_CREATED`, `ASSIGNMENT_ACCEPTED`, `ASSIGNMENT_DECLINED`, `ASSIGNMENT_CANCELLED`, `ASSIGNMENT_ENDED`, `ASSIGNMENT_TASK_ROLE_CHANGED` (kèm reason). Migration `20261207000000_wp024a_direct_assignment` tạo bảng `assignments` với partial unique cho R hiệu lực, Direct Pending, replacement chờ và CHECK trạng thái.
- Open Work (WP-025, CWRM-50): request Pending không giữ slot và không tăng version task; `expectedVersion` của apply, open, close, approve là version của task. `TEMPORARILY_FULL` được suy ra khi Direct Pending giữ hết chỗ còn thiếu (apply trả 409 `OPEN_WORK_TEMPORARILY_FULL`); chưa mở hoặc đã đóng trả 422 `OPEN_WORK_CLOSED`. Approve khóa task, kiểm lại team ACTIVE và slot, tạo assignment ACCEPTED nguồn OPEN_WORK. Đủ R thì đóng `FILLED` và reject Pending (`decidedByUserId` null); Manager đóng thì `MANAGER_CLOSED`. Manager mở lại được khi còn thiếu R. Role/Skill chỉ để hiển thị fit trong eligibility. Migration `20261207010000_wp025_open_work`.
- Withdrawal và replacement (WP-024B, CWRM-49): chỉ chủ một R Accepted còn hiệu lực được xin rút (lý do bắt buộc, `expectedVersion` là version assignment); request PENDING không kết thúc R, mỗi assignment tối đa một request PENDING (409 `UNIQUE_CONFLICT`). Cancel/approve/reject dùng version của request. Approve kết thúc assignment `WITHDRAWN` và tăng version task; rút R cuối trả 422 `RESPONSIBILITY_REQUIRED`, khi đó Manager gửi replacement. Replacement chỉ cho R Accepted, không chiếm slot, tối đa một replacement chờ mỗi assignment; bỏ trống `taskRoleId` thì kế thừa Task Role cũ. Accept replacement kết thúc R cũ `REPLACED` trong cùng transaction; R cũ đã kết thúc thì R mới cần còn slot (409 `CAPACITY_EXCEEDED`). R kết thúc bằng replacement hoặc Manager thì withdrawal PENDING của R đó chuyển APPROVED. Audit `WITHDRAWAL_REQUESTED|APPROVED|REJECTED|CANCELLED`, `ASSIGNMENT_WITHDRAWN`, `ASSIGNMENT_REPLACED`. Migration `20261208000000_wp024b_withdrawal`.
- RACI, checklist và Review (WP-026, CWRM-51): C/I lưu ở `task_raci_contacts` (chỉ thành viên ACTIVE của team, không cấp quyền); chuyển A cần Manager ACTIVE trong team và lý do. Checklist thuộc từng assignment, chỉ chủ R sửa khi task TO_DO/IN_PROGRESS/BLOCKED. Xác nhận/hủy xác nhận chỉ khi IN_PROGRESS; checklist dở chỉ tạo warning `CHECKLIST_INCOMPLETE`. Start cần R Accepted và A hợp lệ (Manager hoặc R gọi). Submit Review cần progress 100, mọi R đã xác nhận, không còn blocker OPEN; Approve/Return chỉ A hiện hành, Return reset xác nhận của các R được chọn và mở đợt R13 mới. Hook R13 `recordQualifyingActivity` ghi `lastQualifyingActivityAt` khi đổi isDone thật hoặc xác nhận thật, không tăng version task. Bảng `blockers` có sẵn để guard đọc, API báo/resolve thuộc WP-036; guard predecessor DONE cũng chờ WP-036. Migration `20261208010000_wp026_raci_checklist_blockers`.
- Progress, blocker và dependency (WP-036, CWRM-52): progress do Manager hoặc R cập nhật khi IN_PROGRESS/BLOCKED; giá trị trùng là no-op (`update: null`), đổi thật thì ghi `progress_updates` và reset R13. Can thiệp của Manager cần reason, không reset R13, `intervention.id` là id audit `TASK_MANAGER_INTERVENTION`. Effort: Manager phân bổ estimate cho R Accepted, tổng không vượt estimate của task (422 `EFFORT_ALLOCATION_EXCEEDED`); remaining do chủ R hoặc Manager kèm reason. Blocker do R báo, tăng version task, chỉ chủ R resolve; assignment đã kết thúc thì chỉ A hiện hành resolve kèm `resolutionNote` (PM-03). Block/unblock do Manager, unblock trả 422 `OPEN_BLOCKERS_EXIST` khi còn blocker OPEN; mỗi đợt BLOCKED lưu ở `blocked_periods`. Comment không reset R13 và không đổi version; Work Update reset R13, trùng bản gần nhất của cùng tác giả trả 422 `WORK_UPDATE_DUPLICATE`. Dependency Finish-to-Start cùng workspace, successor phải TO_DO; thêm cạnh giữ advisory lock theo workspace và kiểm vòng bằng recursive CTE (422 `DEPENDENCY_CYCLE`); Start chờ mọi predecessor DONE (422 `PREDECESSOR_NOT_DONE`). Task trả `predecessors`, `successors`, `affectedTaskCount`. R09 sau khi đổi remaining và `PREDECESSOR_AT_RISK` chờ WP-037. Migration `20261208020000_wp036_progress_blocker_dependency`.
- `AssignmentService.isActiveResponsible(tx, scope)` là adapter cho `AI_ASSIGNMENT_ACCESS` của CWRM-46: chỉ true với assignment ACCEPTED chưa kết thúc và giữ `FOR SHARE` trên dòng đó tới khi commit.

Mọi mốc thời gian nghiệp vụ (`respondedAt`, `declaredAt`, `approvedAt`, `audit_logs.created_at`...) lấy từ đồng hồ của ứng dụng (`src/common/clock.ts`), không lấy từ `now()` của PostgreSQL. `audit_logs` có trigger chặn UPDATE/DELETE; mọi thay đổi ở trên đều ghi audit trong cùng transaction.

ERD mô tả các trạng thái bằng `VARCHAR` kèm `CHECK`; schema CWRM-12 dùng enum PostgreSQL của Prisma cho các miền trạng thái, assignment mode, priority và deadline type. Các mã enum vẫn giữ dạng UPPER_SNAKE_CASE. Một số kiểm tra miền số và unique theo tên không phân biệt chữ hoa/thường được bổ sung trực tiếp trong migration SQL.

## Lỗi thường gặp

- Docker chưa bật: mở Docker Desktop rồi chạy lại `npm run db:up`.
- Cổng `3001` đã được dùng: đổi `PORT` trong `.env`.
- `npm run db:up` báo `port is already allocated`: cổng `5433` đã có chương trình khác dùng. Đổi `POSTGRES_PORT` trong `.env` sang cổng khác và sửa cùng số đó trong `DATABASE_URL`.
- Health trả 503 dù container đang chạy: kiểm tra cổng trong `DATABASE_URL` có khớp `POSTGRES_PORT` không.
- Chưa tạo `.env`: sao chép `.env.example` thành `.env` trước khi cài hoặc chạy ứng dụng.
- Seed báo thiếu mật khẩu: đặt `SEED_DEMO_PASSWORD` trong `.env` rồi chạy lại `npm run db:seed`.

## Ghi chú bảo mật

Không commit `.env` hoặc mật khẩu dùng thật. Các giá trị trong `.env.example` chỉ dành cho máy cá nhân; hãy thay chúng trước khi dùng ở môi trường khác. Dữ liệu tài khoản và nội dung seed là dữ liệu giả.
