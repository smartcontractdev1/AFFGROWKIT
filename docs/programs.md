# Dự án (programs)

Bảng SQLite `programs` thay `projects` từ bước nâng cấp `004_programs.sql`. Camp vẫn trỏ bằng `campaigns.project_id`. Dữ liệu cũ được giữ: tên, URL, network, ghi chú. `domain` suy từ URL (chữ thường, bỏ `www.`, cổng và đường dẫn). Dự án đã có camp được đặt `CAMPAIGNING` lúc nâng cấp vì bảng cũ không có trạng thái.

## Chín trạng thái

Thứ tự: DRAFT, PASSED, FAILED, READY, APPLIED, APPROVED, CAMPAIGNING, RETIRED, REJECTED.

Người dùng chỉ bấm các bước trong whitelist, trừ CAMPAIGNING và RETIRED. Hai trạng thái đó do camp suy ra.

| Từ | Được chuyển tới (tay) |
|---|---|
| DRAFT | PASSED, FAILED |
| PASSED | READY, REJECTED |
| FAILED | DRAFT |
| READY | APPLIED, PASSED, REJECTED |
| APPLIED | APPROVED, READY, REJECTED |
| APPROVED | APPLIED, REJECTED |
| CAMPAIGNING | không chọn tay |
| RETIRED | APPROVED |
| REJECTED | DRAFT, PASSED, READY, APPLIED, APPROVED |

Whitelist đầy đủ còn có APPROVED → CAMPAIGNING, CAMPAIGNING → RETIRED, RETIRED → CAMPAIGNING. App tự ghi các cạnh đó.

Suy trạng thái theo `project_policy.py` (luật đầu khớp thì thắng):

0. RETIRED + hoàn tác + còn camp mở + không bị chặn → CAMPAIGNING. Bản này chưa có nút hoàn tác, nên lượt đồng bộ không mở lại.
1. Chưa ở CAMPAIGNING, hoặc không có camp (trừ luật 2b) → hàm gốc không đổi.
2. Còn camp mở → giữ CAMPAIGNING.
2b. Có dấu chặn (`affiliate_closed_at` hoặc `ads_banned_at`) và không còn camp mở → RETIRED.
3. Mọi camp đã kết thúc và có camp lỗ → RETIRED.
4. Mọi camp đã kết thúc, không camp nào lỗ → không đổi, cần người xem.

Camp mở của hệ thống cá nhân: TESTING, AWAITING_ORDERS, PENDING_PAYOUT, WINNER. Lỗ: TEST_FAILED, hoặc STOPPED với UNPROFITABLE / NO_ORDERS / MERCHANT_NOT_PAID. Desktop hiện chỉ có trạng thái Google Ads, nên ENABLED được xem là TESTING (camp mở), trạng thái Ads khác là STOPPED không lỗ.

Thêm một bước chạy camp mà hàm gốc không làm (hàm gốc chỉ xử lý dự án đã ở CAMPAIGNING/RETIRED): còn camp mở và chưa bị chặn thì dự án ở chặng trước lên CAMPAIGNING. Hết camp mở mà có camp lỗ hoặc bị chặn thì về RETIRED.

REJECTED bắt buộc có `reject_code` (mã người dùng chọn được) và `reject_reason`. Mã `NETWORK_REJECTED` chỉ hệ thống dùng, không hiện để chọn.

## Khoá sửa

Khoá khi trạng thái là CAMPAIGNING hoặc RETIRED, hoặc đã có ít nhất một camp. Mọi lệnh ghi gọi cùng một hàm. Khi khoá chỉ sửa được: email liên hệ, email hỗ trợ, kỳ trả, min rút, cách nhận tiền, số ngày giữ, số ngày trễ, ngày trả, thứ trả, nước giao, giao toàn cầu, nước loại trừ, cửa hàng khu vực, net đăng ký. `domain` không sửa tay. Không có cột mật khẩu portal.

## Ai điền trường nào

- Tay / danh mục: tên, URL, niche, network, loại dự án, loại sản phẩm, ghi chú, tuổi, traffic, từ khoá, hoa hồng, thị trường, link, nội dung quảng cáo, mã giảm giá, trạng thái pipeline, lý do loại.
- App: `domain`; CAMPAIGNING/RETIRED từ camp.
- Plugin hoa hồng (chưa nối ở bản này): `report_currency`, số đơn, tiền, `last_synced_at`, `sync_status`, `report_data_at`, `report_screenshot`. Cột có, ô nhập có, thiếu thì để trống chứ không ghi 0.
- Có cột, chưa có màn riêng ngoài ô JSON/text của trường SAU: `brandkw`, `callouts`, `snippet_header`, `snippet_values`, `sitelinks`, `field_provenance`.
- Không tạo: nguồn bot, URL affiliate cũ, mobile redirect, duyệt nội dung, hành động bot, hồ sơ portal, email/mật khẩu portal, `campaign_id` trên dự án.
- Hoa hồng một đơn và CPC hoà vốn chưa tính (S6). Cột lời/lỗ trên bảng để chỗ, hiện `-`.

`platform` là chữ network người dùng gõ, không khoá vào danh sách mạng của hệ thống cá nhân. `secondary_keywords` lưu mảng JSON. `project_name` giữ giới hạn 150 ký tự của app hiện tại (cột hệ thống cá nhân là 100).
