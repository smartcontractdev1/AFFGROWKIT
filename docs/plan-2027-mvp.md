# AffGrowKit: kế hoạch MVP (bản 1, 02/01/2027)

Chủ dự án: anh Ngọc. Phụ trách kỹ thuật và nghiên cứu: Claude (tech lead), code giao cho worker qua Orca.
Nguồn gốc: hệ thống AFFILIATE GLOBAL (cá nhân). Google đã duyệt scope `adwords` cho project `affgrowkit` ngày 31/12/2026.

---

## 1. Mục tiêu

**Một câu:** AffGrowKit thay file Excel cho người làm affiliate bằng Google Ads đang chạy hàng chục đến hàng trăm camp.
App tự kéo chi phí Google Ads và hoa hồng từ network về, rồi cho biết **camp nào lời, camp nào lỗ, thật**.

**Ưu tiên đã chốt:** số người dùng trước, doanh thu sau.

| Chỉ số | Mốc |
|---|---|
| Beta kín | 10 người (danh sách của anh, mời qua Zalo/mail) dùng được bản đầu |
| Sau ra mắt công khai 8 tuần | 30 người dùng hoạt động mỗi tuần (mở app và đồng bộ ít nhất 1 lần/tuần) |
| Giữ chân | ≥ 50% người dùng beta còn dùng sau 4 tuần |
| "Khoảnh khắc giá trị" | người dùng mới thấy bảng lời/lỗ thật của camp mình trong ≤ 30 phút sau khi cài |

## 2. Người dùng

**Chân dung chính (giai đoạn 1, Việt Nam):**
- Người Việt làm affiliate cho merchant nước ngoài qua network tự đăng ký (GoAffPro, UpPromote, Refersion, Rewardful, FirstPromoter…), chạy Google Ads Search, chủ yếu từ khoá thương hiệu.
- Đã chạy từ vài chục đến vài trăm camp, quản lý bằng Excel / Google Sheets. Nỗi đau: cập nhật số tay, đối soát hoa hồng từng network, không biết chắc camp nào lỗ, phát hiện lỗ chậm.
- Có dùng AI (ChatGPT / Claude / Gemini), một phần đã cài CLI của AI agent.

**Giai đoạn 2:** người mới vào nghề (kênh YouTube + quảng cáo Facebook của anh), rồi người nước ngoài (app đa ngôn ngữ từ đầu).

**Kiểm chứng:** bộ 14 câu hỏi khảo sát đã gửi anh (02/01). Kết quả khảo sát sẽ chốt: network nào làm trước, cột nào bắt buộc ở trang Campaigns, giá Pro.

## 3. Thị trường và đối thủ (tra web 02/01/2027)

| Nhóm | Ví dụ, giá | Làm tốt | Thiếu so với nhu cầu của ta |
|---|---|---|---|
| Tracker click / chuyển đổi | ClickMagick từ ~79 USD/th, RedTrack từ ~149 USD/th, Voluum từ ~119 USD/th | theo dõi click, đồng bộ chi phí quảng cáo | đắt với người Việt; cần gắn link tracking; không tự đăng nhập portal network tự đăng ký để lấy hoa hồng; không quản lý vòng đời dự án |
| Gom báo cáo network | Strackr ~10–50 EUR/th (200+ network), Affluent, wecantrack | gom hoa hồng nhiều network | không có chi phí Google Ads theo camp; ít hỗ trợ GoAffPro/UpPromote kiểu Shopify |
| Công cụ Google Ads | Optmyzr, Google Ads Editor | sửa hàng loạt, luật tối ưu | không biết hoa hồng nên không biết lời/lỗ thật |
| Excel / Sheets | miễn phí | linh hoạt | nhập tay, sai, chậm, vỡ khi lên hàng trăm camp |

**Khoảng trống:** chưa có công cụ nào ghép **chi phí Google Ads theo từng camp + hoa hồng tự cào từ network tự đăng ký + vòng đời dự án**, chạy trên máy người dùng (mật khẩu network không rời máy), giá hợp túi người Việt, giao diện tiếng Việt.

**Định vị:** "Sổ lời/lỗ tự động cho dân affiliate Google Ads". Không cạnh tranh với tracker; người đã có tracker vẫn cần AffGrowKit cho phần quản lý dự án và hoa hồng.

## 4. MVP là gì

**Nguyên tắc:** MVP làm trọn vòng khép kín số 1 và đủ tự động để người có 100+ camp bỏ được Excel. Mọi thứ khác để sau.

