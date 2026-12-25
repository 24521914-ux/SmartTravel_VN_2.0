# SmartTravel VN · Design System v1.0

**Đồ án 1 · Web · Figma, Frontend và AI**

**Phạm vi** — Người dùng (U), Doanh nghiệp (B), Quản trị viên (A) · Tiếng Việt và tiếng Anh · Light và Dark.

Tài liệu này quy định cách thiết kế, triển khai và duyệt giao diện. Khi tạo hoặc sửa màn hình, xác định mã frame và mẫu bố cục ở mục 5, dùng token và thành phần ở mục 1–4, sau đó kiểm tra theo mục 12. Các giá trị dưới đây là chuẩn đích v1.0. Mục 11 chỉ rõ những điểm cần đối chiếu khi chuyển từ frontend hiện tại.

## 1. Màu sắc và vai trò của token

### 1.1. Phạm vi và cách dùng

Áp dụng **Light Mode và Dark Mode cho cả ba vai trò**. Light là mặc định khi chưa có lựa chọn. Dùng cùng một chế độ trên mọi trang, kể cả menu, hộp thoại và thông báo. Figma dùng hai mode trong cùng bộ Variables. Frontend dùng `data-theme` trên phần tử gốc và lưu lựa chọn qua `AppPreferencesProvider`.

Bảng màu lưu giá trị gốc. Token ngữ nghĩa xác định mục đích. Component tham chiếu token ngữ nghĩa, ví dụ `brand/coral` → `action/primary/bg` → nền `Button/Primary`. Chỉ tạo token riêng cho component khi có nhu cầu khác biệt đã được duyệt.

### 1.2. Bảng màu chuẩn

> **Ghi chú đặt tên token (24/12/2026):** trong code frontend, màu navy thương hiệu dùng `--brand-navy` và màu trang trí dùng `--brand-sky` (thay cho `--color-primary` và `--color-secondary` của bản v1.0 gốc) để không trùng với `primary` (nút hành động chính, màu cam) và `secondary` (nền đã chọn) của Tailwind/shadcn. Giá trị màu không đổi.

Mã HEX sáu ký tự biểu thị màu đục. Với mã tám ký tự `#RRGGBBAA`, hai ký tự cuối biểu thị độ trong suốt. Trong các cặp màu, thứ tự luôn là **chữ hoặc biểu tượng / nền**.

| Vai trò | Token CSS | Light Mode | Dark Mode |
|---|---|---|---|
| Nền trang | `--color-background` | `#F7F8FA` | `#081E29` |
| Card, form, bảng | `--color-surface` | `#FFFFFF` | `#0D2B3A` |
| Menu, hộp thoại | `--color-surface-elevated` | `#FFFFFF` | `#153E52` |
| Nền phụ, hàng hover | `--color-surface-subtle` | `#F1F4F7` | `#113445` |
| Thương hiệu navy | `--brand-navy` | `#072B3B` | `#072B3B` |
| Tiêu đề chính | `--color-heading` | `#072B3B` | `#F4F7F9` |
| Nhấn tiêu đề, liên kết | `--color-link` | `#155C78` | `#8EDAF3` |
| Trang trí | `--brand-sky` | `#2E8EB4` | `#62C2DF` |
| Chữ chính | `--color-text-primary` | `#0F2533` | `#F4F7F9` |
| Chữ phụ, chú thích | `--color-text-secondary` | `#5B6D7A` | `#9EB6C4` |
| Chữ / nền footer | `--footer-fg` / `--footer-bg` | `#FFFFFF` / `#072B3B` | `#F4F7F9` / `#05202D` |
| Chữ / nền header | `--header-fg` / `--header-bg` | `#FFFFFF` / `#072B3B` | `#F4F7F9` / `#05202D` |
| Mục header đang chọn | `--header-active-fg` / `--header-active-bg` | `#072B3B` / `#F4813F` | `#072B3B` / `#F4813F` |
| Mục header khi rê chuột | `--header-hover-bg` | `#FFFFFF1F` | `#FFFFFF1F` |
| Vòng focus trên header | `--header-focus` | `#8EDAF3` | `#8EDAF3` |
| Viền header / viền nút đăng nhập | `--header-border` / `--header-auth-border` | `#FFFFFF1F` / `#FFFFFFA6` | `#FFFFFF2E` / `#F4F7F999` |
| Viền phân cách nhẹ | `--color-border` | `#E4EAF0` | `#FFFFFF1F` |
| Viền trường nhập | `--color-border-control` | `#6B7E89` | `#7C94A3` |
| Vòng focus trên nền trang | `--color-focus` | `#155C78` | `#8EDAF3` |
| Đã chọn, Secondary | `--selection-fg` / `--selection-bg` | `#155C78` / `#E7F4F9` | `#B9E3FF` / `#153E52` |
| Vô hiệu hóa | `--disabled-fg` / `--disabled-bg` | `#52687A` / `#E4EAF0` | `#9EB6C4` / `#23495D` |
| Chữ / lớp phủ ảnh | `--image-fg` / `--image-scrim` | `#FFFFFF` / `#05202DB3` | `#FFFFFF` / `#05202DCC` |
| Lớp phủ sau hộp thoại | `--overlay-bg` | `#05202D80` | `#05202DB3` |
| Thành công | `--status-success-fg` / `--status-success-bg` | `#15803D` / `#DCFCE7` | `#86EFAC` / `#103D32` |
| Cảnh báo | `--status-warning-fg` / `--status-warning-bg` | `#92400E` / `#FEF3C7` | `#FCD58D` / `#493617` |
| Lỗi, từ chối | `--status-error-fg` / `--status-error-bg` | `#991B1B` / `#FEE2E2` | `#FFB4AD` / `#50272D` |
| Thông tin | `--status-info-fg` / `--status-info-bg` | `#155C78` / `#E7F4F9` | `#B9E3FF` / `#153E52` |
| Nút Danger | `--action-danger-fg` / `--action-danger-bg` | `#FFFFFF` / `#B91C1C` | `#072B3B` / `#FF938A` |

