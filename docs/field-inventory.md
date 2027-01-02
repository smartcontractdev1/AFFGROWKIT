# Bảng đối chiếu trường: AFFILIATE GLOBAL → AffGrowKit desktop (đã duyệt 02/01/2027)

Nguồn: `AFFILIATE GLOBAL/docs/DATABASE_SCHEMA.md` (mục 5.1–5.5), form sửa dự án
(`vps/templates/components/modal_edit_campaign.html`, 4 tab: Link, Tổng quan, Hoa hồng, Portal)
và các bảng ở trang Dự án / Campaigns.

Ký hiệu đề xuất: **GIỮ** = có trong desktop, cùng tên, cùng ý nghĩa · **BỎ** = không mang sang ·
**SAU** = giữ cột nhưng chưa có giao diện ở bản đầu.
Cột "Ai điền ở desktop": `tay` = người dùng nhập · `Ads` = cổng Google Ads trả về ·
`danh mục` = danh mục dự án dùng chung (giai đoạn B) · `app` = app tự tính.

## 1. Dự án (`programs`, ~80 cột)

| Nhóm | Trường | Đề xuất | Ai điền ở desktop | Ghi chú |
|---|---|---|---|---|
| Định danh | `project_name`, `website_url`, `domain`, `niche`, `platform` (network), `program_type`, `product_type` | GIỮ | tay / danh mục | `domain` app tự suy từ `website_url` như hệ thống |
| | `discovery_source` | BỎ | | nguồn bot Bot 1/Bot 2 nội bộ |
| | Ghi chú (`notes`), tuổi dự án | GIỮ | tay | |
| Traffic | `monthly_traffic`, `traffic_score`, `traffic_trend`, `traffic_data` (top nước) | GIỮ | danh mục / tay | hệ thống lấy từ crawl + TapAPI |
| Từ khoá | `keyword_exact` (hạng 1), `secondary_keywords`, `tier_cpc`/số `market` (lượt tìm, CPC low/high), `cpc_primary`, `traffic_primary`, `cpc_campaign_bid` | GIỮ | Ads (Keyword Planner) / danh mục | |
| | `brandkw` (jsonb đầy đủ: negatives, contested, brand_profile…) | SAU | danh mục | output thư viện brandkw, cần nguồn danh mục |
| Hoa hồng | `avg_commission_rate`, `commission_flat`, `avg_order_value`, `commission_type`, `cookie_days`, `min_payout`, `payout_schedule`, `payout_delay_days`, `commission_hold_days`, `payout_day_of_month`, `payout_weekday`, `payout_methods` | GIỮ | tay / danh mục | dùng đúng enum của hệ thống |
| | Hoa hồng 1 đơn (`hh_min`), CPC hoà vốn | GIỮ (tính) | app | cùng công thức `unit_economics/domain/estimated.py`, không lưu cột |
| Thị trường | `ship_to_countries`, `ship_to_worldwide`, `ship_excluded_countries`, `regional_stores` | GIỮ | tay / danh mục | thiếu → chưa lên camp được, như hệ thống |
| Net đăng ký | `signup_options` | GIỮ | danh mục | |
| URL | `landing_url`, `referral_url`, `ads_url`, `aff_signup_url`, `aff_dashboard_url`, `pricing_url`, `logo_url`, `image_url` | GIỮ | tay / danh mục | Final URL = landing → referral → ads, như hệ thống |
| | `affiliate_url` | BỎ | | cột legacy |
| Liên hệ | `affiliate_contact_email`, `support_email` | GIỮ | tay / danh mục | |
| Quảng cáo | `ad_headlines`, `ad_descriptions`, `coupon_code`, `coupon_discount`, `coupon_discount_mode`, `coupon_item` | GIỮ | tay | |
| | `callouts`, `snippet_header`, `snippet_values`, `sitelinks` | SAU | tay | cần thêm lệnh tạo asset ở cổng |
| | `mobile_redirect`, `ad_copy_review` | BỎ | | kết quả kiểm tra nội bộ của admockup |
| Vòng đời | `status` (9 giá trị + whitelist), `reject_code`, `reject_reason`, `retired_reason`, `affiliate_closed_at`, `ads_banned_at`, `ads_banned_topics` | GIỮ | tay / app | CAMPAIGNING/RETIRED suy từ camp như hệ thống |
| | `current_action` | BỎ | | trạng thái bot nội bộ |
| Báo cáo affiliate | `report_currency`, `orders_count`, `actual_earnings`, `total_sales`, `amount_paid`, `amount_pending`, `amount_approved`, `referrals_clicks` | GIỮ | plugin / tay | plugin cào hoa hồng điền; nhập tay / CSV là đường phụ |
| | `last_synced_at`, `sync_status`, `report_data_at`, `report_screenshot` | GIỮ | plugin hoa hồng | đổi từ BỎ (02/01): có plugin cào hoa hồng |
| Truy vết | `field_provenance` (bằng chứng từng trường) | SAU | danh mục | đi kèm dữ liệu danh mục |
| Đăng nhập portal | `affiliate_profile_id`, `aff_email`, `aff_password` | BỎ khỏi app | plugin | chỉ plugin trên máy người dùng giữ, trong kho khoá hệ điều hành |
| Cache | `campaign_id` | BỎ | | app suy từ bảng camp |