### Có trong MVP
1. **Dự án**: đủ trường theo `docs/field-inventory.md` (đã duyệt 02/01), 9 trạng thái vòng đời và bảng chuyển trạng thái như hệ thống. Trang Dự án có lọc, tìm, popup sửa 4 tab.
2. **Nhập từ Excel / CSV** dự án và camp đang có, để người dùng cũ không phải gõ lại. Đây là cửa vào quan trọng nhất cho người đang có hàng trăm camp.
3. **Tự cào thông tin dự án** (schemacrawl) chạy trên máy người dùng, qua CLI AI của họ. Người dùng sửa tay được, app ghi trường nào máy điền, trường nào người sửa.
4. **Camp**: đồng bộ Google Ads đầy đủ hơn (số theo ngày, tỷ lệ hiển thị, mất hạng / mất ngân sách, trạng thái phân phối, điểm chất lượng), tự ghép camp ↔ dự án, trạng thái camp (TESTING … WINNER / STOPPED). Trang Campaigns có các cột như hệ thống.
5. **Plugin cào hoa hồng** cài trên máy người dùng, giữ mật khẩu network ngay trên máy, nói chuyện với app qua một hợp đồng giao tiếp có phiên bản. Bản đầu có các network phổ biến nhất (chốt theo khảo sát, dự kiến GoAffPro, UpPromote, Refersion, Rewardful, FirstPromoter). Nhập tay / CSV là đường phụ.
6. **Lời / lỗ thật từng camp**: hoa hồng 1 đơn, CPC hoà vốn, hoa hồng thật pha ước tính, ROI, lãi ròng, cùng công thức `unit_economics` của hệ thống.
7. **Việc cần làm** bản nhẹ: camp đang lỗ, camp tiêu tiền chưa ra đơn, camp bị Google từ chối, hoa hồng sắp đến hạn trả, network đồng bộ lỗi.
8. **Đa ngôn ngữ**: tiếng Việt + tiếng Anh ngay từ bản đầu (kiến trúc sẵn cho thêm ngôn ngữ).
9. **Tự cập nhật app**, báo lỗi (người dùng đồng ý), số liệu sử dụng tối thiểu để đo người dùng hoạt động.
10. **Gói Free dùng được Ads** (theo ý anh). Chưa thu tiền trong MVP.

### Không có trong MVP (làm ngay sau, theo thứ tự anh đã xếp)
| Thứ tự | Tính năng | Ghi chú |
|---|---|---|
| v1.1 | Nghiên cứu từ khoá thương hiệu (brandkw) + tạo camp đúng chuẩn (nhóm theo chủ đề, viết quảng cáo admockup, callout / snippet / sitelink) | ưu tiên số 2 của anh |
| v1.2 | MCP: cho Claude / Antigravity / Cursor điều khiển app, lệnh ghi luôn cần người duyệt | anh đã chốt làm |
| v1.3 | Thu tiền gói Pro qua payOS (VietQR, tài khoản cá nhân, gần 0 phí) | khi đủ người dùng |
| v1.4 | Bản Mac | kiến trúc MVP đã chuẩn bị |
| sau | Soi quảng cáo đối thủ (SPY), bác sĩ camp, danh mục dự án dùng chung, nhóm / team, ra nước ngoài (Paddle hoặc bên Merchant of Record khác) | mỗi mục một quyết định riêng |

## 5. Kiến trúc

```
┌──────────────── Máy người dùng ────────────────┐        ┌──────── Cloud của ta ────────┐
│ AffGrowKit Desktop (Tauri: Rust + React)        │ HTTPS  │ Gateway api.affgrowkit.com   │
│  · SQLite cục bộ (sổ nâng cấp DB có phiên bản)  │◄──────►│  · tài khoản, gói, phiên     │
│  · giao diện đa ngôn ngữ (vi, en)               │        │  · chuyển lệnh Google Ads    │
│  · hàng đợi việc, lịch đồng bộ                  │        │  · hạn mức theo người dùng   │
│        │ hợp đồng JSON có phiên bản (stdio)     │        └──────────────────────────────┘
│        ▼                                        │
│ AffGrowKit Engine (Python, đóng gói sẵn)        │        Web app app.affgrowkit.com
│  · module cào dự án (schemacrawl)               │        (đăng nhập, tài khoản, tải app)
│  · module hoa hồng (affiliate-apply-report)  ◄──┼── mật khẩu network chỉ nằm ở đây,
│  · module AI: gọi CLI của người dùng            │   trong kho khoá của hệ điều hành
│    (Claude Code / Codex / Gemini-Antigravity)   │
└─────────────────────────────────────────────────┘
```

