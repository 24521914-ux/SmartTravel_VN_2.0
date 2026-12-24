# Kế hoạch tái cấu trúc giao diện SmartTravel VN

Ngày lập: 24/12/2026 (GMT+7) · Phạm vi: frontend web, ba vai trò Người dùng, Doanh nghiệp, Quản trị.

File này chỉ chứa yêu cầu và thiết kế. Trạng thái thực hiện ghi tại [progress_fe.md](../../progress_fe.md).

## 1. Quyết định đã chốt (người dùng, 24/12/2026)

| Mã | Quyết định |
|---|---|
| D1 | Nền tảng UI: **Tailwind CSS v4 + shadcn/ui** (Radix), component nằm trong repo |
| D2 | Trang Chuyến đi **tách hai tầng**: danh sách chuyến và không gian lập lịch của từng chuyến |
| D3 | Màu theo **Design System v1.0**: navy là thương hiệu, cam chỉ cho hành động chính, chữ navy trên nền cam |
| D4 | Sửa hiển thị ảnh ở UI, **và** dọn dữ liệu theo danh sách được duyệt trước. Không tự sửa database |

## 2. Hiện trạng đo được

Đo trên `main` `6def89a`, ở 1440 px và 390 px, sáng và tối. Màn cần đăng nhập dùng API giả lập, màn khách dùng dữ liệu production chỉ đọc. Số liệu CSS/TSX không tính code cũ không còn dùng.

### 2.1. Màu sắc, sáng/tối, ảnh

| Vấn đề | Bằng chứng |
|---|---|
| Nút chính đổi màu theo trang | Khám phá, Gợi ý, Bản đồ: cam. Chuyến đi: navy (sáng), xanh cyan (tối). Mục đang chọn ở Quản trị: xanh cyan |
| Chữ trắng trên nền cam | Tương phản 2,6:1, chuẩn cần 4,5:1. Có ở Tìm điểm đến, Tìm kiếm, Tạo bộ sưu tập, Lưu hồ sơ |
| Không có một nguồn token | 303 mã HEX khác nhau. Token Dark khai báo ở cả `tokens.css` và `preferences.css` với giá trị khác nhau; nhiều màn tự khai báo thêm |
| Menu | Ba khối kính nổi rời nhau, đổ bóng dày. "Đăng xuất" màu đỏ luôn hiện, nổi hơn mục đang mở |
| Card địa điểm ba kiểu | Khám phá phủ tối lên ảnh, ở chế độ sáng vẫn là khối tối. Bản đồ dùng ảnh vuông, Gợi ý dùng kiểu khác |
| Ảnh không đồng bộ | 203/205 địa điểm không có `media_keys`. Ảnh đang thấy được ghép theo tên từ `osm-places.json`, nên khác nhau về sáng tối và bố cục, nơi không khớp thì trống |
| Dữ liệu sai phạm vi | 50/205 địa điểm nằm ở vùng Paris, 2 bản ghi test, 130 thiếu mô tả, 172 thiếu giá |

### 2.2. Bố cục và luồng thao tác

