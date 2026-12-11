# CWRM-70 / WP-046 — BAU Runbook và Incident/Rollback Playbook
**Draft Final Integration Preparation | 11/12/2026 | Owner thực thi: Lê Đình Bảo | Chưa phát hành Final**

## 1. Mục đích và phạm vi
Tái lập Web–API–DB, dữ liệu demo Marketing/Ads, cấu hình AI an toàn và hướng dẫn xử lý sự cố/rollback. WBS 1.6.04, DEL06/PB22/NQ09; liên kết AC13/14. Budget gốc 4h, forecast chuyển vai trò 5h, actual chưa xác nhận. Không thay Scope/WBS. WP-005 Done theo WBS; WP-040B và WP-045 còn chờ Ready. WP-051/CWRM-67 đo độc lập, không tự công nhận rollback đạt.

| Thành phần | Tham chiếu đã đọc | Giới hạn |
|---|---|---|
| Baseline rehearsal | Main `162d2591ea16f33eb30bea9017242ae4dd1e1132` có trong ancestry của #21 `a57b6876a8600ee17370fc50233b8f2e47e7291e` | #21 mở. RC cuối Pending |
| Backend — evidence lịch sử | PR #29 `03cc4a2cf79ccba5939b83f7b4208059ba982375` | Candidate sơ bộ; chưa có Risk/AI tích hợp cuối |
| AI | PR #21 published tree `cf157d1009cb9e0920ac9ea167695f66dac18593` | Binding có trong rehearsal. Gemini live Pending |
| PR #38 / #39 | `7aba4c80654bd3e581af9f6b60624c55b222d159` / `24dbbc0150fcb565554f9557fdf02d4abf0c9e20` | Cả hai mở. HOURLY startup phụ thuộc #38. #39 chỉ đối chiếu README |
| Frontend | Exact SHA bàn giao Pending | Hiệp xác nhận candidate bàn giao và đường Web–API–DB |
| RC cuối / last-known-good (LKG) | **Pending** | Khôi/Hiệp xác nhận SHA và contract; không chọn mặc định một PR làm release |

Evidence H54-01–03: Jira CWRM-54 #10519, worklog Bảo #10085 (60m); 9/9 migration fresh, 209/209 tests, health 200→503→200 trên #29. Tái sử dụng bằng chứng, không chạy lại suite cũ hoặc tính lại effort WP-045. ZIP local đã được báo cáo, URL Drive chưa xác minh.

OpenAPI và Swagger runtime trên rehearsal đều khai báo `0.3.7-draft`. Contract RC cuối chờ xác nhận. Theo PM-08, Khôi xử lý dependency audit trong H54-06 theo C54-D08–D15. Phase 3 giữ Prisma 7.10.1 và pg 8.23.1.

Migration theo baseline: 9 trên main Phase 3 `3cba9da`, 11 trên Risk #31 `cda957bbb2dbe4bed0e13e06deb7272cf9e18031`. Main `162d2591` có 11 migration, published #21 có 13. Đối chiếu checksum và ledger theo exact SHA của mỗi môi trường.

Evidence hardening #32 tại `80da17dda4133466a0040a18f36cd06131e04b0a`: audit đầy đủ 0 Critical / 3 High / 2 Low, audit omit-dev 0 Critical / 3 High. Đây là phạm vi dependency của candidate #32 theo evidence PM, audit RC cuối Pending.