Dùng màu trang trí cho chi tiết không truyền tải thông tin bắt buộc. Viền phân cách nhẹ không thay thế viền nhận biết trường nhập. Trạng thái luôn có nhãn hoặc biểu tượng kèm theo. Với lớp phủ, kiểm tra tương phản trên màu nền sau khi phối.

### 1.3. Nút Primary

| Trạng thái | Token nền | Light Mode | Dark Mode | Chữ và icon | Tương phản |
|---|---|---|---|---|---:|
| Default | `--action-primary-bg` | `#F4813F` | `#F4813F` | `#072B3B` | 5,68:1 |
| Hover | `--action-primary-bg-hover` | `#E56F2C` | `#E56F2C` | `#072B3B` | 4,68:1 |
| Active · đang nhấn | `--action-primary-bg-active` | `#FF9A5C` | `#FF9A5C` | `#072B3B` | 7,07:1 |

- Giữ `--action-primary-fg: #072B3B` ở cả hai chế độ. Active ưu tiên hơn Hover, dùng thêm lớp kính nổi theo mục 9.4. Không giảm độ đục hoặc dùng bộ lọc làm tối nền.
- Focus-visible dùng vòng ngoài theo mục 10 và vẫn hiển thị khi đang nhấn. Loading giữ màu Default, thêm chỉ báo và chặn gửi lặp. Disabled dùng cặp màu vô hiệu hóa.
- Tối đa một Primary cam trong mỗi vùng thao tác độc lập, chẳng hạn một form, thanh công cụ hoặc hộp thoại. Khi xác nhận xóa, Danger là nút nổi bật duy nhất.

## 2. Kiểu chữ

Dùng **Be Vietnam Pro** cho giao diện. Font dự phòng theo thứ tự `system-ui, "Segoe UI", sans-serif`. Chỉ dùng **Playfair Display** cho cụm từ nhấn trong Hero của U01, dự phòng bằng Be Vietnam Pro rồi Georgia. Tách kiểu Hero khỏi H1 của trang chức năng.

| Kiểu | Desktop và tablet · cỡ / dòng | Mobile · cỡ / dòng | Độ đậm |
|---|---|---|---:|
| H1 trang chức năng | 36 / 46 px | 28 / 36 px | 700 |
| H2 phân khu | 28 / 36 px | 22 / 30 px | 700 |
| Tiêu đề card | 20 / 28 px | 18 / 26 px | 600 |
| Body · nội dung chính | 16 / 24 px | 16 / 24 px | 400 |
| Nội dung bảng và vùng mật độ cao B/A | 14 / 20 px | 14 / 20 px | 400–500 |
| Tiêu đề cột, nhãn trường, nút | 14 / 20 px | 14 / 20 px | 600 |
| Giá trị nhập trong Input, Select, Textarea | 16 / 24 px | 16 / 24 px | 400 |
| Caption · chú thích | 12 / 18 px | 12 / 18 px | 400–500 |

- Dùng `letter-spacing: -0.02em` cho H1 và H2, `normal` cho các kiểu còn lại. Kiểm tra dấu tiếng Việt ở mọi độ đậm.
- Nội dung nghiệp vụ B/A dùng 14 / 20 px. Đoạn giải thích dài vẫn dùng Body. Trường nhập giữ cỡ chữ tối thiểu 16 px, kể cả trong bảng và trên thiết bị di động. Không khóa chức năng phóng to của trình duyệt.
- Tiêu đề card tối đa hai dòng, tên đầy đủ có ở trang chi tiết. Cho phép hướng dẫn, lỗi và thông tin quan trọng xuống dòng đầy đủ.

## 3. Thư viện thành phần

### 3.1. Cấu trúc và kích thước