| Màn | Vấn đề | Mức |
|---|---|---|
| Chuyến đi | Hai hàng công cụ trộn thao tác cấp app, cấp chuyến và cấp ngày. "Chuyến đi mới" nổi nhất dù người dùng đang sửa chuyến hiện tại | Cao |
| Chuyến đi | Tên chuyến hiện hai lần. Ngân sách cả chuyến nằm trong chip của từng ngày, dễ hiểu nhầm là chi phí ngày | Cao |
| Chuyến đi | Bấm một điểm: form mở ở cột trái và thẻ trùng nội dung mở trên bản đồ, che bản đồ | Cao |
| Chuyến đi | "Cài đặt" đẩy cả vùng làm việc xuống khoảng 375 px. Nút lưu lệch hàng, nút xóa nằm cùng khối | Cao |
| Chuyến đi | Giờ đến tính cứng từ 08:00, trông như dữ liệu thật | Cao |
| Chuyến đi | Ở 390 px, nội dung ngày bắt đầu sau khoảng 410 px công cụ. "Thêm địa điểm" xuất hiện ba lần | Cao |
| Chuyến đi, Bộ sưu tập | Không dịch khi chọn English, vì component không dùng `useAppPreferences` | Trung bình |
| Khám phá | Trang dài 4.862 px (mobile 8.763 px). Bộ lọc nằm dưới Hero, ba khối giới thiệu lặp lại chức năng menu | Trung bình |
| Bộ sưu tập | Hero, form tạo và ô nhập mã đứng trước danh sách của người dùng. Hai nút cam cạnh nhau. Playfair Display dùng sai chỗ | Trung bình |
| Gợi ý | Khoảng 20 checkbox hiện cùng lúc, "Ẩm thực" gần trùng "Ẩm thực địa phương", "Cà phê" gần trùng "Cà phê và thư giãn" | Trung bình |
| Quản trị | Tên phân hệ dài, hai lớp duyệt doanh nghiệp tách ở accordion phía dưới, footer marketing vẫn hiện | Trung bình |

### 2.3. Nền tảng code

- 288 thẻ `<button>` tự viết, 73 chỗ dùng `Button`. Component `Input` có sẵn nhưng không màn nào dùng.
- 22 file CSS, khoảng 15.000 dòng, 297 `!important`, 107 cỡ chữ khác nhau, 336 `style={{}}`.
- Khoảng 2.460 dòng code cũ không còn dùng (F-24). `p03-browser.mjs` còn liệt kê ba file trong số này.
- Các tài liệu cũ trong `design-system/smarttravel-vn/` mâu thuẫn với v1.0. Ví dụ `pages/trip-planner.md` yêu cầu chip cam chữ trắng.

### 2.4. Figma

- Có 19 màn U, 6 màn B, 11 màn A và ba sơ đồ luồng. Ở mức tổng quan, không thấy frame Dark hoặc mobile.
- U07/U17 tốt hơn bản hiện tại: tiêu đề nằm trong vùng làm việc, có khối tổng quan. Vẫn còn hai hàng điều hướng, form và thẻ bản đồ trùng nhau, chữ "Gợi ý lịch trình" tràn khung, hai ngày đều có kiểu đang chọn.
- Vì chọn D2, cần cập nhật U06, U07, U17, U18.

## 3. Thiết kế đích

### 3.1. Điều hướng

- Header một thanh liền, nền `surface` đặc, viền dưới, cao 80 px (mobile 64 px). Bỏ kính mờ.
- Menu: **Khám phá · Gợi ý · Chuyến đi · Bộ sưu tập**. Bản đồ là chế độ xem của Khám phá, vẫn giữ `/ban-do`.
- Mục đang mở: chữ `link` và gạch chân 2 px. Không dùng cam cho điều hướng.
- Thông báo thành biểu tượng chuông. Ngôn ngữ, giao diện, Tài khoản, Đóng góp, Doanh nghiệp, Quản trị, Đăng xuất gom vào menu ảnh đại diện. Khách vẫn đổi được ngôn ngữ và giao diện ở header.
- Quản trị và Doanh nghiệp dùng khung riêng có sidebar, không có footer marketing.

### 3.2. Chuyến đi

**`/chuyen-di`** trả lời câu hỏi "Tôi có những chuyến nào?"

- Tab Sắp tới, Nháp, Đã qua. Mỗi thẻ có tên, ngày, điểm đến, trạng thái.
- Một nút cam "Tạo chuyến đi". Mẫu gợi ý nằm bên dưới, hoặc đưa lên đầu khi chưa có chuyến.
- Khách xem được mẫu trước lời mời đăng nhập.

**`/chuyen-di/:tripId?ngay=:dayId`** trả lời câu hỏi "Hôm đó tôi đi đâu, theo thứ tự nào?"