## 2. Điều kiện trước khi cài
- Dùng Node.js 24.22.2 và `npm ci` cho cấu hình bàn giao. Git, Docker Desktop/Compose, Node đúng `engines` backend (^22.22.3 hoặc ^24.15.0 hoặc >=26), npm; PostgreSQL 17-alpine. Node 26.13.1 đã được báo cáo chạy candidate H54; phiên bản môi trường độc lập phải ghi thực tế. Không dùng yêu cầu Node 20+ cũ trong README gốc.
- Xác nhận exact SHA duy nhất của monorepo đã tích hợp; nếu chạy thử chỉ dùng candidate đã chốt và ghi rõ giới hạn. Không tự gộp các PR hoặc coi mock là sản phẩm thật. Kiểm tra `git status`, remote, `git rev-parse HEAD`, lockfile; dùng worktree/clone riêng.
- Tạo môi trường demo/kiểm thử riêng, không sử dụng DB dev, UAT đang hoạt động, hoặc DB thật. Chọn project Docker `cwrm-wp046` và cổng còn trống, ví dụ PG 55455, BE 3001, FE 3300; ghi thực tế. Không dùng lại project `cwrm` hay `cwrm-h54`.
- Các ví dụ PowerShell sau chỉ áp dụng sau khi kiểm tra đường dẫn, project, DB, role và port. Dừng khi bất kỳ lệnh có exit khác 0. Không lưu mật khẩu/token/key/URL xác thực vào evidence. Không ghi đè `.env` hoặc `.env.local` đã có.

## 3. Cấu hình và cài Backend
Từ thư mục backend của worktree độc lập:
```powershell
$env:COMPOSE_PROJECT_NAME = 'cwrm-wp046'
if (Test-Path .env) { throw 'Use a dedicated worktree with no existing backend .env' }
# Bootstrap a new local file, then edit all demo values before running DB commands.
Copy-Item .env.example .env
node --version
npm.cmd --version
docker version
docker compose version
```
Sửa **file local chưa track** `.env` trước khi chạy lệnh database. Dừng nếu file trỏ đến `cwrm_dev`, dev/UAT hoặc cổng/project dùng chung. Project mặc định `cwrm` chỉ dành cho môi trường development tương ứng. Không chép bí mật production. Dùng secret ngẫu nhiên riêng; các placeholder dưới đây phải thay bằng giá trị thật của môi trường demo, không chạy nguyên mẫu.

| Biến | Giá trị/kiểm soát |
|---|---|
| NODE_ENV | production cho smoke release |
| PORT | 3001 (ví dụ) |
| CORS_ORIGIN | http://localhost:3300 (đúng origin FE thực tế) |
| JWT_SECRET | khóa riêng >=32 ký tự, không dùng mẫu |
| JWT_EXPIRES_IN_SECONDS | 3600 mặc định, 60–86400 |
| BCRYPT_COST | 10 mặc định, 4–15; không dùng test cost để thay baseline |
| POSTGRES_USER | cwrm (ví dụ, xác minh role thực tế) |
| POSTGRES_PASSWORD | mật khẩu ngẫu nhiên riêng |
| POSTGRES_DB | cwrm_wp046_demo |
| POSTGRES_PORT | 55455 (ví dụ) |
| DATABASE_URL | postgresql://<user>:<encoded-password>@localhost:55455/cwrm_wp046_demo?schema=public |
| TEST_DATABASE_URL | DB riêng kết thúc `_test`; chỉ dùng nếu Ban/Khôi cần integration test |
| SEED_DEMO_PASSWORD | mật khẩu riêng của tài khoản giả, không chia sẻ trong log |
| Gemini | Backend process dùng `GEMINI_API_KEY` qua secret injection, `GEMINI_MODEL` mặc định `gemini-3.1-flash-lite`. Live Pending |

Trong terminal riêng, đặt `COMPOSE_PROJECT_NAME=cwrm-wp046` như trên. Kiểm tra tên biến process đang đặt bằng lệnh dưới đây. Dừng nếu có biến override ngoài chủ đích, nhất là `DATABASE_URL`, `POSTGRES_*`, `COMPOSE_*` và `DOCKER_HOST`/`DOCKER_CONTEXT`. Chỉ xem cấu hình bí mật trong terminal/editor local và giữ giá trị ngoài evidence.

