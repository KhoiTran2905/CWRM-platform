# CWRM-70 — Đối chiếu Runbook Phase 3 cho Frontend (10/12/2026)

Phạm vi: xác nhận FE port 3300, `CWRM_API_BASE_URL`, origin/CORS và lệnh chạy
development/production. Không sửa backend, contract, migration hoặc seed.

Nguồn đối chiếu:
- Cấu hình FE/BE local trên nhánh tích hợp `origin/main` `3b70622` (`frontend/.env.example`, `frontend/README.md`, `src/app/api/**`, `src/lib/auth/server.ts`, `src/lib/task/backend.ts`).
- Gói PM-12 của Bảo trên Drive (`CWRM_PM12_Local_Preparation.zip`, file ID `1cq694Sjj5iwvmrM7oY7cKcr-zO7kiSh2`, đã tải bản sao chỉ đọc để đối chiếu `Runbook/docs/delivery/CWRM-70-runbook.md`; không sửa ZIP và không coi Runbook là Final).

## Kết luận đối chiếu cấu hình FE (PM-12)

| Điều kiện Runbook | Gói PM-12 (`Runbook/docs/delivery/CWRM-70-runbook.md`) | Hiện trạng FE (`sprint4-fe-main`) | Kết luận |
| --- | --- | --- | --- |
| FE port `3300` | Dòng 26, 98, 101: `FE 3300`, `npm run start -- -p 3300`, `npm run dev -- -p 3300` | `frontend/README.md` ghi `npm run dev -- -p 3300` và `npm run start -- -p 3300` | **Khớp `3300`** |
| BE port `3001` & `CWRM_API_BASE_URL` | Dòng 26, 46, 87, 95: `PORT=3001`, `CWRM_API_BASE_URL=http://localhost:3001/api/v1` | `frontend/.env.example`: `CWRM_API_BASE_URL=http://localhost:3001/api/v1` (server-side only) | **Khớp `3001`**, không dùng `NEXT_PUBLIC_*` cho token/API nội bộ |
| Origin/CORS | Dòng 47, 95: `CORS_ORIGIN=http://localhost:3300` | `frontend/README.md`: `CORS_ORIGIN=http://localhost:3300` | **Khớp** |
| Cờ demo cũ (`NEXT_PUBLIC_TASK_API_ENABLED`) | Dòng 95 còn nhắc rà `lib/api/client.ts` và xác nhận call site sau #26/#30 | Đã bỏ cờ khỏi `.env.example` / `README.md`; `/manager` và `/review` không còn gọi `lib/api/client.ts` | **Đã xác nhận không cần bật cờ cũ** (cập nhật ghi chú ở dòng 95 khi chốt RC) |
| Web → proxy → API → DB | Dòng 104–107: giữ **Pending** đến khi tích hợp exact SHA | Port `3001`/`3300` đóng, chưa có BE + DB QA riêng | **NOT RUN** |
| Dòng phụ thuộc SHA cuối | Dòng 12–13 (#26/#30/RC), dòng 95, 104–107, 177–183, 192–195 | Đã vào #26/#30/#32 trên `3b70622`; PR #31/#21 và RC cuối còn chờ | **Pending exact SHA cuối** |

## Lệnh chạy development

```bash
cd frontend
npm ci
cp .env.example .env.local
# .env.local (server-side):
# CWRM_API_BASE_URL=http://localhost:3001/api/v1

npm run dev -- -p 3300
# Mở http://localhost:3300
```

PowerShell tương đương:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev -- -p 3300
```

## Lệnh chạy production (local)

```bash
cd frontend
npm ci
npm run build
npm run start -- -p 3300
# hoặc: PORT=3300 npm run start
```

PowerShell:

```powershell
cd frontend
npm ci
npm run build
$env:PORT=3300; npm run start
```

Lưu ý: `npm run build` dùng `next build --webpack`; `npm run start` chỉ chạy sau khi
build thành công. Không dùng `next dev` cho production.

## Cấu hình backend đi kèm (không sửa trong lượt này)

- `PORT=3001`.
- `CORS_ORIGIN=http://localhost:3300` khi FE chạy 3300; nhiều origin thì phân tách phẩy.
- `DATABASE_URL` trỏ PostgreSQL QA riêng; không trỏ DB development/UAT của nhóm.
- Nếu dùng Docker Compose, đặt `COMPOSE_PROJECT_NAME` riêng trước `db:up` theo Runbook
  Phase 3 (R4) để không ghi vào project `cwrm` của dev.

## Điều kiện để chạy ca Web → proxy → API → DB

1. Backend `main` (hoặc SHA tích hợp được duyệt) chạy ở 3001 với PostgreSQL QA riêng.
2. `.env.local` của FE trỏ đúng `http://localhost:3001/api/v1`; CORS cho 3300.
3. Có tài khoản/seed QA; **không** seed/reset DB development hoặc UAT của nhóm.
4. Đăng nhập, chọn Workspace, mở `/tasks` và `/risk`; kiểm ít nhất một GET và một
   mutation qua proxy, xác nhận dữ liệu xuống DB bằng câu truy vấn chỉ đọc.

Trạng thái lượt này: **NOT RUN**. Chưa có evidence Web–API–DB cho bản bàn giao.