Quyết định chính:
- **Engine Python riêng, chạy cạnh app (sidecar).** Các thư viện lõi (schemacrawl, affiliate-apply-report, sau này brandkw, admockup) đều là Python; viết lại sang Rust là lãng phí. Desktop gọi engine qua **hợp đồng JSON có phiên bản** (`contracts/engine-v1`); app và engine cập nhật độc lập.
- **Plugin hoa hồng** là một module của engine, cài / bật riêng, có hợp đồng riêng (`contracts/commission-v1`: danh sách network, thêm tài khoản, đồng bộ, trả về đơn + tổng). Mật khẩu network lưu trong kho khoá của hệ điều hành (Windows Credential Manager, macOS Keychain), không vào SQLite, không lên cloud.
- **AI qua CLI của người dùng**: bê nguyên mô hình `worker/ai_engines` của hệ thống (hợp đồng Engine + registry, mỗi việc AI một công tắc). App tự dò CLI nào đã cài. Người dùng không có CLI thì tính năng AI tắt, phần còn lại vẫn chạy.
- **Đa ngôn ngữ**: mọi chữ trên giao diện qua khoá dịch; gateway trả mã lỗi, giao diện tự dịch. Tiền tệ, ngày giờ theo vùng.
- **Sẵn cho Mac**: không gọi thẳng API chỉ có trên Windows (DPAPI → lớp kho khoá chung), engine đóng gói được cho cả hai hệ điều hành.
- **Dữ liệu**: SQLite cục bộ, mỗi thay đổi cấu trúc là một bước trong sổ nâng cấp (như `schema_ledger` của hệ thống).
- **Google Ads**: mọi lệnh vẫn qua gateway của ta (client secret không bao giờ nằm trong app). Gateway thêm truy vấn các số ở mục 3 của `field-inventory.md`.

## 6. Kế hoạch sprint (mỗi sprint 1 tuần)

Cuối mỗi sprint: một bản cài cho anh thử (anh dành khoảng 20 giờ/tuần), kèm danh sách cần thử.
Hệ thống AFFILIATE GLOBAL được ưu tiên khi tranh quota Codex, nên kế hoạch có sẵn 2 tuần dự phòng.

| Sprint | Tuần bắt đầu | Nội dung | Xong khi |
|---|---|---|---|
| **S0 Nền móng** | 05/01 | Khung đa ngôn ngữ vi/en; sổ nâng cấp SQLite; tự cập nhật app; báo lỗi + số liệu sử dụng (có hỏi đồng ý); mở Ads cho gói Free; xoá tài khoản reviewer; anh gửi khảo sát | app hiện được 2 ngôn ngữ, tự nâng cấp từ 0.1.x lên bản mới mà không mất dữ liệu |
| **S1 Dự án** | 12/01 | Mô hình dự án đủ trường, 9 trạng thái + bảng chuyển; trang Dự án (lọc, tìm, popup 4 tab) | nhập và sửa được mọi trường GIỮ; chuyển trạng thái sai luật bị chặn |
| **S2 Nhập Excel / CSV + Camp sâu** | 19/01 | Nhập dự án + camp từ Excel/CSV (ghép cột có hướng dẫn); gateway trả thêm số theo ngày và chỉ số hiển thị / chất lượng; bảng số theo ngày; tự ghép camp ↔ dự án | một file Excel thật của người dùng beta nhập vào được; 300 camp đồng bộ trong < 2 phút |
| **S3 Engine** | 26/01 | Engine Python đóng gói, hợp đồng `engine-v1`, hàng đợi việc, nhật ký; dò CLI AI đã cài | app bật / tắt / cập nhật được engine; gọi thử một việc AI qua CLI của người dùng |
| *Tết (dự phòng)* | 02/02 – 15/02 | nghỉ hoặc bù trễ | |
| **S4 Hoa hồng 1** | 16/02 | Plugin hoa hồng, hợp đồng `commission-v1`, kho khoá hệ điều hành, 2 network đầu (theo khảo sát) | thêm tài khoản network, đồng bộ đơn + tổng về app, mật khẩu không nằm trong file nào của app |
| **S5 Hoa hồng 2** | 23/02 | Thêm 3 network; đơn gắn về dự án / camp; lịch đồng bộ tự động; nhập tay + CSV làm đường phụ | 5 network chạy; đồng bộ lỗi hiện rõ lý do, không ghi nhầm thành 0 đơn |
| **S6 Lời / lỗ** | 02/03 | Bê `unit_economics` (hoa hồng 1 đơn, hoà vốn, pha số thật); trang Campaigns đủ cột lời/lỗ, ROI; lịch sử theo ngày | số lời/lỗ của 10 camp mẫu khớp hệ thống cá nhân |
| **S7 Tự cào dự án** | 09/03 | Module schemacrawl trong engine, chạy bằng CLI AI người dùng; ghi trường máy điền vs người sửa | dán domain → sau vài phút có đủ thông tin dự án, sửa tay được |
| **S8 Việc cần làm + làm quen** | 16/03 | Trang "Việc cần làm" bản nhẹ; hướng dẫn lần đầu (kết nối Ads → nhập Excel → thêm network → xem lời/lỗ) | người mới đi hết luồng trong ≤ 30 phút không cần hỏi |
| **S9 Beta kín** | 23/03 | Sửa lỗi, tốc độ với 500 camp; cập nhật trang privacy (engine, plugin, AI qua CLI người dùng); trợ giúp tiếng Việt; phát cho 10 người | 10 người cài được, ≥ 7 người thấy bảng lời/lỗ của mình |
| **S10 Sửa theo góp ý** | 30/03 | Sửa theo phản hồi beta; chuẩn bị video YouTube ra mắt | không còn lỗi chặn; anh duyệt ra mắt |
| **Ra mắt công khai** | ~06/04/2027 | YouTube + quảng cáo Facebook | |