| Thành phần | Quy tắc |
|---|---|
| Header | Cao tối thiểu 80 px trên desktop, 64 px trên mobile. Nền navy ở cả hai chế độ. Gồm logo, điều hướng, ngôn ngữ và tài khoản. Mục hiện tại là viên thuốc cam, chữ navy, biểu tượng tô đặc và có `aria-current="page"`. Mục khác dùng biểu tượng nét, chữ trắng. Gom mục phụ vào “Thêm” khi thiếu chỗ. Khi cố định, chừa khoảng cho nội dung và focus |
| Footer | Nền theo token footer, khớp lưới nội dung. Bốn cột trên desktop, hai cột trên tablet, một cột trên mobile. Chiều cao theo nội dung. Có thể ẩn trong vùng làm việc toàn màn hình |
| Tìm kiếm và lọc | Trường cao tối thiểu 44 px. Thứ tự tỉnh thành → khu vực → tên → tìm kiếm. Đổi tỉnh thì xóa khu vực không còn hợp lệ. Hiện số bộ lọc đang áp dụng và nút đặt lại. Trên mobile, gom bộ lọc nâng cao vào ngăn trượt |
| Card địa điểm | Ảnh 4:3 ở danh sách thường, 1:1 ở danh sách cạnh bản đồ. Bo 20 px, dùng `--shadow-card`. Có tên, địa chỉ, đánh giá, giá và nút lưu. Nút lưu hoạt động độc lập với thao tác mở chi tiết |
| Nút | Primary cam, Secondary viền hoặc nền nhạt, Subtle cho thao tác ít nổi bật, Danger cho thao tác phá hủy. Cỡ SM / MD / LG cao tối thiểu 36 / 44 / 52 px, padding ngang 12 / 16 / 20 px. MD bo 12 px. Icon cách chữ 8 px |
| Form | Input, Textarea, Select, Checkbox, Radio, Date Picker, Upload. Nhãn luôn hiển thị. Hỗ trợ đơn vị, bắt buộc, trợ giúp, lỗi, chỉ đọc và vô hiệu hóa |
| Điều hướng và phản hồi | Tab, breadcrumb, phân trang, modal, drawer, tooltip, toast, banner, skeleton, trạng thái trống và lỗi |
| Nghiệp vụ | Đánh giá sao, địa điểm đã lưu, ghim bản đồ, lịch trình theo ngày, hồ sơ KYC, bảng kiểm duyệt và nhãn trạng thái |

Mỗi component phải ghi mục đích, cấu trúc, biến thể, kích thước, trạng thái, cách co giãn, thao tác bàn phím, ví dụ dùng đúng/sai và tên tương ứng trong React.

### 3.2. Bo góc lồng nhau

- Thang bo góc dùng chung gồm 8 px cho phần tử nhỏ, 12 px cho nút, 14 px cho khối trung bình, 16 px cho panel nghiệp vụ, 20 px cho card địa điểm, 24 px cho modal và 9999 px cho dạng viên thuốc.
- Khi hai mép bo song song, áp dụng `radius_inner = radius_outer - padding`. Với CSS, chặn giá trị âm bằng `max(0px, calc(var(--radius-outer) - var(--padding)))`. Nếu có viền, tính khoảng lùi thực tế từ mép ngoài đến mép trong, gồm cả viền.
- Ví dụ card bo **20 px**, không viền, padding **8 px** thì ảnh bo **12 px**. Ảnh sát mép dùng bán kính của góc ngoài tương ứng.
- Riêng **B02, B03, A01, A05, A07**, card/panel dùng **12–16 px**. Chốt 16 px cho khối chính và 12 px cho khối phụ độc lập. Ảnh hoặc nền lồng sát mép vẫn áp dụng công thức trên.

## 4. Lưới và khoảng cách

| Khung kiểm tra | Cột | Lề tối thiểu mỗi bên | Khoảng cột | Khoảng giữa các section |
|---|---:|---:|---:|---:|
| Desktop 1440 px | 12 | 24 px | 24 px | 64 px, 80 px sau Hero U01 |
| Tablet 768 px | 8 | 24 px | 16 px | 48 px |
| Mobile 390 px | 4 | 16 px | 16 px | 32 px |

Nội dung thông thường rộng tối đa **1240 px**, căn giữa. Trên frame 1440 px, lề thực tế là **100 px mỗi bên**. Khoảng giữa các card là 24 px trên desktop và 16 px trên tablet/mobile. Các kích thước frame là mốc kiểm tra. Kiểm tra thêm 320 px, 1280 px và hai phía của mỗi điểm đổi bố cục.

| Khoảng cách | Ứng dụng |
|---|---|
| 2, 4 px | Căn chỉnh nhỏ, khoảng giữa nhãn và chú thích |
| 8 px | Icon và chữ, các phần tử liên quan chặt chẽ |
| 12 px · `--space-12` | Padding ngang nút nhỏ, khoảng giữa các mục trong danh sách, đệm ô bảng |
| 16 px | Khoảng giữa trường nhập, đệm card thông thường |
| 20 px · `--space-20` | Đệm panel nghiệp vụ và padding ngang nút lớn |
| 24, 32 px | Khoảng giữa card, nhóm trường hoặc khối nội dung |
| 48, 64, 80 px | Khoảng giữa các section theo bảng trên |