```powershell
Get-ChildItem Env: | Where-Object Name -match '^(DATABASE_URL|TEST_DATABASE_URL|POSTGRES_|COMPOSE_|DOCKER_|SEED_DEMO_PASSWORD|JWT_SECRET|BCRYPT_COST|PORT)' | Select-Object -ExpandProperty Name
docker context show
docker compose -p cwrm-wp046 ps -a
docker volume ls --filter label=com.docker.compose.project=cwrm-wp046
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -in 55455,3001,3300
```

Với baseline mới, dừng nếu project/volume đã tồn tại hoặc cổng đã có listener. Đối chiếu riêng host loopback, port, tên database và role của `DATABASE_URL` với bảng cấu hình trước khi chạy lệnh tiếp theo. So sánh bằng editor local, không in URL hoặc `docker compose config` vào log.

```powershell
npm.cmd ci
if ($env:COMPOSE_PROJECT_NAME -cne 'cwrm-wp046') { throw 'Expected COMPOSE_PROJECT_NAME=cwrm-wp046' }
npm.cmd run db:up
docker compose -p cwrm-wp046 port db 5432
docker inspect --format '{{range .Mounts}}{{.Name}}:{{.Destination}}{{end}}' cwrm-wp046-db-1
docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' cwrm-wp046_cwrm_postgres_data
docker compose -p cwrm-wp046 exec -T db psql -U cwrm -d cwrm_wp046_demo -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_user;'
# Chỉ tiếp tục nếu port, mount, nhãn project, database và role đều đúng.
npm.cmd run db:deploy
npm.cmd exec -- prisma migrate status
npm.cmd run db:seed
npm.cmd run build
npm.cmd run start:prod
```
Backend gọi `app.listen(config.port)`. Trước demo/UAT, chạy trong môi trường mạng cô lập hoặc dùng Windows Firewall do owner duyệt, rồi xác minh địa chỉ listener của BE/FE/DB (ví dụ `Get-NetTCPConnection -State Listen`). Giữ JWT TTL 3600 giây, tài khoản thử và proxy loopback. Gate demo/UAT BLOCKED khi chưa có evidence cô lập.

Trên terminal khác: `curl.exe -i http://localhost:3001/api/v1/health` (expected 200 `{"status":"ok"}`). Swagger `/api/docs`, JSON `/api/docs-json`; đối chiếu revision contract thực tế. Health 200 không chứng minh API nghiệp vụ hoặc Gemini hoạt động. Nếu migration/seed/build lỗi: dừng, ghi exit code và finding; không reset/force/db push hoặc sửa migration đã áp dụng.

## 4. Cài Frontend và chạy Web–API–DB
Terminal khác, trong `frontend/` cùng exact SHA. Cổng demo 3300 và API base URL dưới đây chờ Hiệp xác nhận trên bản tích hợp cuối.
```powershell
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm.cmd ci
```
Cấu hình server-side `CWRM_API_BASE_URL=http://localhost:3001/api/v1` và đặt Backend `CORS_ORIGIN=http://localhost:3300`. Trên main `3cba9da`, proxy Next.js cho Auth/Workspace và Task dùng URL server-side. Riêng `frontend/src/lib/api/client.ts` dùng `NEXT_PUBLIC_API_BASE_URL` và `NEXT_PUBLIC_TASK_API_ENABLED`; khi thiếu URL hoặc cờ khác `true`, client trả dữ liệu minh họa. Bật cờ chỉ thay đổi nhánh của client này. Hiệp xác nhận route và call site trên exact SHA. Smoke dùng đường proxy thật và không bật cờ để dùng dữ liệu minh họa. Giữ token trong cookie HttpOnly và ngoài các biến `NEXT_PUBLIC_*`.
```powershell
npm.cmd run build
npm.cmd run start -- -H 127.0.0.1 -p 3300
```

Chạy phát triển bằng `npm run dev -- -p 3300`. Dùng lệnh `start` ở trên cho production local sau build.
### Kiểm chứng Web → proxy → API → PostgreSQL