**Tổng: 11 sprint (S0–S10) + 2 tuần Tết ≈ 13 tuần.** Beta kín khoảng cuối tháng 3, ra mắt công khai khoảng đầu tháng 4/2027.
Sau đó: v1.1 brandkw + tạo camp chuẩn (2–3 sprint), v1.2 MCP (1–2 sprint), v1.3 thu tiền payOS (1 sprint).

## 7. Rủi ro

| Rủi ro | Mức | Cách xử lý |
|---|---|---|
| **Hạn mức Google Ads của cả project**: mức Basic khoảng 15.000 thao tác/ngày **dùng chung cho mọi người dùng**. Với 30–50 người dùng có hàng trăm camp là chạm trần | Cao | gom truy vấn (1 báo cáo cho nhiều camp), đệm kết quả, đồng bộ lệch giờ giữa người dùng; **nộp xin mức Standard** ngay khi có người dùng thật (S2–S4) |
| **Lộ bí quyết**: engine Python đóng gói vẫn có thể bị dịch ngược, lộ logic schemacrawl / affiliate-apply-report | Trung bình | giữ prompt và luật quan trọng trên gateway, engine tải về khi chạy; hoặc chấp nhận vì phần cào không phải lợi thế chính. **Cần anh quyết (câu hỏi 1 bên dưới)** |
| Network đổi giao diện portal làm plugin hỏng | Trung bình | mỗi network một file luật riêng, báo lỗi rõ, cập nhật engine độc lập với app |
| Điều khoản network không thích bot đăng nhập | Thấp–TB | bot chạy trên máy và bằng tài khoản của chính người dùng, tốc độ như người thật |
| Người dùng không có CLI AI | Trung bình | mọi tính năng chính chạy không cần AI; AI chỉ dùng cho tự cào dự án |
| Đổi màn hình xin quyền Google (tên, logo, domain, scope) phải xin duyệt lại | Thấp | không đụng cấu hình OAuth trong MVP |
| Windows SmartScreen cảnh báo vì chưa ký code | Trung bình | hướng dẫn trong video; mua chứng chỉ trước ra mắt công khai |
| Tranh quota Codex với hệ thống cá nhân | Trung bình | AFFILIATE GLOBAL ưu tiên; dùng Grok mặc định; 2 tuần dự phòng |

## 8. Cách làm hằng tuần
- Thứ 2: tôi chốt việc của sprint, giao worker. Thứ 6: bản cài + danh sách thử gửi anh.
- Mỗi tính năng: test tự động, review trước khi gộp; cập nhật tài liệu cùng commit.
- Quyết định sản phẩm luôn hỏi anh; quyết định kỹ thuật tôi tự chốt và ghi lại.

## 9. Quyết định của chủ dự án (02/01/2027)
1. **Bí quyết trong engine:** chấp nhận đóng gói thư viện Python vào app để làm đơn giản (chấp nhận rủi ro dịch ngược).
2. **5 network đầu, theo số liệu thật của hệ thống cá nhân** (camp / dự án đã chạy): GoAffPro 192 / 159, UpPromote 55 / 47 (nhiều hoa hồng nhất), FirstPromoter 14 / 10, Rewardful 14 / 10, Refersion 13 / 9. `affiliate-apply-report` đã có adapter cho cả 5. S4 làm GoAffPro + UpPromote, S5 làm 3 network còn lại.
   Lưu ý S4: một số portal đăng nhập bằng link gửi qua mail (hệ thống cá nhân đọc hộp mail trên VPS); trên máy người dùng cần cách khác (người dùng dán link, hoặc plugin đọc hộp mail của họ). Thư viện cũng có phần giải captcha dùng dịch vụ trả phí; cần chốt khi làm S4.
3. **Tên gọi theo chuẩn quốc tế:** Program, Campaign, Commission, Network… trong code, cơ sở dữ liệu và bản tiếng Anh; bản tiếng Việt dịch qua khoá dịch.

Nguồn tra cứu thị trường: so sánh giá ClickMagick / RedTrack / Voluum (upstackdata.com, thefunnelroad.com, voluum.com/blog), Strackr (ventureharbour.com, feedico.io), payOS / SePay (payos.vn, sepay.vn).