Ưu tiên các mốc có sẵn. Khoảng cách trong bảng, form và sidebar nhỏ hơn khoảng cách giữa các section. Giữ khoảng cách bằng Auto Layout trong Figma và `gap` hoặc padding trong CSS.

## 5. Mẫu bố cục và điều hướng theo nhiệm vụ

### 5.1. Mẫu màn hình

| Mẫu | Frame tham chiếu | Thành phần và hành vi |
|---|---|---|
| Khám phá và danh sách | U01, U12, U15 | Header, tiêu đề, tìm kiếm hoặc lọc, kết quả, điều hướng tiếp, footer |
| Chi tiết | U03, U19 | Thông tin chính, hành động, nội dung liên quan. Quay lại đúng bộ lọc, trang và vị trí cuộn |
| Bản đồ và lập lịch | U02, U07, U17 | Mở rộng hết chiều ngang khả dụng. Đồng bộ danh sách với bản đồ. Màn hẹp đổi chế độ xem và giữ điểm, ngày đang chọn |
| Form và hồ sơ | U04, U09, B02, B03 | Tiêu đề, hướng dẫn, nhóm trường, lỗi, hành động gửi và quay lại |
| Quản trị | A01, A05, A07 | Điều hướng phân hệ, bộ lọc, danh sách, trạng thái và thao tác theo quyền. Bảng rộng có vùng cuộn riêng |

Dùng chung token và component cho ba vai trò. Mỗi màn hình ghi mã, route hoặc tab, quyền truy cập, điểm vào, tác vụ chính, đích thành công và hành vi khi quay lại. Ghi ngoại lệ về độ rộng, mật độ và footer theo từng mẫu.

### 5.2. Bảng dữ liệu (Data Table)

Áp dụng cho bảng ở Doanh nghiệp và Quản trị, đặc biệt **A01, A05, A07**. Chỉ bật thao tác mà quyền người dùng và API hỗ trợ.

| Hạng mục | Quy chuẩn |
|---|---|
| Hàng và ô | Hàng một dòng cao 48 px, hàng có thông tin phụ cao 56 px. Dùng chiều cao tối thiểu và cho phép tăng khi xuống dòng hoặc phóng to. Đệm ngang 12 px. Nội dung 14 / 20 px |
| Căn lề | Văn bản căn trái. Số liệu, giá tiền và số lượng căn phải, kể cả tiêu đề cột. Bật `font-variant-numeric: tabular-nums` cho số. Mã định danh giữ nguyên định dạng |
| Cột Thao tác | Đặt cuối bảng. Khi cuộn ngang, dùng `position: sticky`, `right: 0` và nền đục theo trạng thái hàng. Ghim cả tiêu đề lẫn ô dữ liệu. Tránh che cột đang có focus |
| Chọn nhiều dòng | Checkbox ở đầu mỗi dòng. Checkbox tiêu đề chỉ chọn các dòng đủ quyền trên **trang hiện tại**. Hiển thị ba trạng thái bỏ chọn, chọn một phần và chọn hết. Hàng đã chọn có nền riêng và dấu chọn |
| Thao tác hàng loạt | Hiện số dòng đã chọn, hành động hợp lệ và “Bỏ chọn”. Dùng ID ổn định. Xóa lựa chọn khi đổi trang, cỡ trang, bộ lọc hoặc thứ tự. Xác nhận thao tác phá hủy kèm số bản ghi. Nếu lỗi một phần, báo số thành công và giữ các dòng lỗi để xử lý |
| Sắp xếp | Với cột hỗ trợ, dùng nút ở tiêu đề. Chu kỳ mặc định → tăng → giảm → mặc định. Mỗi lần sắp xếp một cột, hiện mũi tên và `aria-sort` trên cột đó. Quay về trang đầu và giữ bộ lọc |
| Phân trang | Với API theo trang, mặc định 20 dòng, tùy chọn 10 / 20 / 50 khi được hỗ trợ. Hiện khoảng bản ghi, tổng nếu biết và nút Trước/Sau. Với API theo cursor, dùng “Xem thêm” hoặc Trước/Sau theo khả năng API. Không suy đoán tổng số trang |
| Màn hình hẹp | Giữ cột nhận diện và hành động. Cho cuộn ngang trong bảng hoặc chuyển sang danh sách thẻ, bảo toàn trạng thái, nhãn và quyền thao tác |

Khi lọc hoặc sắp xếp dữ liệu phân trang, áp dụng trên toàn bộ tập kết quả qua API. Nếu API chỉ hỗ trợ thao tác trong trang, ghi rõ phạm vi trên giao diện. Bảng phải có tên truy cập, tiêu đề cột và nhãn checkbox gắn với từng bản ghi.

## 6. Trạng thái và phản hồi

