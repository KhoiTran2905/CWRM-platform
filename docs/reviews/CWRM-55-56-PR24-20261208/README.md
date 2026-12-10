# CWRM-55/56 — Evidence cập nhật PR #26, 08/12/2026

## Bản bàn giao

Frontend tiếp nối `398941a0f6db5e5bb71a5f9185f83e65a7a52847` của PR #26.
Mã trong commit chứa tài liệu này là bản cập nhật cần review, gồm 55/56 và evidence;
không có component chuẩn bị 57/58/59, kịch bản demo 61 hoặc mã Milestone 45.

Backend đã dùng để kiểm thử là **PR #24 `276576a0db6dbc2a8ed86eea738f6223fe7224be`**,
có nền PR #22 `b7d36e9` và #23 `3ecbeec`. Đã kiểm tra lại head GitHub trước khi chuẩn bị push:
PR #24 vẫn ở SHA này. Không dùng kết quả này để chứng nhận một SHA backend mới chưa kiểm tra.

QA dùng PostgreSQL riêng `cwrm_qa_pr23` trong container `cwrm-qa-pr23-db`, cổng 5435,
backend 4101 và frontend production 3161. Đã áp dụng migration withdrawal trên DB QA;
không dùng DB chính và không sửa `.env.local`. Node thực thi v24.14.0.
Đây là kiểm thử bản ứng viên, **chưa phải smoke main hoặc nghiệm thu Final**.

## Phạm vi thay đổi

- CWRM-55: xin rút, hủy yêu cầu vừa gửi, Manager duyệt/từ chối, mời người thay thế;
  kế thừa Task Role khi bỏ trường, gửi null để bỏ hoặc chọn Role mới.
- Xin rút/replacement dùng Assignment.version; cancel/approve/reject dùng WithdrawalRequest.version.
  Không tự đoán version hoặc tự gửi lại mutation lỗi 409.
- Replacement Pending không giữ thêm slot; R cũ giữ trách nhiệm đến khi R mới Accept.
  Decline giữ R cũ; Accept thay thế nguyên tử và tự xử lý yêu cầu xin rút liên quan theo backend.
- 401/403 xóa dữ liệu đang giữ trong panel và làm mới quyền; lỗi danh sách không thành thành công rỗng.
- CWRM-56: lọc trạng thái bằng backend trước phân trang, giữ filter khi chuyển/redirect trang,
  đổi filter về trang 1. Đã kiểm giảm requiredPeople đóng FILLED/reject Pending và tăng lại không tự mở.

## Kết quả

| Kiểm tra | Kết quả | Bằng chứng |
| --- | --- | --- |
| Lint sau tách scope | PASS | `npm run lint`, exit 0 |
| Unit của PR #26 | **71/71 PASS** | [log](unit-test.txt) |
| Production build và TypeScript | PASS | [log](build.txt) |
| Xin rút/thay thế, ACL và backend mới | 22/22 PASS | [results](results.json), [harness](qa-pr24.cjs) |
| Conflict, lỗi tải, filter/redirect và DB | 7/7 PASS | [results](extra-results.json), [harness](qa-extra.cjs) |
| Hồi quy Direct/Open Work | 10/10 + 12/12 PASS | [Direct/Open Work](browser-followup-results.json), [ca bổ sung](more-browser-results.json) |
| Whitespace | PASS | `git diff --check` |

Tổng **51 kiểm tra UI/API/DB** đạt. Có cả health, bố cục, ACL và DB proof, không phải 51 AC độc lập.
Con số 74 unit ở lượt QA trước gồm 3 test chuẩn bị 57/58/59. Ba test đó đã chuyển sang worktree riêng;
PR này chạy 71 test, không mất test của 55/56. Build/lint/71 test đã chạy lại sau khi tách.

[Source hashes](source-hashes.json) đối chiếu 7 file mã/test mới với snapshot QA ban đầu;
chỉ package.json thay đổi danh sách test để bỏ phần chuẩn bị. Các JSON kết quả giữ đúng thời điểm chạy
trên nền `398941a` + working tree, không tự thay SHA trong log thành một commit chưa tồn tại lúc chạy.

[DB proof](db-proof.json) ghi nhận ended history WITHDRAWN/REPLACED và audit còn tồn tại.
Đã kiểm filter TEMPORARILY_FULL thật. Dữ liệu CLOSED ở lượt cuối chỉ có một trang;
phân trang nhiều trang được kiểm ở danh sách Open Work chung, helper giữ filter có unit test.

## Điểm còn chờ, không đề nghị nghiệm thu toàn bộ CWRM-55

- **C49-RV02:** sau F5, Member biết có yêu cầu xin rút chờ từ availableActions nhưng chưa có requestId/version
  để hủy. Hủy được bằng response vừa nhận trong cùng phiên trang. Không gọi GET Manager vượt quyền.
  Chờ Khôi bổ sung metadata tối thiểu có ACL vào response hiện có, hoặc cơ chế self được contract chấp thuận.
  Khi có SHA mới cần nối dữ liệu và retest reload/tab khác/version conflict.
- **C49-RV01:** backend còn phải bảo vệ R cuối khi gỡ Team/Workspace membership hoặc chuyển INACTIVE.
  Không dùng bộ QA hiện tại để khẳng định finding backend này đã đạt.
- PM đã duyệt 5 quy ước của PR #24 tại [CWRM-49 #10447](https://ddinhbao05.atlassian.net/browse/CWRM-49?focusedCommentId=10447).
  Còn bước đồng bộ/phát hành contract 0.3.7-draft; không ghi là đã phát hành khi chưa có bằng chứng.
- Giữ PR #26 **Draft** và CWRM-55/56 **In Progress**. Review phần đã có có thể tiến hành ngay.

## Ảnh giao diện

| Manager: yêu cầu xin rút | Manager: replacement đang chờ |
| --- | --- |
| ![Lịch sử xin rút](manager-withdrawal-history.png) | ![Thay thế đang chờ](replacement-pending.png) |

| Bộ lọc Open Work | Mobile |
| --- | --- |
| ![Open Work filter](open-work-filter.png) | ![Mobile filter](open-work-mobile-filter.png) |

[Ảnh chi tiết Task trên mobile](replacement-mobile.png).

## Cách kiểm lại

1. Checkout đúng frontend commit chứa evidence này; chạy `npm ci`, `npm run lint`, `npm run test`, `npm run build` trong frontend.
2. Dùng backend đúng SHA nêu trên, database QA riêng đã migrate và seed các tài khoản Manager/Member của bộ dữ liệu thử nghiệm.
3. Khởi động backend 4101, frontend production 3161 với `CWRM_API_BASE_URL=http://127.0.0.1:4101/api/v1`.
4. Harness dùng Playwright + Chrome và tạo dữ liệu thử nghiệm. Cài Playwright ngoài repo hoặc đặt `CWRM_PLAYWRIGHT_MODULE`
   trỏ tới module đã cài; đặt `CWRM_QA_PASSWORD` bằng mật khẩu seed của DB QA. Không có token/mật khẩu được lưu trong evidence.
5. Chạy tuần tự `node qa-pr24.cjs`, `node browser-followup.cjs`, `node more-browser.cjs`, `node qa-extra.cjs`.
   Các script ghi lại JSON/ảnh trong thư mục chạy; `qa-extra.cjs` cần container QA tên nêu trên để đọc DB proof.

Nhờ Khôi review API/version/ACL và bàn giao RV02; Ban review evidence, kiểm độc lập trên đúng SHA;
Bảo xác nhận phạm vi review hiện tại và các điều kiện còn lại trước Ready/merge/Final.