1. Sau khi Hiệp xác nhận bản Frontend tích hợp, ghi exact SHA, contract, cổng và các màn hình trong phạm vi. Khởi động Web, API và PostgreSQL demo riêng với fixture FINAL-05. Xác minh DB đích và chạy SQL chỉ đọc để lấy mốc đối chiếu.
2. Trên Web `http://localhost:3300`, đăng nhập, chọn Marketing Demo, mở luồng Task thật. Trong Network ghi path/status của request cùng origin, ví dụ `POST /api/auth/login` và `GET /api/tasks` khi UI đã xác nhận dùng route này. Đối chiếu log server Next.js và Backend cho cùng request tới `/api/v1/auth/login` hoặc `/api/v1/tasks` bằng timestamp hoặc correlation ID nếu có. Che cookie, JWT và mật khẩu.
3. Đối chiếu Task ID, Team, milestone và quyền hiển thị giữa UI, API và PostgreSQL của cùng môi trường. Kiểm tra Manager và Member/An theo Team, cùng ca outsider bị từ chối. Ghi kết quả theo từng màn hình. Nếu màn hình trả fixture, thiếu dấu vết Backend hoặc sai contract, giữ ca đó Pending hoặc ghi Fail theo kết quả.
4. Giữ Web–API–DB smoke **Pending** đến khi có exact SHA Frontend được xác nhận và thực hiện đủ quy trình. Dữ liệu minh họa, script dùng backend giả lập và Backend health/login riêng không phải evidence của chuỗi này.


## 5. Nạp và cập nhật dữ liệu

Dùng `verify-seed.sql` cho DB demo thuần chứa fixture FINAL-05. Script kiểm tra số lượng tuyệt đối trong tập bản ghi và phạm vi mà từng assertion truy vấn. FAIL trên DB có thêm account, Team hoặc dữ liệu có thể đúng thiết kế khi phần bổ sung ảnh hưởng các assertion.

Seed chuyển Ads sang Team Ads và giữ Task ID. Rerun trên DB cũ có Assignment, RACI hoặc Open Work của Marketing có thể làm quan hệ lệch Team. Dùng DB demo mới hoặc restore baseline phù hợp. Dành lệnh seed cho DB demo chưa phát sinh nghiệp vụ và tránh DB nghiệp vụ hoặc UAT.