| Ngữ cảnh | Hành vi |
|---|---|
| Thành phần tương tác | Thiết kế các trạng thái phù hợp gồm mặc định, hover, focus-visible, đang nhấn, đã chọn, vô hiệu hóa, chỉ đọc, đang gửi và lỗi. Phân biệt Active tạm thời với Selected được duy trì |
| Tải lần đầu / cập nhật | Dùng skeleton theo bố cục khi tải lần đầu. Khi cập nhật, giữ dữ liệu còn hợp lệ và báo đang tải |
| Chưa có dữ liệu | Giải thích ngắn và đưa hành động đầu tiên, ví dụ “Tạo chuyến đi” |
| Không có kết quả | U15 giữ bộ lọc và hiện “Đặt lại bộ lọc” |
| Lỗi tải / mất kết nối | Nêu phần chưa tải được, giữ dữ liệu đã nhập và cung cấp “Thử lại” |
| Đang gửi / đã gửi | Chặn gửi lặp. Chỉ xác nhận thành công khi có phản hồi từ hệ thống. B02 hiển thị “Chờ duyệt” và bước tiếp theo sau khi gửi KYC |
| Chưa lưu / xung đột | Lịch trình dùng “Đang lưu”, “Đã lưu”, “Chưa lưu”, “Xung đột”. Giữ thay đổi cục bộ và giải thích hệ quả trước khi tải lại |
| Thiếu quyền / hết phiên | Thiếu quyền thì hướng dẫn quay lại vùng được phép. Hết phiên thì yêu cầu đăng nhập lại và giữ ngữ cảnh an toàn |

Dùng phản hồi tại chỗ cho lỗi trường, banner cho vấn đề kéo dài, toast cho kết quả ngắn. Thông tin cần người dùng xử lý phải còn đọc được sau khi toast biến mất.

## 7. Biểu mẫu, quyền và thao tác quan trọng

- **Nhập liệu.** Hiện nhãn, đơn vị, điều kiện bắt buộc và ví dụ trước khi nhập. Kiểm tra khi rời trường và khi gửi. Sau lần báo lỗi đầu tiên, cập nhật lỗi khi người dùng sửa. Đặt lỗi sát trường, liên kết với trường tương ứng và chuyển focus đến lỗi đầu khi gửi thất bại.
- **Hủy và khôi phục.** Khi có thay đổi chưa lưu, cho chọn tiếp tục chỉnh sửa hoặc bỏ thay đổi. Giữ dữ liệu hợp lệ sau lỗi gửi.
- **Hồ sơ KYC.** Hiển thị định dạng, dung lượng và cách nộp theo hợp đồng API. Với luồng tải tệp, có tiến độ, lỗi, thử lại và thay tệp. Với luồng nhập mã tài liệu, hướng dẫn cách lấy mã.
- **Phân quyền.** Xác định thao tác theo vai trò và trạng thái bản ghi. Ẩn thao tác ngoài quyền. Với thao tác tạm khóa, giải thích điều kiện mở khóa. Quyền phải được kiểm tra ở máy chủ.
- **Quyết định quan trọng.** Từ chối hồ sơ phải có lý do. Hộp thoại xóa nêu đúng đối tượng, hệ quả và nút xác nhận cụ thể. Không đặt focus mặc định lên hành động phá hủy.

## 8. Nội dung, định dạng và ngôn ngữ

- Dùng “điểm đến” cho vùng hoặc khu vực du lịch, “địa điểm” cho nơi cụ thể, “chuyến đi” cho kế hoạch tổng thể, “lịch trình” cho thứ tự hoạt động và “bộ sưu tập” cho danh sách đã lưu. Dùng “Yêu cầu quyền quản lý” thay cho “claim” trong nội dung hướng đến người dùng.
- Nhãn nút dùng động từ cụ thể như “Tạo chuyến đi”, “Gửi xác minh”, “Lưu thay đổi”. Thông báo lỗi nêu vấn đề và cách xử lý.
- Định dạng theo ngôn ngữ đã chọn. Ví dụ tiếng Việt dùng 1.250.000 ₫, 09/01/2027, 08:30, 2,5 km và 4,8/5. Khi thiếu giá, ghi “Chưa cập nhật”. Chỉ hiện “Miễn phí” khi dữ liệu xác nhận.
- Kiểm tra tên dài, dấu tiếng Việt, bản tiếng Anh, văn bản phóng to và dữ liệu thiếu. Dùng nội dung mẫu trong thiết kế, không đưa thông tin cá nhân thật vào Figma hoặc ngữ cảnh AI.

## 9. Icon, hình ảnh, bản đồ và hiệu ứng

### 9.1. Tài sản và chuyển động