```text
< Chuyến đi   Hà Nội cuối tuần   08–10/01 · Nháp    Đã lưu   [...]
Lịch trình | Tổng quan
+-----------+---------------------------+------------------+
| Ngày 1    | Thứ Sáu, 08/01 · 3 điểm   |                  |
| Ngày 2    | 1  Hồ Gươm         1g30   |                  |
| Ngày 3    |    1,2 km · Ô tô          |     Bản đồ       |
| + Ngày    | 2  Văn Miếu        2g     |                  |
|           | [+ Thêm địa điểm]         |                  |
+-----------+---------------------------+------------------+
```

- **Cấp chuyến** ở header, **cấp ngày** ở đầu cột giữa, **cấp điểm dừng** trên từng dòng. Không trộn cấp.
- Sửa điểm dừng, thêm địa điểm và cài đặt đều mở trong ngăn trượt phải. Mỗi lúc chỉ mở một ngăn.
- Bấm một điểm chỉ chọn dòng và ghim tương ứng. Bỏ thẻ lớn trên bản đồ.
- Tổng quan chứa ngân sách cả chuyến, điểm đến, chặng liên tỉnh. Chưa làm tab Ngân sách theo khoản chi cho tới khi API có dữ liệu chi phí.
- Không hiện giờ đến cho tới khi có API `/schedule` (UC11-2). Trước đó chỉ hiện thứ tự và thời lượng.
- Sắp xếp bằng kéo thả, kèm nút Lên/Xuống cho bàn phím.
- Mobile: header một dòng, dải ngày cuộn ngang, chuyển Lịch trình/Bản đồ, nút thêm cố định ở đáy.

### 3.3. Các màn khác

| Màn | Thay đổi chính |
|---|---|
| Khám phá | Hero gọn có tìm kiếm ngay bên trong, danh mục, lưới địa điểm. Gộp ba khối giới thiệu thành một |
| Bản đồ | Danh sách một cột và bản đồ dính. Ghim gom nhóm |
| Gợi ý | Ba câu hỏi chính (đi đâu, khi nào, ngân sách) ở trên, phần còn lại trong ngăn lọc. Mỗi thẻ nêu lý do gợi ý |
| Chi tiết | Ảnh, thông tin thực tế, thanh hành động dính (Thêm vào chuyến, Lưu), rồi đánh giá |
| Bộ sưu tập | Danh sách lên đầu, tạo mới trong hộp thoại, mã chia sẻ thành mục phụ |
| Tài khoản, Đăng nhập | Một cột form theo component chung |
| Doanh nghiệp | Các bước hồ sơ có trạng thái: tạo, xác minh, yêu cầu quản lý, đề nghị thay đổi |
| Quản trị | Một hàng đợi duyệt theo loại, bảng dữ liệu chung, chi tiết trong ngăn trượt, từ chối bắt buộc có lý do |

### 3.4. Màu và ảnh

- Token ngữ nghĩa lấy đúng mục 1 Design System v1.0. Token shadcn trỏ về token đó: `primary` → `action-primary`, `secondary` → `selection`, `destructive` → `action-danger`, `ring` → `focus`.
- Một `PlaceCard`: ảnh 4:3, chữ nằm dưới ảnh trên nền `surface`. Không phủ tối ảnh. Bản đồ dùng biến thể 1:1.
- Không lọc màu ảnh địa điểm vì sẽ làm sai hình ảnh thật. Đồng bộ bằng tỷ lệ, bo góc, viền và khoảng cách.
- Thiếu ảnh: nền `surface-subtle` và biểu tượng theo danh mục, không hiện chữ "đang cập nhật".
- Dark: không dùng khối cam lớn. Bề mặt nổi phân cấp bằng nền và viền.

## 4. Kiến trúc frontend

```text
src/shared/styles/theme.css     token v1.0 và @theme của Tailwind, một nguồn duy nhất
src/shared/ui/                  Button, Input, Select, Sheet, Dialog, Tabs, DataTable, ...
src/shared/patterns/            PageHeader, PlaceCard, FilterSheet, EmptyState, StatusBadge
src/features/<màn>/             chỉ ghép component, không khai báo màu
```