Bản prep WP-046 bổ sung seed FINAL-05 gồm 5 tài khoản, 2 Team và 3 Task. Manager active ở Marketing và Ads, là A của cả 3 Task. An active ở Ads, outsider ở ngoài workspace. Campaign Launch chỉ gồm Content và Poster thuộc Marketing. Ads thuộc Team Ads, milestone rỗng, nhận cạnh Finish-to-Start từ Poster. Xem [dữ liệu demo](../../backend/README.md#tài-khoản-demo). Fixture student, Risk và AI còn Pending theo nguồn và contract đã duyệt. Khi chốt fixture student, dùng workspace demo phụ. Chỉ dùng dữ liệu giả và giữ các ID hiện có. Trên DB demo fresh sau migration, chạy `npm.cmd run db:seed` hai lần trước khi thao tác nghiệp vụ; đối chiếu ID, số lượng và quan hệ trong phạm vi demo, không đòi deadline giống tuyệt đối nếu seed tính theo thời gian chạy. Không gọi seed hiện tại như reset hoàn chỉnh: code có thể reset Task/version/deadline nhưng giữ assignment/blocker/dependency/audit/capacity đã thay đổi. Không rerun seed trên UAT đang thực hiện. Dùng một DB demo mới hoặc restore baseline snapshot, giữ chứng cứ cũ.

Khi update release: lưu SHA/contract trước và sau; backup trước migration; ngừng tác vụ ghi; áp dụng migration được owner review bằng `db:deploy`; chạy seed chỉ khi target là demo mới/đã được cho phép; kiểm tra quan hệ FINAL-05; ghi kết quả. Không sửa checksum migration cũ. WP-045 chịu trách nhiệm validation migration/upgrade kỹ thuật; WP-046 dùng evidence đó để hướng dẫn.

## 6. Incident response (đề xuất thao tác, chưa phải kết quả)
| Tín hiệu | Hành động tại chỗ | Chuyển xử lý |
|---|---|---|
| Health 503/DB mất kết nối | Ngừng thao tác ghi, kiểm tra đúng Compose project và DB health, log đã che bí mật; không reset DB. Khôi kiểm tra kết nối/migration. | Khôi; nếu ảnh hưởng release báo Bảo/Ban |
| FE lỗi, sai origin/contract, UI mock | Kiểm tra base URL, cờ build, version; ngừng demo luồng lỗi; không thay mock để báo đạt. | Hiệp + Khôi |
| Gemini timeout/quota/provider lỗi | Giữ Task/Risk nguyên vẹn, lỗi/fallback đúng contract, retry theo cơ chế được duyệt; kiểm server key/config, không log prompt/key. | Ban + Bảo |
| ACL/secret leak, dữ liệu sai, migration thất bại | Dừng phát hành, giới hạn truy cập, giữ evidence đã che secret, báo PM; không sửa dữ liệu tùy tiện. | Khôi/Ban/Bảo; đánh giá Sev theo CWRM-66 |
| RC không khởi động hoặc lỗi chặn | Quyết định rollback dựa trên triage và bản LKG đã kiểm chứng; bảo toàn dữ liệu. | Bảo quyết định; Khôi/Hiệp thực thi; Ban kiểm chứng |

Ghi incident ID, giờ UTC/local, SHA, symptom, impact, owner, quyết định, hành động, evidence, trạng thái phục hồi. Không tự tuyên bố Sev1/2 hoặc Go khi chưa triage; không để AI tự can thiệp nghiệp vụ.

## 7. Rollback — cơ chế đề xuất để kiểm chứng độc lập
Mục tiêu rubric §4.3: rollback dưới 8–10 phút (WBS ~8–10 phút). CWRM-67 #10524 đã diễn tập restore candidate sơ bộ với 24 dòng, 9 bản ghi migration, health HTTP 200 và 3,92 giây. Bài đo rollback ứng dụng độc lập chính thức vẫn Pending. Chuẩn bị trước release: build/lockfile của LKG, exact SHA/contract, cấu hình tương thích, bản backup DB đã kiểm tra đọc được, dung lượng, project/cổng, tài khoản demo và marker để so sánh. LKG phải là bản chạy được xác nhận, không mặc định #29 hoặc main bất kỳ. Không coi việc restart DB H54 là rollback.

### 7.1 Chuẩn bị backup nhất quán trước thay đổi
Trên môi trường demo riêng, dừng FE/BE và writer/scheduler của chính môi trường đó trước backup. Kiểm tra container, project, database và role; các ví dụ sau dùng `cwrm-wp046`, user `cwrm`, DB `cwrm_wp046_demo`; thay bằng giá trị đã xác minh. Đảm bảo thư mục backup mới bên ngoài repo, quyền truy cập hạn chế. Dùng file bên trong container để tránh PowerShell làm hỏng binary qua redirection.
```powershell
# backend directory; only if compose project and DB match the verified demo
$project = 'cwrm-wp046'
$cid = docker compose -p $project ps -q db
if (!$cid) { throw 'No verified database container' }
# Check target and role before dumping. Output contains no passwords.
docker compose -p $project exec -T db psql -U cwrm -d cwrm_wp046_demo -c 'SELECT current_database(), current_user;'
# Stop on failure after every external command.
docker compose -p $project exec -T db pg_dump -U cwrm -d cwrm_wp046_demo -Fc -f /tmp/wp046-before.dump
# Set $backupDir to an existing private directory outside the repo.
docker cp "${cid}:/tmp/wp046-before.dump" "$backupDir/wp046-before.dump"
Get-FileHash "$backupDir/wp046-before.dump" -Algorithm SHA256
docker compose -p $project exec -T db pg_restore --list /tmp/wp046-before.dump
```
Chỉ lưu hash/danh mục/anonymized log vào evidence chung; không upload dump có secret/dữ liệu nhạy cảm. Ghi metadata SHA, database, thời điểm và marker pre-change. Backup thất bại => không thử rollback/freeze. Nếu dữ liệu thật hoặc có ghi sau backup, cần PM/owner quyết định khôi phục dữ liệu và chấp nhận mất thay đổi; không restore đè.

### 7.2 Thực thi rollback an toàn (Ban đo trên môi trường độc lập)
1. Trước bài đo, chuẩn bị bản LKG đã build, backup trước thay đổi và môi trường cô lập. Ghi rõ prep không tính vào thời gian rollback, nhưng ghi riêng thời gian clean setup. Chọn sự cố/trigger có kiểm soát, không đánh hỏng môi trường chung. Bắt đầu đồng hồ khi quyết định/trigger rollback được ghi nhận; không trì hoãn bắt đầu đến sau thao tác phục hồi.
2. Ngừng traffic/BE/FE và writer của candidate lỗi. Lưu evidence, tránh tiếp tục ghi dữ liệu. Nếu app-only rollback, chỉ dùng DB hiện tại khi Khôi xác nhận schema/contract tương thích; nếu không, dùng đường restore dưới đây.
3. Restore backup vào **database mới, trống** trong project test riêng (không `--clean`/`--create` trên DB hiện tại); không drop DB lỗi. Ví dụ trong project rollback đã xác minh với PostgreSQL 17 và role `cwrm` có quyền tạo DB. Dùng tên `cwrm_wp046_restore_v02` để khớp guard của `verify-seed.sql`. Nếu tên đã tồn tại, dừng và chuẩn bị một môi trường rollback cô lập mới với cùng tên DB và role.
```powershell
# Restore environment must be isolated and use the reviewed backup file.
$project = 'cwrm-wp046-rollback'
$cid = docker compose -p $project ps -q db
if (!$cid) { throw 'No verified rollback database container' }
# Verify the rollback container labels, volume and role. Stop if the database already exists.
docker compose -p $project exec -T db createdb -U cwrm cwrm_wp046_restore_v02
# STOP on any failed command, including createdb.
docker cp "$backupDir/wp046-before.dump" "${cid}:/tmp/wp046-restore.dump"
docker compose -p $project exec -T db pg_restore -U cwrm -d cwrm_wp046_restore_v02 --exit-on-error --no-owner --no-privileges /tmp/wp046-restore.dump
# Before starting LKG, verify the restored baseline when it contains the WP-046 demo fixture.
Get-Content -LiteralPath ../docs/delivery/verify-seed.sql -Raw |
    docker compose -p $project exec -T db psql -X -U cwrm -d cwrm_wp046_restore_v02 -v ON_ERROR_STOP=1 -At
```
4. Trỏ **cấu hình local của LKG** vào DB restore và port rollback thực tế; xác minh history phù hợp LKG bằng `prisma migrate status` (không chạy migration RC mới lên bản restore), khởi động BE/FE từ artifact LKG đã chuẩn bị. Kiểm tra health 200, login, Workspace/Task/marker và quan hệ dependency; xác minh version và không leak secret. Nếu LKG có AI/Risk trong scope bài đo thì kiểm tra binding/luồng trọng yếu theo phiên bản; không bỏ tiêu chí để dừng đồng hồ sớm.
5. Dừng đồng hồ chỉ khi các ca smoke đã định trước đạt, DB/marker đúng và phiên bản LKG thực sự phục hồi. Ghi T0, T1, elapsed giây, từng bước, kết quả, lỗi, giới hạn. Đối chiếu target 8–10 phút; nếu không đạt hoặc không có LKG/backup thật thì báo FAIL/Pending/Not Run. Không tự sửa giờ hoặc tính chỉ thời gian restore SQL.
6. Giữ candidate lỗi, DB backup/restore và evidence cho Khôi phân tích; cleanup theo phê duyệt, không xóa volume chung. Ban xác nhận độc lập tại CWRM-67; PM dùng kết quả cho CWRM-66/71, không tự xác nhận G5.

## 8. Gate bàn giao cuối
| Gate | Trạng thái hiện tại | Evidence cần |
|---|---|---|
| Runbook và seed plan | Draft prepared | Tài liệu này, review Khôi/Hiệp |
| Seed FINAL-05 + fixture | SEED-01–05 PASS trên candidate #29, fixture Pending | 5 accounts, 2 Team, 3 Task, 1 milestone, 1 dependency và ID ổn định qua hai lần seed |
| Full integrated BE/FE/Gemini | Pending | Khôi/Hiệp/Ban handoff, contract, config an toàn |
| Backend smoke trên candidate | PASS | Build, health 200, 5/5 login và ACL Workspace/Team trên port QA 3302 ở evidence lịch sử. Phase 3 dùng QA 3312. Cấu hình bàn giao dùng Backend 3001. Web–API–DB tích hợp Pending. |
| Backup/restore baseline SEED-06 | PASS sơ bộ | Custom dump, SHA-256, TOC, DB đích mới, 24 dòng dữ liệu và 9 bản ghi migration trùng. LKG và rollback ứng dụng Pending. |
| Independent clean setup + rollback | Not Run (WP-051) | Ban thực hiện, đo T0 từ quyết định rollback đến T1 khi LKG phục hồi, dữ liệu đúng và smoke đạt |
| Release/demo/UAT | Pending | CWRM-64/65/66/61 theo gate riêng |

### Evidence WP-046

| Evidence | Trạng thái |
|---|---|
| Evidence v0.1, log seed 1/2 và snapshot SQL | PM chấp nhận SEED-01–05 cho PR #29 `03cc4a2cf79ccba5939b83f7b4208059ba982375` |
| [SQL chỉ đọc](verify-seed.sql) | Targeted demo ID, membership, milestone, Task và dependency. Dùng `psql -X -v ON_ERROR_STOP=1 -At` sau khi xác minh đúng DB và role. Script chấp nhận các tên DB WP-046 v0.2 được liệt kê trong assertion đầu tiên. Đối chiếu dòng dữ liệu riêng với thông báo stderr. |
| ZIP evidence Candidate v0.2 | Report, patch, manifest SHA-256, audit JSON, log backup/restore và API smoke theo thực tế |
| RC tích hợp, contract cuối, Gemini live và Frontend thật | Pending |
| Fixture Student/Risk/AI, LKG, rollback độc lập CWRM-67 | Pending |

Đồng bộ README Frontend với tài khoản demo và cấu hình API sau khi Hiệp xác nhận SHA/contract tích hợp.

## 9. Nguồn
- Jira CWRM-70 https://ddinhbao05.atlassian.net/browse/CWRM-70 ; CWRM-67 https://ddinhbao05.atlassian.net/browse/CWRM-67 ; H54 #10519 https://ddinhbao05.atlassian.net/browse/CWRM-54?focusedCommentId=10519
- Scope v0.2 Final https://docs.google.com/document/d/1jNRO13_ebPibO8oGjvkMnf_v_ZJhuKjt/edit ; Charter PB22/E2E https://docs.google.com/document/d/1cXUsW_7VobnV-kSnF_aDECa5QOETxeJW1PhAK0Xf9eM/edit ; WBS Final https://docs.google.com/spreadsheets/d/1d2PvgVH_36YPKOWeqCbr7tf7QwY4zokp/edit ; Recovery Plan https://docs.google.com/document/d/1AudN_pPcY3Jai3tJr2D_-tziHt07CrcvCWc8-kxO_ic/edit
- Repository https://github.com/n23dccn155-gif/CWRM-platform ; #29 backend/package.json, README, .env.example, docker-compose.yml, prisma/seed.ts, schema.prisma; #30 frontend/package.json, .env.example, src/lib/api/client.ts; #21 AI binding. Rubric Huong_Dan_Tieu_Luan_QLDAPM.pdf §4.3.