- Dùng Phosphor qua `Icon` chung, thống nhất độ dày nét. Chọn 16 px cho thông tin phụ, 20 px cho nút và 24 px cho điều hướng. Nút chỉ có icon cần tên truy cập.
- Logo là máy bay giấy trên đường chữ S. Header và footer dùng bản nền tối (`SmartTravelLogo`). Tab trình duyệt dùng `favicon.svg` có nền navy và nét dày hơn để đọc được ở 16 px. Không đổi màu, không bóp méo và không dùng cỡ dưới 24 px cho bản không nền.
- Ảnh địa điểm dùng `object-fit: cover`, chọn điểm lấy nét, ảnh dự phòng và mô tả thay thế. Nếu đặt chữ trên ảnh, dùng lớp phủ đồng màu và kiểm tra vùng ảnh sáng nhất. Chỉ Hero Khám phá U01 được dùng gradient từ màu trong bảng token, ngoại trừ vệt sáng của hiệu ứng nhấn ở mục 9.4.
- Bản đồ có ghim mặc định, ghim được chọn, nhóm nhiều điểm, trạng thái lỗi tải và danh sách thay thế. Duy trì thông tin nguồn bản đồ.
- Dùng `--transition-fast` 150 ms cho phản hồi ngắn và `--transition-normal` 240 ms cho chuyển vùng. Hiệu ứng nhấn có nhịp riêng ở mục 9.4. Tôn trọng `prefers-reduced-motion`, bỏ chuyển động không thiết yếu.

### 9.2. Thứ tự hiển thị (Z-index)

| Token | Giá trị | Phạm vi |
|---|---:|---|
| `--z-base` | 0 | Nội dung trang |
| `--z-table-sticky` | 10 | Tiêu đề hoặc cột ghim trong vùng cuộn của bảng |
| `--z-sticky` | 20 | Header, thanh công cụ cố định |
| `--z-popover` | 30 | Dropdown, popover, tooltip |
| `--z-overlay` | 40 | Lớp phủ sau modal hoặc drawer |
| `--z-modal` | 50 | Modal, drawer |
| `--z-toast` | 60 | Thông báo nổi |

So sánh các giá trị trong cùng ngữ cảnh xếp lớp. Đặt menu của modal trong ngữ cảnh của modal để menu nằm trên nội dung hộp thoại. Cô lập lớp bản đồ và bảng trong vùng riêng. Dùng một lớp phủ cho mỗi hộp thoại đang hoạt động.

### 9.3. Đổ bóng (Elevation)

Các token dưới đây dùng trực tiếp cho `box-shadow`. Giá trị lần lượt là độ lệch ngang, độ lệch dọc, độ mờ, độ lan và màu. Trong Figma, tạo Effect Styles tương ứng.

| Token | Light Mode | Dark Mode |
|---|---|---|
| `--shadow-card` | `0 4px 12px 0 #1F29370F` | `0 4px 12px 0 #00000033` |
| `--shadow-dropdown` | `0 12px 28px -4px #1F293724` | `0 12px 28px -4px #00000052` |
| `--shadow-modal` | `0 20px 48px -8px #072B3B33` | `0 20px 48px -8px #00000080` |

Màu bóng có alpha chỉ dùng trong token hiệu ứng tương ứng. Không cộng nhiều lớp bóng ở các card lồng nhau. Dùng nền và đường phân cách cho hàng bảng. Trong Dark Mode, kết hợp nền nổi với viền để phân định bề mặt.

### 9.4. Hiệu ứng nhấn liquid glass

Khi nhấn, một lớp kính nổi lên quanh nút rồi tự hạ xuống. Bố cục, kích thước và màu của nút lúc bình thường không đổi. Mẫu Figma là component `LiquidPress`, frontend dùng utility `press-glass`.

| Hạng mục | Quy chuẩn |
|---|---|
| Áp dụng | Nút mọi biến thể trừ dạng liên kết, nút icon, tab, chip lọc, nút mở danh sách chọn, thẻ chọn ngày và các mục trên header |
| Không áp dụng | Nút Disabled hoặc Loading, ô nhập, liên kết trong đoạn văn, thẻ ảnh lớn bấm được |
| Hình dạng | Rộng hơn nút 4 px mỗi phía, nâng 1 px, góc bo bằng góc nút cộng 4 px. Nút tròn, chip và mục header dùng dạng pill |
| Thứ tự lớp | Nền nút → kính → chữ và icon. Nút có nền giữ màu của chính nó, nút không nền dùng kính trong suốt |
| Token | `--press-glass-sheen`, `--press-glass-rim`, `--press-glass-shadow`, có giá trị riêng cho Light và Dark |
| Nhịp | Nổi lên 240 ms có nảy nhẹ, giữ tối thiểu khoảng 300 ms, hạ xuống 300 ms. Hành động của nút chạy ngay |
| Giảm chuyển động | Với `prefers-reduced-motion`, chỉ đổi độ mờ trong 150 ms, không nảy và không phóng to |

- Kính chỉ xuất hiện lúc nhấn. Không dùng kính mờ làm nền cố định cho header, card hoặc panel.
- Chữ trên kính vẫn đạt tối thiểu 4,5:1 và vòng focus luôn hiển thị trên lớp kính. Kiểm tra kỹ nút Danger ở Light Mode.
- Giá trị token và cách dựng chi tiết nằm ở mục 3.3.1 của [REDESIGN_PLAN.md](REDESIGN_PLAN.md) (kế hoạch kỹ thuật chi tiết: `DetailedPlan/redesignfe.md`).