- Tailwind đọc biến CSS theo `data-theme` hiện có. Giữ `AppPreferencesProvider`.
- Giữ Phosphor qua `Icon`, không kéo thêm Lucide từ mẫu shadcn.
- Giữ API client và luồng `If-Match`, tự lưu, phục hồi xung đột. Phần này đã có test, chỉ tách khỏi JSX.
- **Rủi ro cascade:** CSS cũ không nằm trong `@layer` sẽ thắng utility của Tailwind. `!important` trong layer lại đảo thứ tự ưu tiên. Vì vậy chuyển trọn từng màn và xóa CSS của màn đó trong cùng PR, không trộn hai kiểu trong một màn.
- Chưa bật Preflight toàn cục cho tới khi màn cuối chuyển xong.
- Thêm kiểm tra trong CI: chặn HEX ngoài `theme.css`, chặn `<button>` thô trong `features/`.

## 5. Thứ tự thực hiện

| Đợt | Nội dung | Điều kiện xong |
|---|---|---|
| 0 | Hợp nhất `feature/frontend-trip-planner-ux` (QĐ-8). Xóa code cũ F-24. Đưa Design System v1.0 vào repo, đánh dấu tài liệu cũ hết hiệu lực | Build, contract và test timeline PASS |
| 1 | Tailwind, theme, component nền, trang mẫu nội bộ xem mọi trạng thái sáng/tối | Đạt tương phản AA cho mọi biến thể |
| 2 | Header, menu, footer, khung Quản trị/Doanh nghiệp, `PlaceCard` | 320, 390, 768, 1280, 1440 px |
| 3 | **Chuyến đi** hai tầng | Test timeline, xung đột, bàn phím PASS |
| 4 | Khám phá, Bản đồ, Chi tiết, Gợi ý | Test lọc, bản đồ; LCP không kém baseline |
| 5 | Bộ sưu tập, Tài khoản, Đóng góp, Thông báo | Test tài khoản và media |
| 6 | Doanh nghiệp, Quản trị | Test admin và business |
| 7 | Xóa CSS cũ, bật Preflight, rà soát sáng/tối và Việt/Anh | Không còn HEX ngoài theme, không còn `!important` cũ |

Mỗi đợt là một nhánh. Gom merge vào `main` theo AGENTS.md mục 11.1 để tránh deploy lặp. Dữ liệu đi song song: xuất danh sách 50 địa điểm Paris, 2 bản ghi test và các địa điểm thiếu ảnh để duyệt.

## 6. Tiêu chí nghiệm thu

- Mỗi vùng thao tác có tối đa một nút cam. Không còn chữ trắng trên nền cam.
- Chữ thường đạt 4,5:1 ở cả sáng và tối. Vùng chạm chính 44 × 44 px.
- Tạo chuyến và thêm điểm đầu tiên không quá 6 lần bấm (không tính nhập chữ).
- Ở 390 px, điểm dừng đầu tiên thấy được không cần cuộn.
- Chọn English thì không còn nhãn tiếng Việt trong giao diện, trừ dữ liệu.
- Mỗi đợt có ảnh trước/sau cùng kích thước và dữ liệu.

## 7. Rủi ro và điểm còn mở

| Mã | Nội dung | Mặc định nếu không có ý kiến |
|---|---|---|
| Q1 | Nhánh trip-planner-ux đã viết lại `TripPlanner.tsx` (3.517 dòng) theo bố cục Figma cũ, khác D2 | Merge để lấy logic và test, làm lại phần bố cục ở đợt 3 |
| Q2 | Test trình duyệt đang bám nhãn và class cũ | Giữ nhãn truy cập khi còn đúng nghĩa, sửa test cùng PR với màn |
| Q3 | Báo cáo gốc `baocao_final.md` không có trong repo. Mục đích từng màn đang suy từ `UC.md` và `so_sanh.md` | Dùng UC.md. Cần file gốc để đối chiếu UI01–UI25 |
| Q4 | Tạo lịch trình bằng AI chưa có backend (UC12) | Không đưa nút AI vào Chuyến đi, chỉ dùng mẫu và Gợi ý |
| Q5 | Figma | Code đi trước theo kế hoạch này, cập nhật frame sau khi duyệt từng đợt |