## 2. Camp (`campaigns`)

| Trường | Đề xuất | Ai điền | Ghi chú |
|---|---|---|---|
| `status` (TESTING / AWAITING_ORDERS / PENDING_PAYOUT / WINNER / TEST_FAILED / STOPPED + whitelist), `stop_reason`, `stop_note` | GIỮ | tay / app | 2 trục độc lập như hệ thống |
| `ads_state` (ENABLED/PAUSED/REMOVED), `serving_status`, `primary_status`, `primary_status_reasons`, `keyword_serving_status` | GIỮ | Ads | |
| `cpc_ceiling_vnd`, `ad_structure` | GIỮ | Ads | |
| `orders_at_launch`, `conversions`, `clicks`, `cost`, `expected_payout_date`, `ended_at`, `created_at` | GIỮ | app / tay | |
| `tracking_tag` (tier) | BỎ | | hệ thống đã chuyển sang thị trường M |
| `test_policy`, `stop_loss_streak`, `stop_loss_checked_on`, `threshold_reached_at`, `evaluated_at` | BỎ | | cột của bot lời/lỗ, không còn đọc hoặc chỉ bot dùng |

## 3. Số liệu camp theo ngày (`campaign_daily_stats`) và chất lượng quảng cáo

| Trường | Đề xuất | Ghi chú |
|---|---|---|
| `impressions`, `clicks`, `cost`, `avg_cpc`, `conversions` (Google) | GIỮ | desktop đã có |
| `abs_top_impr_pct`, `top_impr_pct`, `lost_is_rank_pct`, `lost_is_budget_pct`, `search_impr_share_pct` | GIỮ | cần thêm vào truy vấn báo cáo của cổng |
| `first_page_cpc`, `top_of_page_cpc`, `first_position_cpc`, `daily_budget`, `bidding_strategy`, `campaign_status`, `quality_score` | GIỮ | cần thêm vào truy vấn |
| `ad_strength`, `policy_approval_status`, `expected_ctr`, `ad_relevance`, `landing_page_exp` | GIỮ | bảng chất lượng quảng cáo |

## 4. Trang Campaigns hiển thị giống hệ thống
Cột: Dự án & camp · Sức khoẻ & trạng thái · Chi tiêu · Clicks & giá thầu (CPC TB, trần, top %) ·
Đơn & GMV · Hoa hồng (VNĐ / tiền portal) · Lãi/lỗ ròng · ROI & biên EPC/CPC · popup lịch sử theo ngày.

## 5. Không mang sang (không phải trường dự án/camp)
Bác sĩ camp, bot lời/lỗ, nhóm theo chủ đề (`demand_themes`, `theme_placements`), SPY đối thủ,
mail merchant, Facebook, hồ sơ affiliate. Mỗi mảng là một quyết định riêng sau này.

## Quyết định của chủ dự án (02/01/2027)
1. Trường hệ thống tự cào: app **tự cào luôn** (engine trên máy người dùng, qua CLI AI của họ) và cho sửa tay.
2. Hoa hồng: bản đầu **có plugin cào hoa hồng** (cài trên máy, hợp đồng giao tiếp riêng với app); nhập tay / CSV là đường phụ.
3. Danh sách BỎ / SAU: đồng ý như bảng trên (đã chỉnh các trường đồng bộ portal sang GIỮ).