## 10. Khả năng tiếp cận

Mục tiêu là **WCAG 2.2 AA**. Chữ thường cần tương phản tối thiểu **4,5:1**, chữ lớn **3:1** theo [hướng dẫn tương phản của W3C](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). Đánh giá trên giá trị chưa làm tròn. Chữ trắng trên cam `#F4813F` chỉ đạt **2,61:1**. Dùng cặp màu Primary tại mục 1.3.

- Kiểm tra cả Light và Dark với nền thực tế, ảnh, hover, Active và focus. Dùng vòng focus ngoài rộng 2 px, cách mép 3 px. Trên nền navy dùng màu focus của Dark Mode.
- Đặt mục tiêu nội bộ **44 × 44 px** cho vùng chạm thường dùng. Nếu nút SM cao 36 px, mở rộng vùng tương tác khi dùng cảm ứng và tránh chồng lên nút kế bên.
- Kiểm tra Tab, Shift+Tab, Enter, Space và Escape. Giữ focus trong modal khi mở và trả về phần tử kích hoạt khi đóng. Header cố định không được che phần tử có focus.
- Hỗ trợ thay thế kéo thả bằng thao tác bàn phím hoặc nút Lên/Xuống. Dùng nhãn, biểu tượng và thông báo có thể đọc bằng công nghệ hỗ trợ cho các thay đổi quan trọng.

## 11. Đồng bộ Figma và frontend

### 11.1. Ánh xạ giữa thiết kế và code

| Figma | Frontend | Quy tắc chuyển đổi |
|---|---|---|
| `Color/Surface/Page` | `--color-background` | Hai mode Light và Dark |
| `Color/Brand/Navy` | `--brand-navy` | Giữ vai trò thương hiệu, tránh đổi hàng loạt sang cam |
| `Color/Brand/Sky` | `--brand-sky` | Màu trang trí, không truyền thông tin bắt buộc |
| `Color/Action/Primary/BG` | `--action-primary-bg` | Tách Default, Hover, Active theo mục 1.3 |
| `Color/Action/Primary/FG` | `--action-primary-fg` | Chữ và icon navy, thay ánh xạ chữ trắng cũ của nút cam |
| `Text/Body` | `--text-body` | Chuẩn 16 / 24 px thay cho 15 / 24 px |
| `Text/Dense` | `--text-dense` | 14 / 20 px cho bảng và vùng nghiệp vụ B/A |
| `Radius/Card` | `--radius-card` | 20 px cho card địa điểm |
| `Radius/Panel` | `--radius-panel` | 16 px cho panel chính theo mục 3.2 |
| `Space/12`, `Space/20`, `Space/LG` | `--space-12`, `--space-20`, `--space-lg` | 12, 20 và 24 px |
| `Elevation/Card` | `--shadow-card` | Ánh xạ tương tự cho Dropdown và Modal |
| `Button/Primary/MD` | `<Button variant="primary" size="md">` | Biến thể và loading dùng chung một component |
| `LiquidPress` | `press-glass` | Lớp kính khi nhấn, gắn sẵn trong component dùng chung theo mục 9.4 |
| `Color/Header/*` | `--header-*` | Màu riêng của header, hai chế độ Light và Dark |
| `Logo SmartTravel / Nền tối` | `<SmartTravelLogo>` | Header và footer |
| `Logo SmartTravel / Favicon` | `frontend/public/favicon.svg` | Tab trình duyệt. Bản `Nền sáng` chỉ có trong Figma, chưa dùng trong web |

Trong Figma, dùng Variables, Text Styles, Effect Styles, Auto Layout và Component Variants. Trong frontend, đối chiếu `frontend/src/shared/styles/tokens.css`, `frontend/src/shared/styles/components.css` và `frontend/src/shared/ui`. Các token mới hoặc khác giá trị hiện tại cần được triển khai và kiểm thử trước khi xác nhận màn hình tuân thủ v1.0.

### 11.2. Quy trình phối hợp với AI

1. Cung cấp mã frame, vai trò, route/tab, điểm vào và đích đến. Ghi kích thước, chế độ màu, ngôn ngữ, trạng thái dữ liệu và hành động chính.
2. Đối chiếu mẫu bố cục, token, component Figma và React đã có. Tái sử dụng trước khi tạo biến thể.
3. Khi thiếu token hoặc có mâu thuẫn, nêu rõ phần thiếu và đề xuất phương án để người phụ trách thiết kế và frontend duyệt. Không tự mở rộng chuẩn.
4. Khi thay đổi thành phần dùng chung, ghi người duyệt, phiên bản, ngày hiệu lực, ngoại lệ và màn hình chịu ảnh hưởng. Cập nhật Figma, code và tài liệu trong cùng đợt thay đổi.

**Mẫu ngữ cảnh**

> Áp dụng SmartTravel VN Design System v1.0 cho A05, vai trò Quản trị viên, trang Quản trị, tab Duyệt bài đóng góp. Dùng mẫu Quản trị, panel 16 px và nội dung bảng 14 / 20 px. Thể hiện danh sách chờ duyệt, trạng thái trống, lỗi tải và từ chối có lý do. Giữ bộ lọc khi quay lại. Kiểm tra Light/Dark và Việt/Anh. Chỉ bật thao tác được API và quyền hiện tại hỗ trợ.

## 12. Checklist duyệt màn hình

- [ ] Mã frame, vai trò, route/tab, điểm vào và nhánh quay lại khớp Screen Flow.
- [ ] Đúng mẫu bố cục, lưới, khoảng cách, bo góc, kiểu chữ và mật độ theo nhiệm vụ.
- [ ] Dùng token và component đã duyệt. Mỗi vùng có tối đa một Primary cam. Ngoại lệ có lý do.
- [ ] Đã kiểm tra Default, Hover, Active có lớp kính nổi, focus, loading, disabled và tương phản trên cả hai chế độ màu.
- [ ] Đủ trạng thái dữ liệu, quyền, gửi thành công, lỗi và khôi phục theo tác vụ.
- [ ] Nếu có bảng, đã kiểm tra căn số, cuộn ngang, cột ghim, chọn nhiều dòng, sắp xếp và phân trang theo khả năng API.
- [ ] Đã kiểm tra desktop, tablet, mobile, chuỗi dài, ảnh hỏng, dữ liệu thiếu và Việt/Anh.
- [ ] Dùng được bằng bàn phím, focus rõ, có cách thay thế kéo thả và có phản hồi cho thao tác quan trọng.
- [ ] Đã so sánh bố cục và hành vi giữa Figma với frontend ở cùng kích thước, dữ liệu và trạng thái.

### Quy tắc “Không làm” dành cho AI

> - Không tự ý thêm màu ngoài bảng token và các token hiệu ứng đã định nghĩa.
> - Không dùng gradient ở bất kỳ vùng nào ngoài Hero của trang Khám phá (U01). Ngoại lệ duy nhất là vệt sáng của hiệu ứng nhấn ở mục 9.4.
> - Không dùng kính mờ làm nền cố định cho header, card hoặc panel.
> - Không dùng Playfair Display cho tiêu đề bảng, bộ lọc, form, thông báo hoặc trang Quản trị.
> - Không đặt quá một nút Primary màu cam trong cùng một vùng thao tác.
> - Không dùng chữ trắng trên nền cam `#F4813F`.

---

### CHANGELOG · v1.0 so với bản nháp

| Mục | Thay đổi |
|---|---|
| 1, 10 | Quy định Light/Dark cho cả ba vai trò. Chốt nền Active `#FF9A5C`, viền trong navy và tỷ lệ tương phản cho từng trạng thái Primary |
| 2 | Tăng Body lên 16 / 24 px, chuẩn hóa chữ nhập liệu và thêm kiểu 14 / 20 px cho bảng, vùng nghiệp vụ |
| 3, 4 | Thêm công thức bo góc lồng nhau, quy tắc 12–16 px cho năm màn B/A và hai mốc spacing 12, 20 px |
| 5–8 | Quy định bảng dữ liệu, chọn nhiều dòng, sắp xếp, phân trang, xử lý lỗi, quyền và nội dung đa ngôn ngữ |
| 9 | Chốt thang z-index và ba token bóng cho hai chế độ màu |
| 11, 12 | Bổ sung ánh xạ Figma–React, mẫu ngữ cảnh, quy tắc “Không làm” cho AI và checklist nghiệm thu |

### CHANGELOG · v1.0, cập nhật 24/12/2026

Người yêu cầu: chủ dự án · Hiệu lực: 24/12/2026 · Ảnh hưởng: header và các thành phần bấm được trên mọi màn U, B, A.

| Mục | Thay đổi |
|---|---|
| 1.3, 9.4 | Thêm hiệu ứng nhấn liquid glass. Lớp kính nổi thay cho viền trong navy của Primary khi Active, giữ nền `#FF9A5C` |
| 9.1, 12 | Cho phép một ngoại lệ gradient là vệt sáng lúc nhấn. Cấm dùng kính mờ làm nền cố định |
| 11.1 | Thêm ánh xạ `LiquidPress` → `press-glass` |

### CHANGELOG · v1.0, cập nhật 25/12/2026

Người yêu cầu: chủ dự án · Hiệu lực: 25/12/2026 · Ảnh hưởng: header, footer và tab trình duyệt trên mọi màn U, B, A.

| Mục | Thay đổi |
|---|---|
| 1.2, 3.1 | Header chuyển sang nền navy, mục đang chọn là viên thuốc cam thay cho gạch chân. Thêm nhóm token `--header-*` |
| 9.1 | Logo mới: máy bay giấy và đường chữ S, thay biểu tượng la bàn. Thêm favicon SVG |
| 11.1 | Thêm ánh xạ cho màu header và logo |
