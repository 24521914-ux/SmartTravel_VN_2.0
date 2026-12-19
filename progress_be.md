# Tiến độ Backend (BE) — SmartTravel VN

- [ ] Triển khai hệ thống Recommendation Ranking (Hybrid B/C/F/X, Governance, Eval/Tuning, Admin Dashboard) — **PARTIAL** · [PR #8](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/8), nhánh `feature/recommendation-ranking-and-ui-polish` (head `af09490`, đã merge `d36928e` vào `main`, baseline `650550c`, chờ review N1/N2) · Đã triển khai và kiểm: migration `V11__recommendation_ranking_engine.sql` + `V12__human_labeling_workflow.sql` (`UNLABELED`/`LABELED 0..3`/`INSUFFICIENT_INFO`), engine 2 tầng (`Basic_v1`, `Content_v1` cấu trúc không vector, `Collaborative_v1` Item-based CF có chế độ unavailable, `Context_v1` khoảng cách + `OpenMeteoWeatherAdapter` thật có cache `0.1°` & timeout `600ms`), tách tầng JDBC/SQL sang `RankingServingRepository`/`RankingEvaluationRepository`/`RankingGovernanceRepository` (`0f615ae`), lọc cứng + `CatalogRepository.validateBatch` 1 truy vấn, cache snapshot ngắn hạn 15s (không cache Catalog visibility), API `/recommendations/rank|stats|impressions|feedback` và `/admin/ranking/**` (gồm `datasets/create-labeling-pool` tạo bộ 11 truy vấn / 85 ứng viên nhãn trống từ DB thật tách `VALIDATION`/`TEST`), mở CI P01 matrix `intelligence` + `check-local.py` V1–V12 + smoke AI mặc định P02 (`af09490`), script demo `backend/infra/seed_ranking_demo.py`, tài liệu `OPERATIONAL_RUNBOOK.md` & `LABELING_GUIDELINES.md`. Bằng chứng CI GitHub Actions **12/12 PASS** trên `af09490`: P00 `45350347036`, P01 `45350347078` (gồm `contracts`, `platform` và đủ 6 service kể cả `service (intelligence)` chạy đủ DB/broker/ranking + Flyway V1–V12 + image smoke), P02 `45350347056` (gồm cả non-AI kill-switch `VITE_AI_ENABLED=false` và smoke AI mặc định `/goi-y` + `/quan-tri`), P03 `45350347041`. Bằng chứng local (Windows, Java 21.0.11, Node 24.21.0, Docker): `python backend/services/intelligence-service/test-local.py --transport` **58/0/0/0** (PostgreSQL 16 + RabbitMQ Docker thật); Playwright `test:browser:ranking` trên stack Docker + Neon thật **13/13 PASS, 0 page error** (`p50=307.4ms`, `p95=423.6ms`, `nonFallback=20/20`, đạt `< 800ms`). Chưa đạt `QUALITY_VALIDATED` (bộ `Human Evaluation Benchmark Pool` 85 dòng đang chờ người dùng chấm nhãn 0–3 / `? Không đủ thông tin`, sau đó tuning `VALIDATION` và đánh giá độc lập `TEST`, `F-55`); đã merge PR #8 vào `main` (`d36928e`), chờ review N1/N2, không đóng gate hoặc đặt `ACCEPTED`.

- [ ] Tích hợp source hiện tại vào cloud `main` — **PARTIAL** · Codex, nhánh `feature/travel-workspace-integration-20261113`, PR #5 merge `ded22c8`. CI **11/11 PASS** trên `4229b54`: P00 `43387717254`, P01 `43387717316`, P02 `43387717255`, P03 `43387717308`; Java 21, DB/broker Docker thật cho P01/P02, browser không AI 9 nhóm PASS. Giữ chức năng local và cloud Compose/workload client-credentials của main. Chưa kiểm lại toàn bộ browser trên Neon/Atlas; không nâng gate hoặc ACCEPTED. Kiểm local trước commit (dirty, source `b9dd657`): Python 3.14.2 compose14/mail7/seed18 đều 0 fail/error/skip (dependency giả lập trừ render Compose); contract184 HTTP/23 message PASS; Node24 FE build/contract17 PASS; Maven Java21 toàn services309/0/0/186 (123 unit/security, DB/broker skip), Gateway23/0/0/0. Lịch sử sửa CI F-46/F-49…F-53 giữ ở mục 10; đã gỡ trùng ID hai nhánh, không mất bằng chứng.

Cập nhật: **19/12/2026 23:55** (GMT+7)

Kiểm lại runtime 05/11/2026: **PARTIAL**, Codex, nhánh `feature/identity-skip-email-verification`, SHA `91f15aa`, dirty. Image Identity cũ đóng gói JAR trước thay đổi; đã `mvn -f backend/services/identity-service/pom.xml package -DskipTests -q`, `python backend/platform/build_service_image.py identity --tag smarttravel-identity:p02-local`, recreate riêng Identity, readiness 200. Kiểm API qua Gateway/PostgreSQL Docker thật, Java 21: 4/0/0/0 (admin login 200, kích hoạt tài khoản PENDING qua admin status 200, đăng ký synthetic 202, đăng nhập ngay 200). Không đổi mật khẩu tài khoản người dùng. Chưa kiểm đăng nhập bằng mật khẩu người dùng sau kích hoạt; mật khẩu thử trước đó trả 401. F-45 vẫn PARTIAL: chưa full DB/broker suite/FE end-to-end/CI; không đóng gate. Các ghi chú chưa kiểm runtime bên dưới là mốc trước lần kiểm này.

- [ ] P01 Identity — đăng ký không cần xác minh email: **PARTIAL** · Codex, nhánh `feature/identity-skip-email-verification`, baseline `91f15aa`, dirty. Theo yêu cầu người dùng 05/11/2026: mặc định `IDENTITY_EMAIL_VERIFICATION_REQUIRED=false`, tài khoản mới ACTIVE nhưng `email_verified_at` vẫn null; không gửi mã, giữ xác minh cho tài khoản PENDING cũ. FE chuyển sang đăng nhập, giữ email, xóa mật khẩu. Playwright `node frontend/scripts/browser-registration.mjs`: 1/0/0/0, Chromium + API stub; build FE PASS. Chưa kiểm DB/Gateway thật hoặc CI; suite xác minh cũ cần cấu hình bật xác minh. F-45; không đóng gate. Backend: `mvn -f backend/services/identity-service/pom.xml test -q`, Java 21, 66/0/0/44; 22 unit/security chạy thật, DB/broker skip. Lần đầu FAIL do fixture Mockito trả Map rỗng cho idempotency, đã sửa stub null; không phải flaky.

Progress gồm **hai file**: file này (`progress_be.md`) cho backend, Gateway, hạ tầng và **trạng thái kết nối BE ↔ FE**; [`progress_fe.md`](progress_fe.md) cho frontend web. Mỗi file sắp theo phase P00 → P04. Yêu cầu chi tiết của từng phase vẫn nằm trong `plan/phases/`; file này chỉ ghi **đã làm tới đâu, kiểm bằng gì, làm gì tiếp**.

## Mục lục

1. [Đọc nhanh: dự án đang ở đâu](#1-đọc-nhanh-dự-án-đang-ở-đâu)
2. [Quy ước ghi tiến độ](#2-quy-ước-ghi-tiến-độ)
3. [Bản đồ hệ thống và luồng hoạt động](#3-bản-đồ-hệ-thống-và-luồng-hoạt-động)
4. [P00 — Chuẩn bị chung](#4-p00--chuẩn-bị-chung)
5. [P01 — Phát triển và kiểm thử độc lập](#5-p01--phát-triển-và-kiểm-thử-độc-lập)
6. [P02 — Kết nối các service](#6-p02--kết-nối-các-service)
7. [P03 — Kiểm thử hệ thống](#7-p03--kiểm-thử-hệ-thống)
8. [P04 — Phát hành](#8-p04--phát-hành)
9. [Kết nối BE ↔ FE](#9-kết-nối-be--fe)
10. [Vấn đề đang mở](#10-vấn-đề-đang-mở)
11. [Lệnh chạy kiểm thử backend](#11-lệnh-chạy-kiểm-thử-backend)
12. [Lịch sử cập nhật](#12-lịch-sử-cập-nhật)

---

## 1. Đọc nhanh: dự án đang ở đâu

| Phase | Mục tiêu | Trạng thái | Đã kiểm ở mức | Còn thiếu để đóng gate | Việc tiếp theo |
|---|---|---|---|---|---|
| **P00** Chuẩn bị chung | Contract, fixture, template, 6 skeleton chạy độc lập | `READY_FOR_REVIEW` | Local | N1/N2 ký nhận gói và freeze contract `1.0.0-candidate` | N1/N2 review contract; quyết định có mở `1.1.0` cho F-14…F-16 trước khi freeze |
| **P01** Phát triển độc lập | 6 service có nghiệp vụ thật, test với DB thật + stub đối tác | 61/67 task `LOCAL_VERIFIED`; 6 task bàn giao `PARTIAL` (chờ chữ ký reviewer) | Local DB/broker thật + CI P01 `46403347429` (`8e51b12`) PASS đủ 8/8 job (`contracts`, `platform`, 6/6 service gồm `catalog`, `identity`, `intelligence`) | Chữ ký reviewer từng service; xác nhận ánh xạ CI → task | Review chéo 6 gói (N1 ↔ N2); đóng các mở rộng Social Auth & KYB/KYC |
| **P02** Kết nối thật | Gateway, HTTP, broker giữa 6 service, frontend qua Gateway | `PARTIAL` 12/15 task | Local P02 + CI P02 `46403347336` (`8e51b12`) PASS (non-AI kill-switch + default AI ranking smoke) | P02-01, P02-08, P02-14; chữ ký N1/N2 | Xử lý F-01/F-06/F-07; kiểm E2E thật cho Social Auth & KYB/KYC trên Gateway; review N1/N2 |
| **P03** Kiểm thử hệ thống | E2E, bảo mật, lỗi phụ thuộc, tải, restore, browser | `PARTIAL`; P03-07 `LOCAL_VERIFIED` trên UI hiện tại | Browser Gateway P02 thật + CI P03 `46403347264` & P02 `46403347336` (`8e51b12`); chưa chạy lại toàn bộ gate | Gate trên `main` sạch; chấm nhãn đánh giá AI (`F-55`), chữ ký N1/N2 | Chấm nhãn Tab B (`F-55`), chạy lại `p03_gate.py --scope non-ai` trên `main` sạch, N1/N2 review |
| **P04** Phát hành | Triển khai mới, rollback, bàn giao vận hành | `PARTIAL` (đã triển khai live Plan B1; Gate P04 chưa đóng) | Triển khai live Azure Container Apps (`rg-smarttravel-b1`) + CloudAMQP + Cloudflare Pages (`https://smarttravel-vn.pages.dev`) + ops monitor + CI Deploy B1 `46403336652` (`8e51b12`, 7/7 app + `smoke-verify` PASS) | Bị chặn đóng gate bởi Gate P03; thiếu diễn tập rollback có write mới (P04-05), nghiệm thu stability window (P04-06) và bàn giao ký nhận N1/N2 (P04-07) | Kiểm nhận Gmail SMTP/Google OAuth production (`F-44`), diễn tập rollback, hoàn tất Gate P03 và review N1/N2 |
| **Kết nối BE ↔ FE** | Từng API public/admin qua Gateway | Candidate 178 API: 155 ✅ · 5 🟡 · 0 ❌ · 0 ⚪ · 14 ⏸️ · 4 ➖; Extension ngoài candidate (23 API/nhóm): Social Auth 3 (0 ✅ · 3 🟡), Ranking 9 nhóm (6 ✅ · 3 🟡), Business KYB/KYC, Place Contribute & Moderation 11 nhóm (0 ✅ · 11 🟡) (mục 9) | Bằng chứng lịch sử 161 API + Ranking E2E 13/13 + DB/stub/live Gateway tests Social Auth, KYB/KYC & Moderation + CI P02 `46403347336` (`8e51b12`) | Scanner thật (F-14); contract/CI + N1 review cho representation (F-15); E2E thật cho Social Auth & KYB/KYC; nhãn đánh giá Ranking (F-55) | Kiểm scanner khi có; kiểm E2E Social Auth & KYB/KYC; xử lý F-42, chấm nhãn F-55 và review N1/N2 |

**Tóm tắt một dòng:** trên `main` (`8e51b12`), đã merge đầy đủ PR #8–#18: Recommendation Ranking Hybrid B/C/F/X + OpenMeteo + Admin Labeling Workbench (PR #8), tối ưu độ trễ tải ban đầu & UI Ocean Navy / Liquid Glass (PR #9–#11), đăng nhập mạng xã hội Google/Facebook (PR #12 `0596dc6`), triển khai production **Plan B1** lên Azure Container Apps + CloudAMQP + Cloudflare Pages `https://smarttravel-vn.pages.dev` kèm auto-deploy `.github/workflows/deploy-b1.yml` (PR #13 `7197adc`), bộ giám sát chi phí/vận hành `ops_monitor.py` + Azure Workbook + quy tắc Plan B1 (PR #14 `1b6fc36`), luồng đăng ký `USER`/`BUSINESS` KYB/KYC & Place Contribute (PR #15 `927aafa`), cấu hình Gmail SMTP & Google OAuth production deploy (PR #17 `aa4dd05`), và binary Maven Wrapper 3.3.4 + cache Dockerfile (PR #18 `8e51b12`, **CI P00–P03 PASS** tại `46403347268`/`46403347429`/`46403347336`/`46403347264` + Deploy B1 `46403336652` PASS). Còn thiếu scanner thật (F-14), dữ liệu du lịch có giấy phép (F-20), kiểm nhận email/OAuth tương tác production (F-44), chấm nhãn đánh giá Ranking (F-55), diễn tập rollback và chữ ký reviewer N1/N2; không tự đóng gate hoặc đặt `ACCEPTED`.

**Phân công:** N1 sở hữu Identity, Catalog, Ingestion, platform/Gateway/CI. N2 sở hữu Community, Trip, Intelligence, frontend. Hai người review chéo cho nhau; không tự duyệt phần mình.

---

## 2. Quy ước ghi tiến độ

### 2.1. Trạng thái task

| Trạng thái | Ý nghĩa | Ô đánh dấu |
|---|---|---|
| `NOT_STARTED` | Chưa có code | `[ ]` |
| `IN_PROGRESS` | Đang làm; ghi người làm và nhánh | `[ ]` |
| `BLOCKED` | Bị chặn; ghi chặn bởi gì, ai xử lý, việc vẫn làm được | `[ ]` |
| `PARTIAL` | Đã có một phần tiêu chí; ghi rõ phần thiếu | `[ ]` |
| `DEFERRED` | Tạm hoãn theo quyết định người dùng; ghi ai quyết định và ngày | `[ ]` |
| `N/A` | Không áp dụng; ghi lý do và người quyết định | `[ ]` |
| `LOCAL_VERIFIED` | Đủ tiêu chí trong `plan/`, test PASS ở local | `[x]` |
| `CI_VERIFIED` | Như trên và CI GitHub PASS, có run ID, đúng revision | `[x]` |
| `ACCEPTED` | Owner và reviewer chéo đã xác nhận bằng văn bản | `[x]` |

Trạng thái cấp service/phase: `READY_FOR_INTEGRATION` (qua P01) → `CONNECTED` (qua P02) → `SYSTEM_VERIFIED` (qua P03; phạm vi không AI ghi `P03_NON_AI_VERIFIED`) → `RELEASED` (qua P04). Chỉ ghi khi gate có đủ bằng chứng **và** chữ ký.

### 2.2. Trạng thái kết nối BE ↔ FE (dùng ở mục 9)

| Ký hiệu | Ý nghĩa | Điều kiện |
|---|---|---|
| ✅ Hoàn thiện | FE gọi API qua Gateway và được test FE thật kiểm | Có trong `npm run test:gateway` hoặc `npm run test:browser`, và lần chạy gần nhất PASS (local hoặc CI có run ID) |
| 🟡 Đã nối, chưa kiểm | FE có màn hình gọi API nhưng chưa đủ bằng chứng kiểm thử các nhánh cần thiết | Ghi rõ nhánh đã kiểm và phần còn thiếu; không tính nhánh chưa chạy là PASS |
| ❌ Lỗi | FE gọi hoặc cần gọi nhưng thất bại: test FAIL, API trả sai, contract lệch làm FE không dùng được | Bắt buộc ghi vấn đề `F-xx` |
| ⚪ Chưa thực hiện | BE đã có API, FE chưa có màn hình gọi | Ghi việc cần làm ở `progress_fe.md` |
| ⏸️ Hoãn | Phạm vi đang `DEFERRED` (AI) | Bật lại khi người dùng tiếp tục phần AI |
| ➖ Không áp dụng | API không dành cho FE (ví dụ JWKS) | Ghi lý do |

Khi nối thêm hoặc sửa một API: đổi ký hiệu ở dòng API trong mục 9, cập nhật bảng tổng, cập nhật màn hình tương ứng trong `progress_fe.md`.

### 2.3. Một lần test được tính là PASS khi

- 0 failure, 0 error. Một test fail thì cả suite FAIL.
- **Skip không phải pass.** `mvnw verify` thường sẽ skip suite DB/broker; chỉ tính DB/broker khi chạy `test-local.py` với Docker (mục 11).
- Ghi đủ: lệnh, số run/fail/error/skip, commit SHA, checkout sạch hay dirty, môi trường (Java 21, Docker…). Kết quả trên checkout dirty chỉ đủ cho `LOCAL_VERIFIED` kèm ghi chú "dirty".
- CI phải có run ID. Test flaky không được chạy lại tới khi pass rồi ghi PASS.
- Không suy trạng thái từ: PR đã merge, số endpoint, README, lời dev khác chưa có bằng chứng.

### 2.4. Cách cập nhật progress

1. Sửa dòng task trong phase tương ứng theo mẫu:
   `- [x] P0x-yy: <nội dung> — **TRẠNG_THÁI** · Bằng chứng: <test/lệnh, số liệu, SHA> · Next: <việc tiếp theo>`
2. Cập nhật bảng mục 1 nếu trạng thái phase đổi; cập nhật mục 9 khi kết nối BE ↔ FE đổi; cập nhật mục 10 nếu có vấn đề mới hoặc vừa đóng.
3. Thêm một dòng lên đầu mục "Lịch sử cập nhật" và sửa dòng **Cập nhật** ở đầu file (ngày giờ GMT+7). Việc của frontend ghi ở `progress_fe.md`.
4. Commit riêng: `docs(progress): <tóm tắt>`; không gộp với commit code. PR đổi chức năng phải cập nhật file này trong cùng PR.
5. Không ghi password, token, key, connection string có credential, email/PII thật.
6. Agent không tự đặt `ACCEPTED`, không đóng gate, không ký thay N1/N2.

---

## 3. Bản đồ hệ thống và luồng hoạt động

### 3.1. Service

| Service | Cổng | Lưu trữ | Trách nhiệm |
|---|---|---|---|
| API Gateway | 8080 (local P02: 58080) | — | Cổng duy nhất cho client. Route `/api/<service>/**`, kiểm JWT + audience, chặn `/internal/**` và `actuator`, đổi token người dùng lấy token ngắn hạn cho đúng service đích, CORS. Tắt route AI khi `AI_ENABLED=false` |
| Identity | 8101 | PostgreSQL | Đăng ký (`USER` / `BUSINESS` KYB/KYC, `V9`), xác minh email (Mailpit local / Gmail SMTP thật), login, Social Auth Google & Facebook (`V8`), refresh xoay vòng, logout, đặt lại mật khẩu; hồ sơ; preferences + consent; RBAC; thông báo; yêu cầu xóa dữ liệu; JWKS |
| Catalog | 8102 | PostgreSQL + PostGIS | Nguồn chuẩn địa điểm, địa lý, destination, category/tag/amenity, offering, giờ mở cửa, giá, media (filesystem hoặc Cloudinary CDN), doanh nghiệp/claim, đóng góp địa điểm & duyệt bài (`V10`). Giữ bản chiếu rating từ Community |
| Community | 8103 | MongoDB replica set | Review + kiểm duyệt + report, rating summary (bản gốc), favorite, collection, đóng góp dữ liệu |
| Trip | 8104 | PostgreSQL | Chuyến đi, chặng, ngày, item, sắp xếp, di chuyển (`V8` auto travel-legs), ước tính tuyến, snapshot địa điểm |
| Ingestion | 8105 | PostgreSQL | Nguồn dữ liệu + license, import job, chuẩn hóa, chống trùng, ghép địa điểm, gửi lệnh sang Catalog |
| Intelligence | 8106 | PostgreSQL + pgvector | Lịch sử tương tác, đặc trưng, Recommendation Ranking Hybrid 2 tầng (Basic/Content/Item-CF/Context + OpenMeteo), Governance/Eval/Tuning/Human Labeling Workbench (`V1–V12`), xác nhận xóa dữ liệu. Đã mở lại trên PR #8 (`af09490`, CI P01/P02 PASS đến `8e51b12`); chưa `QUALITY_VALIDATED` (`F-55`) |
| Hạ tầng | Local: RabbitMQ 5672 (P02: 55672), Mailpit 1025/8025 · Cloud Plan B1: Azure ACA (`rg-smarttravel-b1`), CloudAMQP, Cloudflare Pages (`https://smarttravel-vn.pages.dev`), 5 Neon DB, MongoDB Atlas, Cloudinary, Gmail SMTP | — | Broker event, hộp thư sandbox/SMTP, hosting scale-to-zero, giám sát chi phí (`ops_monitor.py`, Workbook) |

Mỗi service có database và tài khoản riêng; không service nào đọc DB của service khác. Dữ liệu chéo đi qua HTTP nội bộ `/internal/v1/**` hoặc event. Contract chuẩn: `backend/contracts/` (184 HTTP operation, 23 event/command, 1 additive extension `trip-planner.openapi.json`, phiên bản `1.0.0-candidate`).

### 3.2. Luồng chính

| Mã | Luồng | Input → Xử lý → Output | Chức năng | Trạng thái |
|---|---|---|---|---|
| FLOW-01 | Đăng nhập và đi qua Gateway | Email/mật khẩu → Identity cấp access + refresh token → mỗi request Gateway đổi token qua `/internal/v1/security/exchange` → service đích kiểm phiên còn sống → trả dữ liệu | F01 | CI PASS |
| FLOW-02 | Lưu sở thích | `PUT /me/preferences` (category UUID, phong cách, ngân sách, consent) + `If-Match` → Identity kiểm category với Catalog → lưu + outbox → event `identity.preferences.changed.v1` | F01, F05 | CI P01 `46403347429` PASS cả Identity và Intelligence (`8e51b12`) |
| FLOW-03 | Tìm kiếm địa điểm | `GET /places?q&lat&lon&radiusM&categoryId&minPrice&maxPrice&minRating&cursor` → tên/địa chỉ bỏ dấu + alias + PostGIS → trang kết quả, cursor ổn định | F02–F04 | Local V9: `CatalogDatabaseTests` 20/0/0/0 và browser map 8/0/0/0; CI revision mới chưa chạy |
| FLOW-04 | Review → rating | Tạo review (`PENDING`) → admin duyệt → Community cập nhật rating + outbox → `community.rating-summary.changed.v1` → Catalog lưu bản chiếu nếu version mới hơn | F06 | CI PASS |
| FLOW-05 | Favorite và collection | `PUT/DELETE /me/favorites/{place}`; collection public/private, item, sắp xếp → Community kiểm địa điểm qua Catalog → event `community.favorite.changed.v1` | F07 | CI PASS |
| FLOW-06 | Lập chuyến đi | Tạo trip → chặng/ngày → thêm item (Catalog kiểm + lưu snapshot) → sắp xếp với `If-Match` → di chuyển, ước tính tuyến → `trip.item.added.v1` | F09, F10 | CI PASS |
| FLOW-07 | Đóng góp dữ liệu | User gửi đóng góp → admin duyệt → `community.contribution.apply-requested.v1` → Catalog áp dụng → `catalog.contribution.applied/rejected.v1` → Community `APPLIED`/`APPLY_FAILED` | F02, F11 | CI PASS (Identity chưa nhận thông báo, F-01) |
| FLOW-08 | Doanh nghiệp | Tạo doanh nghiệp → xác minh → claim địa điểm → admin duyệt → `catalog.business-claim.reviewed.v1` → gửi yêu cầu sửa field | F03, F11 | CI PASS |
| FLOW-09 | Nhập dữ liệu nguồn | Admin tạo import job → fetch/chuẩn hóa/hash/ghép → `ingestion.place.upsert-requested.v1` (UUID cố định) → Catalog → `catalog.place-import.applied/rejected.v1` → checkpoint tiến khi đủ ack | F11 | CI PASS |
| FLOW-10 | Ẩn địa điểm | Admin đổi status → `catalog.place.visibility-changed.v1` → Community/Trip/Intelligence ẩn hoặc đánh dấu không khả dụng | F02, F09 | CI PASS |
| FLOW-11 | Xóa dữ liệu người dùng | `POST /me/deletion-requests` → `identity.user.deletion-requested.v1` → các service xóa/ẩn danh → `domain.user-data-deleted.v1` → Identity hoàn tất khi đủ 6 ack | F01 | CI PASS |
| FLOW-12 | Dữ liệu đầu vào cho Intelligence | Đăng ký nhận event → lấy snapshot (địa điểm, preferences, rating, lịch sử trip) kèm watermark → áp event mới hơn → chống trùng theo `event_id` | F05, F08 | CI P01 `45350347078` PASS (`af09490`) |
| FLOW-13 | Recommendation | `POST /recommendations/rank` (Hybrid B/C/F/X + OpenMeteo + Catalog `validateBatch`) & `POST /recommendations` → Top N + giải thích, impressions/feedback | F05 | PARTIAL — CI P01/P02 PASS (`45350347078`, `45350347056`), còn chấm nhãn `F-55` |
| FLOW-14 | Ghi tương tác | Client: `POST /recommendations/impressions|feedback` (đã nối `/goi-y`), `POST /interactions/batch` (contract v1). Favorite/review/trip đi bằng event từ server | F08 | PARTIAL — Ranking telemetry CI/local PASS; `interactions/batch` v1 còn `F-25` |

Ngoài phạm vi (không có trong contract): gợi ý "tương tự/xu hướng", tự sinh lịch trình tối ưu tuyến, đặt phòng, thanh toán, chat.

### 3.3. Điểm hay hiểu sai

1. **URL qua Gateway có hai lần `api`:** `/api/catalog/api/v1/places`. Gateway bỏ `/api/catalog` rồi chuyển tiếp. Mọi `/api/*/internal/**` luôn bị chặn.
2. **Logout hoặc khóa user có hiệu lực ngay.** Service kiểm phiên với Identity ở mỗi request; Identity sập thì service từ chối, không cho qua.
3. **API trả 2xx chưa có nghĩa service khác đã cập nhật.** Event đi qua outbox → RabbitMQ → inbox. UI phải hiện trạng thái chờ: đóng góp ở `APPLYING`, import chưa `SUCCEEDED`, yêu cầu xóa chưa xong khi chưa đủ ack.
4. **Ghi dữ liệu cần `If-Match` (version) và `Idempotency-Key`.** Hai người sửa cùng version thì một người nhận 409. Gửi lại cùng key trả kết quả cũ, không tạo trùng.
5. **Rating có hai bản:** Community giữ bản gốc, Catalog giữ bản chiếu để lọc `minRating`. Bản chiếu chỉ nhận version mới hơn nên event đến trễ không làm rating lùi. 0 review thì rating là `NULL`.
6. **Trip lưu snapshot địa điểm.** Catalog sập vẫn đọc được trip. Địa điểm bị ẩn thì item bị đánh dấu không khả dụng, không bị xóa.
7. **Ước tính tuyến không bịa thời gian.** Provider bản đồ chưa nối thật; khi lỗi, hệ thống trả khoảng cách đường chim bay **có nhãn fallback** và không có thời gian.
8. **Giá `NULL` khác `0`:** `NULL` là chưa biết giá, `0` là miễn phí.
9. **Ingestion không ghi thẳng vào Catalog.** Catalog quyết định áp dụng hay từ chối; import lại không tạo địa điểm trùng.
10. **Cờ bật/tắt AI:** FE hiện **bật mặc định** (`VITE_AI_ENABLED !== 'false'`); đặt `VITE_AI_ENABLED=false` để chạy chế độ không-AI (0 request `/api/intelligence`). Ở Gateway, route AI trả `503 FEATURE_DEFERRED` khi `AI_ENABLED=false` và mở khi `AI_ENABLED=true`.
11. **ID luôn là UUID.** Event luôn có envelope: `event_id`, `event_type`, `schema_version`, `aggregate_*`, `occurred_at`, `producer`, `correlation_id`, `causation_id`, `traceparent`, `payload`. Consumer không ACK event có version chưa hỗ trợ; event đó vào DLQ.

---

## 4. P00 — Chuẩn bị chung

Yêu cầu: `plan/phases/P00-scope-architecture.md` · Trạng thái phase: **`READY_FOR_REVIEW`**

- [x] P00-01: Ánh xạ 11 nhóm chức năng / 42 bảng nguồn vào 6 service; Community dùng MongoDB — **LOCAL_VERIFIED** · Bằng chứng: `plan/P00-POLICIES.md`, `plan/database/community-mongodb.md`.
- [x] P00-02: Phân công N1/N2, review chéo, quyền sở hữu thư mục — **LOCAL_VERIFIED** · Bằng chứng: người dùng xác nhận 08/10/2026.
- [ ] P00-03: OpenAPI 184 operation + 1 additive extension, validator PASS — **PARTIAL** · Bằng chứng: `python backend/platform/validate_contracts.py` PASS trên `8e51b12` (`184 HTTP / 23 event / 1 additive`, SHA-256 manifest khớp) · Thiếu: N1/N2 duyệt và freeze `1.0.0-candidate` (F-05) · Next: quyết định có mở `1.1.0` cho F-14…F-16 và các extension trước khi freeze.
- [ ] P00-04: 23 event/command schema + registry producer/consumer — **PARTIAL** · Thiếu: freeze; registry còn 3 message Identity không nhận (F-01).
- [x] P00-05: Fixture chung, negative case, bộ sinh dữ liệu tổng hợp 83.000 bản ghi (checksum khớp hai lần) — **LOCAL_VERIFIED**.
- [x] P00-06: 6 skeleton chạy độc lập trên DB riêng; stub HTTP cho 183 operation; JWKS; event harness — **LOCAL_VERIFIED**.
- [x] P00-07: Java 21 / Spring Boot 3.5.13, image non-root, health, log correlation, CI template — **LOCAL_VERIFIED** · CI P00 PASS run 39540804336.
- [x] P00-08: Chốt frontend, triển khai mới, Basic trước ML, baseline SLO/RPO/RTO/retention — **LOCAL_VERIFIED** · Bằng chứng: `plan/P00-DECISIONS.md`.
- [ ] P00-09: Bàn giao gói cho 6 owner cùng revision — **PARTIAL** · Thiếu: N1/N2 xác nhận nhận gói.
- [x] P00-RC-PLAN: Phân tích và lập master plan Unified Modular Recommendation (chỉ tài liệu) — **LOCAL_VERIFIED** · Người làm: Codex, nhánh `docs/intelligence-modular-recommendation-plan` · Bằng chứng: Python stdlib, 11 nhóm kiểm tra tĩnh / 0 lỗi / 0 bỏ qua: [13 file](docs/recommendation/00-readme.md), 33 JSON, 171 link nội bộ, 60 task đủ 15 trường, DAG không vòng, tổng 115 ngày-người, phép tính 5 ví dụ khớp; baseline `89eb8cb`, commit `0df6399`, Python 3.14/Windows, không dùng Java/DB/broker vì chỉ tài liệu. 10 Mermaid đã rà văn bản, chưa render (không có CLI/package sẵn); không chạy test nghiệp vụ/CI, không đóng gate. Next: N2/N1 review contract/purpose và RC-G1-01/02 trước code; AI và trạng thái kết nối giữ nguyên.
- [ ] **Gate P00** — **PARTIAL** · Thiếu: chữ ký N1/N2 và freeze contract. Ghi chú: P01–P03 đã chạy trước khi gate P00 đóng (F-05).

---

## 5. P01 — Phát triển và kiểm thử độc lập

Yêu cầu: `plan/phases/P01-services/*.md` · Trạng thái phase: **`PARTIAL`** (người dùng chấp nhận 11/10/2026; chưa có chữ ký reviewer).

**Bằng chứng chung cho các task `LOCAL_VERIFIED` dưới đây:**
- Local 14/10/2026, suite DB/broker disposable thật (`test-local.py`, Identity thêm `--transport --isolated-source`), 0 failure/error/skip: Identity 60, Catalog 26, Community 30, Trip 40, Ingestion 38, Intelligence 35 test.
- Local 20/10/2026 (dirty, phạm vi P03): Identity 61, Catalog 28, Community 30, Trip 41, Ingestion 38, Gateway 18 test với dependency thật.
- CI 21/10/2026 trên cây file của `main` `c1e8e29`: run 39540804296 PASS cho Identity, Catalog, Community, Trip, Ingestion (DB/provider/broker/image), contracts, platform. Intelligence không chạy trong CI vì AI DEFERRED.
- Các task có run CI trên là ứng viên `CI_VERIFIED`; cần owner xác nhận ánh xạ test → task trước khi nâng.

Mã task: ID = Identity, CA = Catalog, CO = Community, TR = Trip, IG = Ingestion, IN = Intelligence.

### 5.1. M1 — Database và runtime

- [x] M1 chung: baseline Flyway/Mongo, compose P01, image 6/6, CI matrix, runbook; sửa checksum CRLF/LF Community — **LOCAL_VERIFIED** · PR #5.
- [x] P01-ID-01: Migration V1–V9 (gồm `V8__social_accounts.sql`, `V9__business_kyc_profiles.sql`), role, seed tài khoản test — **LOCAL_VERIFIED** · CI P01 `service (identity)` PASS `46403347429` (`8e51b12`).
- [x] P01-ID-02: JWT RS256/JWKS, xoay khóa, chặn secret, health, image — **LOCAL_VERIFIED** · `IssuerKeysTests`, `JwksIntegrationTests`.
- [x] P01-CA-01: PostGIS, migration V1–V10 (24 bảng domain + 4 kỹ thuật, `V9__place_address_search.sql`, `V10__place_contributions_and_moderation.sql`), seed taxonomy/địa lý, index GiST/GIN — **LOCAL_VERIFIED** · V2, V4; CI P01 `service (catalog)` PASS `46403347429` (`8e51b12`).
- [x] P01-CA-02: Security, config, health, image — **LOCAL_VERIFIED** · `SecurityConfigurationTests`, `JwksIntegrationTests`.
- [x] P01-CO-01: Migration Mongo V1–V3 (16 collection), unique index, validator — **LOCAL_VERIFIED** · `MongoStorageConfigurationTests`.
- [x] P01-CO-02: App, security, health, image, consumer harness — **LOCAL_VERIFIED**.
- [x] P01-TR-01: Migration V1–V8 (gồm `V8__automatic_day_travel_legs.sql`), FK cùng trip, unique deferrable — **LOCAL_VERIFIED** · CI P01 `service (trip)` PASS `46403347429` (`8e51b12`).
- [x] P01-TR-02: Service, security, health, image, stub — **LOCAL_VERIFIED** · `RuntimeGuardTests`, `LiveSessionValidatorTests`.
- [x] P01-IG-01: Migration V1–V8, unique hash/link/command, một job active mỗi nguồn — **LOCAL_VERIFIED**.
- [x] P01-IG-02: Workers, security, secret dạng `env:NAME` — **LOCAL_VERIFIED** · `credentialBearingSourceUriCannotPersistSecrets`.
- [x] P01-IN-01: Migration V1–V12 (bảng Basic + ML + embedding + Recommendation Ranking Engine + Human Labeling Workflow) — **LOCAL_VERIFIED** · CI P01 `service (intelligence)` PASS `45350347078` (`af09490`, Flyway V1–V12 + non-root image smoke).
- [x] P01-IN-02: Workers, security, lưu artifact model trên volume — **LOCAL_VERIFIED** · `RuntimeGuardTests`.

### 5.2. M2 — Nghiệp vụ

- [x] P01-ID-03: Đăng ký/xác minh/login/logout/refresh/đặt lại/đổi mật khẩu, rate limit — **LOCAL_VERIFIED** (dirty) · `python backend/services/identity-service/test-local.py --transport --isolated-source`: 64/0/0/0 (run/failed/errors/skipped), riêng AuthDatabaseTests 38; Java 21.0.11, PostgreSQL/RabbitMQ Docker thật, SMTP mock trong DB suite. Chạy tại `857faf6` dirty; source lưu ở `2f21c75`. Browser SMTP thật qua Mailpit: mục 9/O. Gmail thật còn chờ cấu hình tài khoản gửi (F-44).
- [ ] P02-ID-AUTH-01: Hoàn thiện đăng ký/xác minh/gửi lại mã/đăng nhập — **PARTIAL** · Người làm: Codex · Nhánh cũ `fix/identity-registration-verification` (`2f21c75`) và PR #17 (`aa4dd05`, `feature/gmail-oauth-smtp-deploy`) · Đã sửa và kiểm: mã hết hạn/thay thế, cooldown/rate limit, lỗi login pending, chuyển bước FE; bổ sung `backend/platform/configure_gmail.py` (`test_configure_gmail.py` **4/0/0/0** PASS trên `8e51b12`), nối biến/secret Gmail SMTP & `VITE_EMAIL_VERIFICATION_REQUIRED` vào `.github/workflows/deploy-b1.yml` và `AccountPanel.tsx`; CI P00–P03 PASS trên `aa4dd05` (`46394851900`/`46394851800`/`46394851710`/`46394851872`) và `8e51b12`. Còn thiếu: xác nhận gửi/nhận email thật end-to-end trên production và review N1/N2 (`F-44`). Next: kiểm nhận luồng email thật trên production và review N1/N2.
- [x] P01-ID-04: Hồ sơ, preferences, consent, admin user/status/role, API batch nội bộ — **LOCAL_VERIFIED** · `PreferencePatchTests`, `CategoryClientTests`.
- [x] P01-ID-05: Hộp thư thông báo, gửi email có retry; yêu cầu xóa và thu ack — **LOCAL_VERIFIED** · `deletionRevokesAndTombstonesAtomicallyButRequiresAllSixAcknowledgements`.
- [x] P01-CA-03: Phân cấp địa lý (chống vòng), taxonomy, vòng đời địa điểm + lịch sử — **LOCAL_VERIFIED** · `hierarchyCycleEffectiveOverlapAndEventPublishScheduleAreRejected`.
- [x] P01-CA-04: Tìm tiếng Việt/alias, lọc, cursor ổn định, khoảng cách mét, lọc rating — **LOCAL_VERIFIED** · `cursorRejectsTamperingAndChangedFiltersAndPagesWithoutDuplicates`. Bổ sung 03/11/2026: migration V9 đưa tên + địa chỉ vào chỉ mục bỏ dấu, đồng bộ khi tạo/sửa; runtime POST/PATCH cho phép `address` theo OpenAPI. `CatalogDatabaseTests` 20/0/0/0 gồm `placeAddressSearchNormalizesAccentsAndTracksAddressUpdates`; Java 21, PostGIS Docker thật, HEAD `ca83db7`, dirty. Browser map qua Gateway 8/0/0/0 xác nhận lưu/đọc lại và tìm địa chỉ không dấu. Toàn suite không PASS: F-43. Hiệu năng alias: F-04.
- [x] P01-CA-05: Giờ mở cửa nhiều ca/qua đêm/ngày lễ; giá NULL/0; media cách ly; bằng chứng claim riêng tư — **LOCAL_VERIFIED** · `openingOvernight24HoursHolidayAndRejectedLongShiftRollback`.
- [x] P01-CA-06: Offering SERVICE/TOUR/EVENT/ACTIVITY/EXPERIENCE; tiện ích — **LOCAL_VERIFIED**. Seed thiếu `homestay`: F-03.
- [x] P01-CA-07: Doanh nghiệp, thành viên, xác minh, claim, yêu cầu sửa, field được bảo vệ — **LOCAL_VERIFIED** · `businessRequiresVerifiedMembershipAndConflictPreservesPlace`.
- [x] P01-CO-03: Review CRUD, media, report, kiểm duyệt; sửa review đã duyệt về `PENDING` — **LOCAL_VERIFIED** · `approvedEditHideRestoreDeleteReconcilesSummaryAndCrossUserFails`.
- [x] P01-CO-04: Review + rating + outbox cùng transaction; favorite idempotent — **LOCAL_VERIFIED** · `concurrentApprovedReviewsReconcileWithoutLostCount`.
- [x] P01-CO-05: Collection public/private, item, ghi chú, sắp xếp — **LOCAL_VERIFIED** · `concurrentCollectionReorderHasOneWinner`.
- [x] P01-CO-06: Đóng góp: thêm/sửa/rút/duyệt → `APPLYING` → `APPLIED`/`APPLY_FAILED` — **LOCAL_VERIFIED** · `contributionMissingAckStaysApplyingAndRejectedAckIsIdempotent`.
- [x] P01-TR-03: Trip/chặng/ngày CRUD, chủ sở hữu, ngày/múi giờ, khóa version, xóa mềm — **LOCAL_VERIFIED** · `ownerPreconditionCrossTripAndDateBoundariesAreEnforced`.
- [x] P01-TR-04: Thêm địa điểm qua Catalog, snapshot, sắp xếp, chi phí/ngân sách — **LOCAL_VERIFIED** · `concurrentReorderHasOneWinnerAndRetainsAllItems`.
- [x] P01-TR-05: Di chuyển, cache tuyến, fallback có nhãn, làm mới snapshot — **LOCAL_VERIFIED** · `routingFailureHasStraightLineLabelAndNoInventedDuration`.
- [x] P01-TR-06: Ghi nguồn gốc recommendation; địa điểm ẩn chỉ đánh dấu không khả dụng — **LOCAL_VERIFIED** · `recommendationAttributionIsPersistedAndEmittedOnce`.
- [x] P01-IG-03: Đăng ký nguồn, license, policy, job; không lưu raw khi `allow_storage=false` — **LOCAL_VERIFIED** · `policiesSourceLocksQuotaAndCancellationPreventUnsafeProcessing`.
- [x] P01-IG-04: Fetch, cursor, hash, chuẩn hóa, cách ly dòng lỗi — **LOCAL_VERIFIED** · `invalidRowsRemainQuarantinedAndPartialDoesNotAdvanceCheckpoint`.
- [x] P01-IG-05: Ghép theo source link trước, ứng viên, `NEEDS_REVIEW` — **LOCAL_VERIFIED** · `conflictsRequireReviewAndNeverUpdateLinkBeforeApplied`.
- [x] P01-IG-06: Command UUID cố định, version, retry; checkpoint chỉ tiến khi đủ ack — **LOCAL_VERIFIED** · `duplicateInputStableRetryAndDelayedAckNeverAdvanceCheckpoint`.
- [x] P01-IN-03: Ghi tương tác client/server, chống trùng, rate, retention, consent — **LOCAL_VERIFIED** · `clientDedupConsentRevokeTombstoneAndServerAttribution`. P03: DEFERRED.
- [x] P01-IN-04: Đặc trưng có version, dựng lại từ snapshot, lọc cứng, cold-start — **LOCAL_VERIFIED** · `SnapshotRebuildTests`. P03: DEFERRED.
- [x] P01-IN-05: Dataset có version/checksum/license/consent — **LOCAL_VERIFIED**. P03: DEFERRED.
- [x] P01-IN-06: Training, artifact, validate, kích hoạt/rollback model, deadline + fallback — **LOCAL_VERIFIED** · `immutableDatasetTrainingReproducibilityValidationActivationRollback`. P03: DEFERRED.
- [x] P01-IN-07: Thu hồi nguồn/xóa dữ liệu ảnh hưởng model; quality gate không tự bật production — **LOCAL_VERIFIED**. P03: DEFERRED.

### 5.3. M3 — Adapter và event

- [x] P01-ID-06: Category client, outbox 4 event, consumer thông báo/ack xóa/cập nhật category — **LOCAL_VERIFIED** · `BrokerDatabaseTests` (6). Thiếu 3 consumer theo registry: F-01.
- [x] P01-ID-07: Contract provider JWKS/claims/batch/event; cấu hình stub không lọt production — **LOCAL_VERIFIED** · `all25FrozenOperationsHaveRealHttpProviderResponses`.
- [x] P01-CA-08: Consumer rating có version; handler import/đóng góp idempotent; ghi + lịch sử + inbox/outbox cùng transaction — **LOCAL_VERIFIED** · `dependencyFailureRollsBackCommandInboxAndResult`.
- [x] P01-CA-09: Phát event địa điểm/visibility/destination/category/claim; snapshot API — **LOCAL_VERIFIED** · Bằng chứng: `BrokerDatabaseTests` (5) và CI P01 `service (catalog)` PASS liên tục trên `main` (`45350347078` trên `af09490`, `46392643117` trên `927aafa`, `46403347429` trên `8e51b12`, chạy thật `CatalogProviderTests` + `BrokerDatabaseTests` với PostGIS/RabbitMQ Docker). Lỗi `F-43` ngày 03/11/2026 chỉ xảy ra trên checkout dirty `ca83db7` khi schema event đang sửa dở và không tồn tại trên `main` (`catalog.place.upserted.v1.schema.json` khớp `CatalogRepository.emit`, `validate_contracts.py` PASS 184/23). Next: mở rộng trường event (nếu chọn) theo `F-15` và review N2.
- [x] P01-CO-07: Client Catalog validate/batch; đóng quyền ghi khi không xác minh được địa điểm — **LOCAL_VERIFIED** · `CatalogClientTests`.
- [x] P01-CO-08: Phát review/favorite/rating/contribution; nhận kết quả apply/visibility/xóa — **LOCAL_VERIFIED** · `BrokerDatabaseTests` (5).
- [x] P01-TR-07: Adapter Catalog/routing; phát `trip.changed`, `trip.item.added`; nhận visibility/xóa — **LOCAL_VERIFIED** · `BrokerDatabaseTests` (12).
- [x] P01-TR-08: Snapshot version, outbox/inbox/retry, cache-control riêng tư, thêm item idempotent — **LOCAL_VERIFIED** · `crashAfterPublishBeforeCommitRedeliversSameEventId`.
- [x] P01-IG-07: Phát upsert-requested/source-policy; xử lý kết quả Catalog qua inbox — **LOCAL_VERIFIED** · `BrokerDatabaseTests` (12).
- [x] P01-IG-08: Client ứng viên, harness broker trùng/trễ/crash, API policy cho provider — **LOCAL_VERIFIED** · `allFrozenAdminAndInternalProviderOperationsUseRealRows`.
- [x] P01-IN-08: Client/handler/outbox/inbox; phát `model.deployed`; ack xóa — **LOCAL_VERIFIED** · `BrokerDatabaseTests` (4).
- [x] P01-IN-09: Contract recommendation; đổi schema; thu hồi — **LOCAL_VERIFIED** · `versionsIndependentInboxAndUnsupportedSchema`.

### 5.4. M4 — Kiểm thử lỗi, tranh chấp và bàn giao

- [x] P01-ID-08: Email trùng; token đã dùng/hết hạn/dùng lại; refresh đồng thời; JWT hết hạn/sai audience — **LOCAL_VERIFIED**.
- [x] P01-ID-09: USER không lên ADMIN; category timeout; thông báo trùng; thiếu ack không hoàn tất; consent mặc định false — **LOCAL_VERIFIED** · `timeoutNeverApprovesUnverifiedSelection`.
- [x] P01-CA-10: Địa lý/tìm kiếm/phân trang/giá/qua đêm/24h/ngày lễ/vòng/claim sai — **LOCAL_VERIFIED**.
- [x] P01-CA-11: Hai update cùng version chỉ một commit; import trùng; field bảo vệ; rating không lùi — **LOCAL_VERIFIED** · `concurrentVersionAllowsOneCommit`.
- [x] P01-CO-09: Duyệt/sửa/ẩn/xóa/khôi phục làm rating đúng, không đếm đôi — **LOCAL_VERIFIED**.
- [x] P01-CO-10: Chặn truy cập chéo user, collection riêng tư, UGC chưa duyệt — **LOCAL_VERIFIED** · `deletionFencePreventsNewCollectionAndReviewAfterDeletionAcknowledges`.
- [x] P01-TR-09: Không gắn item của trip khác; ngày ngoài khoảng; sắp xếp đồng thời 409 — **LOCAL_VERIFIED**.
- [x] P01-TR-10: Catalog sập vẫn đọc snapshot; timeout không bịa thời gian — **LOCAL_VERIFIED** · `catalogCurrencyRejectionRollsBackAndRoutingTimeoutFallsBackWithinBound`.
- [x] P01-IG-09: Chạy lại giữ số liệu/UUID; thiếu ack không `SUCCEEDED` — **LOCAL_VERIFIED** · `paginationReplayAndDeletionAnonymizationKeepProvenance`.
- [x] P01-IG-10: `PARTIAL`, retry, thu hồi license, xung đột field bảo vệ — **LOCAL_VERIFIED**.
- [x] P01-IN-10: Golden test chấm điểm/lọc/cold-start/consent/visibility — **LOCAL_VERIFIED**. P03: DEFERRED.
- [x] P01-IN-11: Không đếm đôi, dataset bị cấm, checksum, kích hoạt đồng thời, tái lập — **LOCAL_VERIFIED**. P03: DEFERRED.
- [ ] P01-ID-10 / CA-12 / CO-11 / TR-11 / IG-11 / IN-12: Bàn giao image, migration, API, event, báo cáo test, runbook của 6 service — **PARTIAL** · Đã có README + runbook từng service, image, số test · Thiếu: chữ ký reviewer (N2 cho ID/CA/IG, N1 cho CO/TR/IN). README Ingestion ghi "18 operations" nhưng contract có 17.

### 5.5. Gateway

- [x] Gateway route, security, đổi token — **LOCAL_VERIFIED** · 18 test (20/10); CI PASS trong run 39540804296.
- [ ] Review platform — **NOT_STARTED**.
- Frontend P01 (API client, refresh xoay vòng): xem `progress_fe.md`.
- [ ] **Gate P01** (6/6 `READY_FOR_INTEGRATION` có chữ ký) — **PARTIAL** · CI P01 `46403347429` trên `main` `8e51b12` PASS đủ 6/6 service (`catalog`, `identity`, `community`, `trip`, `ingestion`, `intelligence`) + `contracts` + `platform` · Thiếu: xác nhận ánh xạ CI → task và chữ ký reviewer N1/N2 cho 6 gói.

---

## 6. P02 — Kết nối các service

- [x] Chuyển dữ liệu P02 local sang Neon/Atlas — **LOCAL_VERIFIED** (dirty) · Codex · Nhánh `chore/cloud-import-local-data`, checkout `092e293` · Đã sao lưu nguồn/đích trước nhập bằng `pg_dump`/`mongodump`; giữ DB nguồn, nhập năm schema nghiệp vụ bằng `pg_restore` và Community bằng `mongorestore`, không ghi đè collection đích có sẵn. Đối chiếu SHA256 toàn bộ dòng: Identity 22 bảng/7.198 dòng, Catalog 31/3.245, Trip 15/2.625, Ingestion 13/811, Intelligence 19/7.707; tổng 100 bảng/21.586 dòng tại thời điểm chuyển. Community: 19 collection/1.701 document, đối chiếu trực tiếp BSON, validator/index khớp. Sequence khớp; 217 index và 404 constraint nghiệp vụ khớp (loại riêng bản ghi NOT NULL mới trong catalog PostgreSQL 18). Đã giữ lịch sử Flyway 7/9/8/8/10 revision và quyền runtime/migrator riêng từng PostgreSQL. Môi trường: PostgreSQL local 16 → Neon 18.6, MongoDB local 8 → Atlas, Docker, runtime Java 21.0.13, dependency thật.
  - Runtime lúc chuyển dữ liệu `smarttravel-shared-cloud`: dùng đúng image ID của bộ P02 đang có; sáu service + Gateway healthy, database đổi sang cloud; khóa ký và volume tệp hiện có được giữ và sao lưu. `.env.cloud` được tạo cục bộ ở bước này, sau đó hợp nhất vào `.env` và lưu bản cũ riêng tại P04-CS-10; không commit credential. Kiểm API qua Gateway (`smoke.py`): lần đầu 6/1/0/0 (run/failed/errors/skipped), Catalog 504; sau đổi timeout Gateway riêng runtime cloud từ 2 s lên 15 s, lần kiểm sau 6/0/0/0: login, hồ sơ, địa điểm, lịch trình, yêu thích, bộ sưu tập đều 200 (địa điểm 8,66 s). Không coi lần đầu là PASS; F-38 chưa đóng. Bộ đối chiếu MongoDB ban đầu FAIL vì EJSON từ shell làm mất phân biệt kiểu số; đọc trực tiếp BSON xác nhận khớp, không sửa dữ liệu để khớp phép kiểm.
  - Đã thay runtime tạm bằng cloud Compose chuẩn build từ source tại P04-CS-10. Next: kiểm máy dev thứ hai và đủ luồng nghiệp vụ (F-39), object storage dùng chung (F-06). Chưa chạy browser FE trên cloud, chưa có CI/run ID hoặc chữ ký; không nâng trạng thái API FE, phase hay gate.

P02 Bộ sưu tập: FE chọn tỉnh/thành từ `GET /geographic-units`, tìm `GET /places?geographicUnitId=…` và đếm đủ phân trang; chưa chạy lại Gateway/DB thật cho thay đổi này nên giữ nguyên ký hiệu kết nối và gate. Chi tiết kiểm tra frontend tại [progress_fe.md](progress_fe.md#6-p02--gọi-gateway-thật).

Yêu cầu: `plan/phases/P02-service-integration.md` · Trạng thái phase: **`PARTIAL`** 12/15 task; P02-09 kiểm lại local ngày 30/10/2026.

**Bằng chứng chung:** local connected 11/10/2026 (checkout dirty) bằng `p02.py smoke`, `p02_faults.py`, `p02_transport_test.py`, `p02_import_ack_test.py`, `p02_privacy_test.py`. CI `connected` PASS run 39540804333 (21/10/2026, 8m35s): 11 nhóm E2E không AI, 8 nhóm resilience, import ack/retry, frontend qua Gateway thật, 8 case browser, monitor `alarms=[]`. Task có phần AI chỉ có bằng chứng local.

- [x] P02-00: Đối chiếu revision/checksum/migration/test 6 gói — **LOCAL_VERIFIED** · `p02.py manifest`.
- [ ] P02-01: Môi trường tích hợp (DB, broker ACL/DLQ, object storage, secrets, tracing) — **PARTIAL** · Đã có: 6 DB, RabbitMQ ACL/DLQ, secrets bị ignore, monitor/dashboard · Thiếu: object storage (đang dùng Docker volume), distributed tracing (F-06).
- [x] P02-02: Token Identity đi qua 6 service; phiên bị thu hồi bị chặn — **LOCAL_VERIFIED** · `realSignedTokenExchangesAcrossSixServicesAndRevocationFailsClosed` · CI PASS.
- [x] P02-03: Catalog cung cấp dữ liệu cho Identity/Community/Trip/Intelligence — **LOCAL_VERIFIED** · CI PASS (phần không AI).
- [x] P02-04: Community ↔ Catalog: rating, visibility, đóng góp — **LOCAL_VERIFIED** · CI PASS.
- [x] P02-05: Ingestion ↔ Catalog: import 2 lần không trùng, mất ack retry an toàn — **LOCAL_VERIFIED** · CI PASS.
- [x] P02-06: Đầu vào Intelligence snapshot + delta, thu hồi — **LOCAL_VERIFIED** · Chỉ local; AI DEFERRED.
- [x] P02-07: Recommendation → Trip → lịch sử đúng một lần — **LOCAL_VERIFIED** · Chỉ local; AI DEFERRED.
- [ ] P02-08: Thông báo và xóa dữ liệu — **PARTIAL** · Đã có: thông báo từ event, email Mailpit, đủ 6 ack, thiếu ack Trip thì vẫn chờ · Thiếu: thông báo kết quả đóng góp và `model.deployed` (F-01).
- [x] P02-09: Frontend gọi Gateway thật; lỗi/pending rõ, provider sandbox ghi rõ — **LOCAL_VERIFIED** (dirty) · `test:browser` 9 nhóm + 36 responsive, 0 page error/AI request; account 8, business 12, admin 23, media 7, trip/collection 12 nhóm PASS; `test:gateway` PASS; source `66e6586`/`4e020e1`, scripts `edb10cb`. Môi trường/bằng chứng chi tiết mục 9; hai nhánh ảnh F-14 chưa xác nhận, không dùng để đóng gate.
- [x] P02-10: Route Gateway, chặn internal/actuator, đổi token theo service đích — **LOCAL_VERIFIED** · `GatewayRoutingTests`, `PrincipalExchangeFilterTests`.
- [x] P02-11: Snapshot + watermark + delta + chống trùng — **LOCAL_VERIFIED** · `SnapshotRebuildTests` · Chỉ local; AI DEFERRED.
- [x] P02-12: Outbox/inbox/retry/DLQ/replay, crash sau commit — **LOCAL_VERIFIED** · CI resilience PASS.
- [x] P02-13: Không trỏ stub/issuer test/fixture — **LOCAL_VERIFIED**.
- [ ] P02-14: Tương thích schema cũ/mới — **NOT_STARTED** · Chưa có revision contract thứ hai (F-07) · Next: làm cùng contract `1.1.0`.
- [ ] **Gate P02** (6/6 `CONNECTED`) — **PARTIAL** · Thiếu: P02-01, P02-08, P02-14; CI revision mới và chữ ký. F-14 còn hai nhánh media cần scanner.

---

### 6.1. Dữ liệu mẫu kiểm thử thủ công — cập nhật 03/11/2026

- Seed P02 + readback — **LOCAL_VERIFIED** (checkout dirty), Codex, nhánh `feature/explore-ui-demo-content`, HEAD `ca83db7`. `python backend/infra/seed_demo.py` PASS; chạy lặp sau đó `new records this run: 0`, `seed-owned updates this run: 0`. `python backend/infra/seed_demo.py --verify-only` PASS, đọc qua Gateway và đối chiếu ID trong PostgreSQL/MongoDB; rating projection khớp. Dữ liệu: 8 user; 29 public place + 1 draft; 18 destination (6 vùng cấp tỉnh + 12 khu vực du lịch con), 8 offering; 4 collection/11 item, 7 favorite; 5 trip/14 day/5 destination segment/21 itinerary item/8 transfer; 29 review (22 APPROVED, 6 PENDING, 1 REJECTED; rating 1–5), 3 report, 3 contribution; 2 business/2 member/2 verification/2 claim/1 change request; 33 notification; 1 media PENDING; 1 source/1 job/4 item (APPLIED×2, FAILED, NEEDS_REVIEW), job giữ RUNNING.
- Bộ lọc địa lý tỉnh → khu vực du lịch — **LOCAL_VERIFIED** (checkout dirty), Codex, nhánh feature/explore-ui-demo-content, HEAD ca83db7. python backend/infra/seed_demo.py --catalog-only PASS: tạo 12 đơn vị địa lý con + 12 khu vực và cập nhật phạm vi 29 địa điểm qua Catalog API; python -m unittest test_seed_demo -v: 18 run/0 failed/0 errors/0 skipped; npm --prefix frontend run test:browser:filters: 29/0/0/0, trong đó ca Gateway thật xác nhận Hội An trả tập con của tỉnh Đà Nẵng; npm --prefix frontend run build PASS (4630 modules). Nhóm địa lý là phạm vi minh họa du lịch, không đồng bộ ranh giới pháp lý. Không đổi contract Java; chưa chạy CI/review.
- Dọn dữ liệu public cũ — `python backend/infra/seed_demo.py --hide-legacy-tests` PASS: 2 địa điểm legacy mới chuyển PUBLISHED → HIDDEN qua Catalog API; tổng 50 ID legacy ở trạng thái HIDDEN được đối chiếu trong PostgreSQL. Giữ nguyên bản ghi, ID và quan hệ; API public còn 29 địa điểm seed có tên. Có thể chạy lại sau suite tự động tạo place test; không xóa DB/manifest.
- Test logic và UI — `python -m py_compile backend/infra/seed_demo.py backend/infra/test_seed_demo.py` PASS; `python -m unittest discover -s backend/infra -p test_seed_demo.py -v`: 16 run / 0 failed / 0 errors / 0 skipped. `node frontend/scripts/browser-demo-data.mjs`: 21 kiểm tra PASS / 0 page error, Node 24.21.0 + Chromium 156.0.8078.4, Vite FE → Gateway P02 → DB thật; guest không gọi Trip, danh sách/phân trang/chi tiết/review, quyền collection, itinerary, notification, business/editor, các queue admin và account mới. Ca HTTP 503 chỉ mô phỏng cho kiểm UI. Maven Catalog/Community `package -DskipTests` và image local PASS trước lượt kiểm. Contract validator chạy nhưng fail ở SHA manifest sau thay đổi artifact; chưa refresh vì validator yêu cầu artifact change được review. Java unit tests, CI và N1 review chưa chạy trên revision cuối.
- Seed dùng API Gateway cho nghiệp vụ/validation/status; không reset password/role/tên và không tái tạo fixture người test đã xóa. author_name trên review là snapshot hiển thị local, cập nhật trực tiếp Mongo theo đúng ID review + chủ sở hữu vì Community chưa có API field; không đổi rating/status. Notification và business member cũng là fixture local theo đường DB hiện có, không dùng làm bằng chứng event/consumer hay API thêm member.
- Import provider là sandbox local, job vẫn RUNNING; API item trả APPLIED×2/FAILED/NEEDS_REVIEW, chưa có item duplicate riêng. Pipeline còn map nội bộ DUPLICATE/SKIPPED thành APPLIED nên màn quản trị không tách được duplicate; mở F-42. Ảnh media PENDING vì chưa có scanner thật (F-14); evidence PDF doanh nghiệp chỉ là tham chiếu, không có file thật để tải. Giá/giờ/review/business là nội dung minh họa, không phải dữ liệu đã xác minh; AI vẫn DEFERRED.
- Mật khẩu chỉ ở file ignored `backend/infra/.local/p02/demo-accounts.json`, record IDs trong `demo-records.json`; hướng dẫn tài khoản và ma trận thao tác tại [progress_fe.md mục 6.1](progress_fe.md#61-dữ-liệu-mẫu-để-test-thủ-công). Checkout bẩn, môi trường Python 3.14/Node 24/Chromium/Docker P02; chưa CI, không nâng gate hoặc ACCEPTED.

- Kiểm lại bàn giao PR [#23](https://github.com/24521914-ux/SmartTravel_VN/pull/23) — **LOCAL_VERIFIED** · Codex, `feature/travel-demo-routing-filters`, source `7b04167`; checkout dirty chỉ còn `.ai-memory/` untracked. Node 24.21.0/Chromium 156: routing 45/0/0/0; editorial 32/0/0/0; filters lượt đầu 20 PASS/2 FAIL (Gateway chưa chạy và header che nút quay lại), sau phục hồi stack và sửa CSS `7b04167` chạy lại 1 lần 22/0/0/0; demo browser 11 PASS/0 page error qua Gateway/DB thật. Contract FE 15/0/0/0; seed Python 3.14 8/0/0/0; checksum 3/0/0/0, validator 183 HTTP + 23 event/command PASS. Java 21 Maven catalog/community/trip unit/security PASS: 113 run/0 failed/0 errors/74 skipped (DB/broker không chạy local trong lượt này). Build TypeScript/Vite sau sửa PASS. Fixture API chỉ dùng cho nhánh UI được ghi trong suite. CI đang chạy; chưa nâng CI/gate hoặc ACCEPTED.

- Kiểm CI bàn giao — **CI_VERIFIED** trong phạm vi 11 check của PR #23, revision `2f2e702e3b57eaec29879ebd35682265573f0e33`: P00 `41336264353`, P01 `41336264348`, P02 `41336264376`, P03 tooling `41336264372` đều SUCCESS (11/11). CI Linux/Java 21/Node 24, DB/broker/container thật theo workflow; không suy rộng sang các gate hoặc toàn bộ task. P02 run trước `41334918573` FAIL tại smoke chờ NEEDS_REVIEW; `fc370e8` bổ sung candidate PUBLISHED độc lập và chẩn đoán, giữ assertion; local sau refresh stack/Gateway PASS (1 lượt), DB xác nhận NEEDS_REVIEW → CANCELLED. Gateway unit/security local Java 21 22/0/0/0. Đã merge PR #23 bằng `Truong102006`, merge `4223631bc955ca47475fe2bb630a7a48576a3681`; giữ nguyên trạng thái gate/chữ ký.

## 7. P03 — Kiểm thử hệ thống

Kiểm lại nhánh PR `feature/trip-timeline-planner`, commit `a055a20`, checkout tracked sạch: `python backend/services/trip-service/test-local.py --transport` 61/0/0/0, Java21.0.11, PostgreSQL16/RabbitMQ Docker thật, Catalog/routing stub; BUILD SUCCESS. Đây là baseline khác workspace tích hợp54 test bên dưới; không cộng số test hai lượt.

- [x] P03-TR-TIMELINE: Đồng bộ Trip Planner vào workspace hiện tại và sửa contract test — **LOCAL_VERIFIED** (dirty) · Codex; source `91f15aa` dirty, phần sửa fixture lưu tại `a055a20` trên nhánh `feature/trip-timeline-planner`. `python backend/services/trip-service/test-local.py --transport`: 54 run / 0 failed / 0 errors / 0 skipped, Java 21.0.11, Docker PostgreSQL 16/RabbitMQ thật, Catalog/routing stub. Lượt trước 54/0/1/0 do stub snapshot thiếu các trường của contract mở rộng; đã dùng `placeSnapshot` canonical fixture, giữ nguyên contract. `validate_contracts.py`: 184 HTTP/23 event + 1 extension PASS; chỉ thêm hash extension vào manifest của workspace. Gateway timeline 5 nhóm PASS; FE timeline 11 nhóm PASS. Không nâng gate; còn CI/review.
- [x] P03-TR-PUBLISH: Push nhánh và tạo/merge PR — **CI_VERIFIED** · Đã gỡ chặn `F-47` và merge Trip Timeline vào `main` qua [PR #5](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/5) (`ded22c8`, 13/11/2026); CI P01/P02 PASS (`43387717316`/`43387717255`, và tiếp tục PASS tại `46403347429`/`46403347336` trên `8e51b12`). Không đóng gate P03 khi chưa có chữ ký N1/N2.

Yêu cầu: `plan/phases/P03-system-verification.md` và `plan/phases/P03-non-ai-execution.md` · Trạng thái phase: **`PARTIAL`**.

**Quyết định phạm vi (người dùng, 20/10/2026):** nghiệm thu P03 phần **không AI** trước. F05 recommendation, F08 lịch sử tương tác, ML dataset/training/model, quản trị model là `DEFERRED`.

**Bằng chứng chung:**
- Gate local `p03_gate.py --scope non-ai` 20/10/2026 trả `P03_NON_AI_VERIFIED`, release `p03-non-ai-20261020`, chạy trên checkout dirty trước commit `15e9004` (nên chưa đủ đóng gate).
- CI 21/10/2026 trên cây file `main` `c1e8e29`: P03 tooling PASS run 39540804332 (98 test), connected PASS run 39540804333.
- Chi tiết số đo và lệnh chạy lại: `docs/P03_NON_AI_ACCEPTANCE.md`, `docs/operations/p03-non-ai-runbook.md`.

- [x] P03-01: Contract producer/consumer/frontend, client cũ, PATCH status offering bổ sung — **LOCAL_VERIFIED** (dirty) · 183 HTTP operation, 23 event, frontend contract 7/7. Tương thích schema cũ/mới đầy đủ vẫn chờ F-07.
- [x] P03-02: E2E F01/02/03/04/06/07/09/10/11, doanh nghiệp, import — **LOCAL_VERIFIED** (dirty) · 11 nhóm PASS, có correlation ID · CI connected PASS.
- [x] P03-03: Broker/service sập, crash/retry, trùng/sai thứ tự, backpressure, snapshot, đối soát rating, DLQ replay — **LOCAL_VERIFIED** (dirty) · 8 nhóm PASS; CI xác nhận "Community Catalog read path recovers after restart".
- [x] P03-04: Phân quyền toàn endpoint, BOLA/IDOR, dùng lại refresh, thu hồi session/claim, upload, rate limit, che PII trong log — **LOCAL_VERIFIED** (dirty) · 532 request PASS.
- [x] P03-05: Tải — **LOCAL_VERIFIED** (dirty) · Dữ liệu: 10.000 địa điểm, 2.009 tài khoản, 20.001 review, 1.000 trip, 50 tài khoản đăng nhập riêng · 60 giây, 1.200/1.200 HTTP 200, 19,96 req/s, 0 lỗi · p95: đọc Catalog 242 ms, đọc Trip 99 ms, ghi 72 ms (ngưỡng 500/500/800 ms) · có EXPLAIN ANALYZE truy vấn nóng.
- [x] P03-06: Backup/restore 6 DB + object có dữ liệu, watermark, retention, xóa dữ liệu, thu hồi license — **LOCAL_VERIFIED** (dirty) · Restore storage + ứng dụng 183,92 s; checkpoint 265,5 s (mục tiêu RPO ≤ 24 giờ, RTO ≤ 4 giờ).
- [x] P03-07: Browser user/business/admin — **LOCAL_VERIFIED** (dirty) · `browser-nonai.mjs`: 9 nhóm, 36 responsive, 0 page error, 0 AI call; sáu suite nghiệp vụ/auth bổ sung PASS qua Gateway P02 thật (mục 9); source `4e020e1`, scripts `edb10cb`. Không suy thành gate P03; LCP/WCAG và scanner vẫn theo F-21/F-14.
- [x] P03-08: Ràng buộc source/JAR/image, review độc lập, dashboard, runbook, cảnh báo — **LOCAL_VERIFIED** (dirty) · review APPROVE, 0 critical/high · Cảnh báo chỉ tới dashboard local.
- [ ] P03-09: Dữ liệu thực có quyền dùng, đánh giá holdout — **DEFERRED** (người dùng, 20/10/2026).
- [ ] P03-10: So model với Basic — **DEFERRED** (người dùng, 20/10/2026).
- [x] P03-11: Danh mục provider — **LOCAL_VERIFIED** (dirty) · Mailpit sandbox, nguồn tổng hợp sandbox, OpenStreetMap (bật khi người dùng chọn), routing fallback đường chim bay. Chưa có provider production.
- [ ] **Gate P03** — **PARTIAL** · Đã có: gate local không AI · Thiếu: chạy lại `p03_gate.py --scope non-ai` trên commit sạch của `main`; chữ ký N1/N2; phần AI (`SYSTEM_VERIFIED` đầy đủ chưa cấp) · Next: chạy lại gate trên `main` sạch rồi xin chữ ký.

---

## 8. P04 — Phát hành

Yêu cầu: `plan/phases/P04-migration-release.md` · Trạng thái phase: **`PARTIAL`** (đã triển khai thực tế hạ tầng Cloud Plan B1 lên Azure Container Apps + CloudAMQP + Cloudflare Pages + giám sát chi phí và CI/CD tự động; **Gate P04 chưa đóng**, bị chặn bởi Gate P03 chưa ký `SYSTEM_VERIFIED`, chưa diễn tập rollback có write mới và chưa có chữ ký bàn giao N1/N2).

- [ ] P04-01: Chọn triển khai mới hay chuyển dữ liệu — **PARTIAL** · P00 đã chọn triển khai mới (nhánh A) và đã triển khai live lên Cloud Plan B1 (mục 8.2); chờ xác nhận go/no-go và chữ ký cùng Gate P03.
- [ ] P04-02: Chuyển dữ liệu monolith — **NOT_STARTED** · Dự kiến `N/A` vì không có monolith (cần người quyết định ký).
- [ ] P04-03: Diễn tập staging, go/no-go — **PARTIAL** · Đã dựng môi trường Plan B1 live kèm `smoke-verify` tự động trên CI (`46060703282`, `46403336652`); chưa diễn tập staging/go-no-go có chữ ký.
- [ ] P04-04: Đóng băng/rút delta/chuyển writer và traffic — **NOT_STARTED** · Dự kiến `N/A` cho nhánh triển khai mới (chờ xác nhận phạm vi).
- [ ] P04-05: Rollback có write mới / forward-fix — **NOT_STARTED** · Chưa diễn tập rollback bao gồm dữ liệu ghi mới sau phát hành.
- [ ] P04-06: Theo dõi ổn định, DLQ, dọn credential cũ — **PARTIAL** · Đã dựng bộ giám sát `ops_monitor.py`, Azure Workbook (`workbook_b1.json`), budget `$15/tháng`, cảnh báo deploy email/Discord (PR #14 `1b6fc36`); chưa hoàn tất stability window nghiệm thu.
- [ ] P04-07: Bàn giao triển khai, chi phí, backup, quyền truy cập, backlog — **PARTIAL** · Đã có tài liệu `backend/platform/azure/README.md`, quy tắc tối ưu chi phí Plan B1 (`AGENTS.md` §11), dashboard `ops_monitor.py --web`; chưa bàn giao ký nhận cuối cùng N1/N2.
- [ ] **Gate P04** — **PARTIAL** · Bị chặn bởi Gate P03 (`SYSTEM_VERIFIED`), diễn tập rollback P04-05, dữ liệu production có giấy phép (`F-20`), scanner thật (`F-14`) và chữ ký N1/N2.

Cần hoàn tất để đóng Gate P04: chốt Gate P03 trên `main` sạch; xác minh end-to-end Gmail SMTP/Google OAuth production (`F-44`); nguồn dữ liệu/media production có giấy phép (`F-20`) và scanner thật (`F-14`); diễn tập rollback có write mới (P04-05); nghiệm thu stability window và ký bàn giao N1/N2.

### 8.2. Triển khai & Vận hành Cloud Plan B1 (Azure Container Apps + CloudAMQP + Cloudflare Pages)

- [x] P04-B1-01: Triển khai hạ tầng Azure Container Apps Consumption Scale-to-Zero (`rg-smarttravel-b1`, `cae-smarttravel-b1`, 7 apps `minReplicas=0` / `0.25 vCPU / 0.5 GiB`, 3 Azure File Shares, KEDA RabbitMQ scaler 60s) + CloudAMQP Little Lemur (65 lệnh topology, 13 queues) + Cloudflare Pages same-origin `/api/*` (`https://smarttravel-vn.pages.dev`) + auto-deploy `.github/workflows/deploy-b1.yml` — **CI_VERIFIED** · [PR #13](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/13) (merge `7197adc`, 28/11/2026) · Bằng chứng: CI PR #13 PASS 4/4 (`P00 46059498296`, `P01 46059498183`, `P02 46059498177`, `P03 46059498195`), GHCR publish `46051573462`/`46057920609` PASS, Deploy B1 push `46060703282` PASS (7/7 backend + frontend + `smoke-verify`), kiểm live 8/8 endpoint HTTP 200 qua `https://smarttravel-vn.pages.dev`. Giữ `PARTIAL` ở cấp P04/gate chờ review N1/N2.
- [x] P04-B1-02: Bộ giám sát vận hành & chi phí Plan B1 (`ops_monitor.py`, `ops_dashboard.html`, `DbStatsProbe.java`, `setup_monitoring.py`, `workbook_b1.json`), thông báo deploy và quy tắc tối ưu chi phí Cloud (`AGENTS.md` §11) — **CI_VERIFIED** · [PR #14](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/14) (merge `1b6fc36`, 28/11/2026) · Bằng chứng: `python -m unittest discover -s backend/platform/azure -p test_ops_monitoring.py -v` **10/0/0/0** PASS (kiểm lại trên `8e51b12`, Python 3.14 Windows); CI PR #14 PASS 4/4 (`P00 46133932785`, `P01 46133932751`, `P02 46133932744`, `P03 46133932807`), push `P00 46134459600` / `P01 46134459598` / `Deploy B1 46134459698` PASS.
- [ ] P04-B1-03: Nối Gmail SMTP xác minh email thật & Google OAuth production deploy (`configure_gmail.py`, `deploy-b1.yml`, `deploy_b1.py`, `frontend/public/_headers` COOP) — **PARTIAL** · [PR #17](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/17) (merge `aa4dd05`, 30/11/2026) · Bằng chứng: `test_configure_gmail.py` **4/0/0/0** PASS (kiểm lại trên `8e51b12`); CI PR #17 PASS 4/4 (`P00 46394851900`, `P01 46394851800`, `P02 46394851710`, `P03 46394851872`); lượt deploy push đầu `46394841435` FAIL ở `smoke-verify` (lượt bù `46395740762` frontend + `smoke-verify` PASS và `46398238366` catalog + `smoke-verify` PASS; lượt dispatch `46400815784` FAIL trước khi PR #18 sửa Maven Wrapper). Thiếu: xác minh E2E gửi/nhận email thật & đăng nhập Google OAuth tương tác trên production (`F-44`).
- [x] P04-B1-04: Commit binary Maven Wrapper 3.3.4 (`maven-wrapper.jar` + Maven 3.9.16) và tách tầng cache wrapper/repository trong 7 `Dockerfile` backend — **CI_VERIFIED** · [PR #18](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/18) (merge `8e51b12`, 30/11/2026) · Khắc phục triệt để lỗi tải `wget: Failed to fetch` khi build image `catalog-service` trên CI (từng gây FAIL ở `46386394089` của PR #15). Bằng chứng: CI PR/merge trên `8e51b12` PASS 4/4 (`P00 46403347268`, `P01 46403347429`, `P02 46403347336`, `P03 46403347264`) và Deploy B1 `46403336652` PASS toàn bộ 7/7 Container Apps + `smoke-verify` + `notify-deploy`.

### 8.1. Chuẩn hóa khởi chạy bằng một lệnh `docker compose up` — 03/11/2026

- [x] P04-CS-10: Cloud mặc định với một `.env` — **LOCAL_VERIFIED** (dirty) · Codex · Nhánh `refactor/platform-cloud-default`, baseline `aa85543` · Theo yêu cầu người dùng 06/11/2026: `.env`/`.env.example` mặc định Neon/Atlas; không còn override tự nạp DB local; CI chọn riêng `.env.local` và `docker-compose.local.yml`. Đã hợp nhất credential hiện có mà không đổi giá trị, lưu bản cũ riêng; chạy `init_env.py` hai lần giữ nguyên SHA256 `.env`. `docker compose config` mặc định có 0 DB local; cấu hình cloud được validate. Bằng chứng: cloud setup 17/0/0/0, P02 Compose 14/0/0/0; P03 tooling 98/0/0/1 (run/failed/errors/skipped, skip quyền symlink Windows, không tính skip là PASS). Python 3.14.2 trên Windows, checkout dirty; các suite này offline, không dùng để đóng gate DB/broker.
  - `docker compose --parallel 2 build`: build từ source 6 service + Gateway đạt 7/7 (Docker, Java 21.0.13; bước Maven trong Dockerfile bỏ qua test, đây là bằng chứng build). `python backend/platform/cloud/manage.py check`: 6/6 kết nối TLS/prerequisite Neon/Atlas thật đạt. Runtime chuẩn `smarttravel-cloud` từ `.env`: 6 service + Gateway + RabbitMQ healthy; `key-init`, `rabbit-init`, `community-migrate` exit 0. Giữ khóa ký, sao chép ảnh/tệp vào volume cloud-project chỉ khi đích trống; runtime tạm đã dừng. Đối chiếu env của 6 service: đúng DB cloud trong `.env`.
  - Kiểm API thật qua Gateway trên runtime chuẩn: `smoke.py` 6/0/0/0, login/hồ sơ/địa điểm/lịch trình/yêu thích/bộ sưu tập đều 200; Catalog 10,05 s. Đặt Gateway timeout 15 s và client FE 20 s; không thêm retry để che lỗi. Node 24.21.0/npm 11.19.0: contracts FE 17/0/0/0 (API giả lập, có phản hồi sau 10,05 s và timeout tùy chỉnh), build TypeScript/Vite PASS; kiểm riêng nguồn secret dotenv/JSON 2/0/0/0. Review không còn blocker; chưa browser FE cloud, CI hay máy dev thứ hai (F-39), chưa object storage dùng chung (F-06); không đóng gate hoặc nâng trạng thái API FE.

Mục tiêu: một `docker-compose.yml` tĩnh (DB, RabbitMQ, Mailpit, 6 service, Gateway, container init) + `.env.example`; script Python chỉ còn dùng cho kiểm thử, smoke, gate. Kế hoạch 6 bước do người dùng chấp thuận ngày 03/11/2026; chưa có task tương ứng trong `plan/`. Các vấn đề cấu trúc phát hiện khi lập kế hoạch: F-32…F-35.

- [x] P04-CS-01: Dockerfile multi-stage cho 6 service + Gateway — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `chore/docker-multistage-images`, commit `ba0d301` (checkout sạch). Target mới `source` build trong Docker bằng Maven Wrapper với context có tên `backend` (`backend/.dockerignore` chỉ cho `mvnw`, `.mvn`, `contracts`, `services`); target mặc định `runtime` giữ nguyên hành vi đóng gói JAR đã verify cho CI/gate/`build_service_image.py`. Bằng chứng: `docker build --build-context backend=backend --target source` 7/7 image PASS trên `ba0d301`, context gửi ≈5,7 MB; danh sách file trong JAR build bằng Docker trùng khớp JAR Maven local ở cả 6 service; target mặc định build lại được cho catalog và Gateway; image service chạy UID 10001 và có `curl`, image Gateway có `busybox wget` cho healthcheck. Java 21.0.10: `mvnw verify` 6 service 270 run / 0 failed / 0 errors / 172 skipped (chỉ unit/security; DB/broker skip), Gateway 22/0/0/0. Lần chạy Maven đầu FAIL do lỗi môi trường Windows "Unable to establish loopback connection" (mục 11), chạy lại với `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<thư mục ngắn>`. `test_p03_candidate.py` 7 run / 0 / 0 / 1 skipped (symlink trên Windows). Chưa chạy CI · Next: P04-CS-02.
- [x] P04-CS-02: Image `platform-tools` và container init `key-init`, `rabbit-init`, `mongo-init`, `sandbox-init` (tách logic từ `p02.py`) — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `refactor/platform-init-containers` (xếp chồng trên `chore/docker-multistage-images` để tránh conflict mục 8.1), commit `cb6035b` (checkout sạch). Topology RabbitMQ, sinh khóa Identity và SQL địa lý sandbox chuyển sang `backend/platform/init`; `p02.py` gọi lại các module này. Bằng chứng: danh sách request topology của `p02.py` sau refactor và của `broker_topology.plan()` trùng byte với baseline `c7ea5ba` (93 request, cùng thứ tự); `test_init_jobs.py` 8/0/0/0; `p03_nonai_tests.py` 98 run / 0 / 0 / 1 skipped; `test_seed_demo.py` 8/0/0/0; `p02.py prepare` PASS. Stack Docker tạm riêng (`smarttravel-gd2-check`, RabbitMQ 4.1, MongoDB 8.0, PostGIS 16 thật, đã gỡ sau khi chạy) chạy mỗi job 2 lần đều exit 0: lần 2 giữ khóa cũ, topology 93 request không đổi trạng thái (7 user, 12 exchange, 51 binding), Mongo V1/V2/V3 checksum PASS, SQL `UPDATE 1` rồi `UPDATE 0`; file khóa UID 10001, quyền 600. Bảng `catalog.geographic_units` trong stack tạm là bảng tối thiểu tự tạo, chưa chạy migration Catalog thật. Python 3.12, Windows. Chưa chạy CI · Next: P04-CS-03.
- [x] P04-CS-03: Token service-to-service qua client-credentials của Identity, các service tự gia hạn, thay token tĩnh (F-32) — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `feature/identity-workload-tokens` (xếp chồng trên `refactor/platform-init-containers`), commit `0aa99d0` + `c8a7b5f`. Identity thêm `POST /internal/v1/security/workload-token` (RFC 6749 client-credentials, client xác thực HTTP Basic, secret `<CLIENT>_WORKLOAD_SECRET` ≥32 ký tự); danh sách client → audience → scope cố định trong `WorkloadClients`, khớp đúng các scope `p02.py` từng tự ký. Token 600 giây, một `aud`, không `sid`, `roles=[SERVICE]`, `sub` giữ nguyên UUIDv5 cũ. 5 service lấy token qua `WorkloadTokens` (cache, gia hạn trước hạn 60 giây; property token tĩnh vẫn được ưu tiên cho test); RuntimeGuard production chấp nhận client credentials qua HTTPS thay token tĩnh. `p02.py` chỉ còn truyền client secret; `workload()` chỉ dùng cho harness smoke/faults/restore. Endpoint là route bảo mật nội bộ như `/internal/v1/security/exchange`, không nằm trong OpenAPI đã đóng băng; **cần N1/N2 review** trước khi nâng trạng thái. Bằng chứng: Java 21.0.10 `mvnw verify` 6 service 282 run / 0 failed / 0 errors / 172 skipped (chỉ unit/security; DB/broker skip), có 31 test mới (`WorkloadClientsTests` 4, `WorkloadTokenControllerTests` 3 chạy qua `RequestSizeFilter` thật, `WorkloadTokensTests` 5×5); Gateway 22/0/0/0. Python: `p03_nonai_tests.py` 98 run / 0 / 0 / 1 skipped, `test_init_jobs.py` 8/0/0/0, `p02.py prepare` PASS. Stack P02 thật (Docker, image build target `source` từ code `c8a7b5f`): `p02.py smoke` PASS 13/13 nhóm, gồm review → Catalog, Trip → Catalog, Ingestion ↔ Catalog, Intelligence → 5 service; không service nào còn token tĩnh trong env/property; `monitor` `alarms=[]`. Lần smoke đầu FAIL: Identity trả 400 `UNSUPPORTED_GRANT_TYPE` vì `RequestSizeFilter` đọc trước body form (sửa ở `c8a7b5f`). Lần chạy dùng file override tạm ngoài repo: bỏ cổng host của 6 DB (F-37) và đặt `AI_ENABLED=true` cho Gateway (F-36). Chưa kiểm hết hạn/gia hạn token thật trên stack (smoke ngắn hơn 10 phút; gia hạn chỉ có unit test). Chưa chạy CI · Next: N1/N2 review, P04-CS-04.
- [x] P04-CS-04: `docker-compose.yml` tĩnh + `.env.example`, chuyển `secrets.json` → `.env` giữ volume cũ — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `feature/platform-static-compose` (từ `main` `71e19d5`), commit `545e2b1` + `7e54b3c`. Compose ở gốc repo gồm 6 DB, RabbitMQ, Mailpit, 6 service, Gateway và job init `key-init`/`rabbit-init`/`mongo-init`/`sandbox-init`; service chờ job init (`service_completed_successfully`) và có healthcheck readiness. Giữ project `smarttravel-p02`, tên volume và cổng host; cổng host DB chuyển sang `docker-compose.db-ports.yml` tùy chọn (F-37). `.env` gốc được gitignore; `p02.py` giữ `.env` và `secrets.json` giống hệt, từ chối chạy nếu lệch (chỉ in tên biến). Bằng chứng: `test_p02_compose.py` 6/0/0/0 (compose tĩnh tương đương cấu hình `configuration()` về image, cổng, volume, toàn bộ env 6 service + Gateway; `.env.example` đủ đúng các biến bắt buộc); `docker compose --env-file .env.example config --quiet` PASS. Cài mới trên project tạm `smarttravel-fresh` từ volume trống: `docker compose --env-file .env.example up -d --build` exit 0 sau 56 giây, mọi job init exit 0, mọi service healthy, đăng nhập `fixture-u1` qua Gateway rồi gọi Identity/Trip/Catalog đều 200; project tạm đã gỡ kèm volume của riêng nó. Lần cài mới đầu FAIL: `mongo-init` gặp ECONNREFUSED vì `mongod` tạm của image chỉ nghe localhost (sửa ở `7e54b3c`). Volume P02 cũ (15 volume) giữ nguyên và chạy tiếp được. Chưa chạy CI · Next: CI run ID.
- [x] P04-CS-05: Rút gọn `p02.py` thành wrapper, cập nhật script FE và workflow — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `feature/platform-static-compose` (từ `main` `71e19d5`), commit `545e2b1`, `ca6dacc`, `c396125`. `p02.py up` = căn khóa ký harness với volume Identity, `docker compose up -d`, chờ readiness, kiểm exit code job init; thêm lệnh `env`; `renew` chỉ còn làm mới token của harness; bỏ bootstrap Mongo/topology/SQL thủ công khỏi `up`. Compose sinh động giữ lại cho môi trường P03 cô lập. Gateway bật AI khi chạy qua `p02.py` để smoke bao phủ backend gợi ý (F-36); compose thường vẫn `AI_ENABLED=false`. 9 script FE đọc thông tin đăng nhập qua `scripts/p02-secrets.mjs` (`P02_SECRETS_FILE` → `secrets.json` → `.env`). `p03-tooling.yml` chạy thêm `test_p02_compose.py` và `docker compose config`; `p02-integration.yml` kích hoạt khi đổi compose. `p03_candidate` đưa `docker-compose*.yml`, `.env.example` vào fingerprint, `.env` thật vẫn bị loại. Bằng chứng: `test_p03_candidate.py` + `test_p02_compose.py` 13 run / 0 / 0 / 1 skipped; `p03_nonai_tests.py` 98 run / 0 / 0 / 1 skipped. Chưa chạy CI.
- [x] P04-CS-06: Chạy lại toàn bộ kiểm thử P02/browser trên stack mới, có CI run ID — **CI_VERIFIED** · Đã có local (Windows, Docker 29.4, Java 21.0.10, checkout sạch `0e2d936`, dependency thật): `p02.py up` READY 7/7, job init 5/5 exit 0, `smoke` 13/13, `p03_nonai_e2e` PASS, `p03_nonai_resilience` PASS, `p02_import_ack_test` 3/3, `p02_faults` 9, `p02_privacy_test` 4, `p02_transport_test` 5, FE `test:gateway` & `test:browser` 9 case PASS. Đã xác nhận CI GitHub Actions trên `main` qua PR #5 (`43387717254`…`43387717316`), PR #8 (`45350347036`…`45350347078`) và mới nhất tại `8e51b12` (`P00 46403347268`, `P01 46403347429`, `P02 46403347336`, `P03 46403347264` đều PASS). Giữ nguyên chưa đóng Gate P02/P03 chờ chữ ký N1/N2.
- [x] P04-CS-07: Giảm phụ thuộc đồng bộ vào Identity (F-33) — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `feature/platform-static-compose` (từ `main` `71e19d5`), commit `0e2d936`. `LiveSessionValidator` ở 5 service có cache tùy chọn kết quả session hợp lệ theo `sid` + bộ role (`IDENTITY_SESSION_CACHE_SECONDS`, mặc định 0 = hành vi cũ; compose đặt 15 giây); cache không vượt hạn token, không lưu kết quả từ chối, có giới hạn kích thước. Gateway vẫn exchange qua Identity mỗi request nên thu hồi qua Gateway vẫn tức thời (smoke "revoked session" PASS); gọi thẳng service có thể trễ tối đa 15 giây, nằm trong chính sách "revocation có thể trễ tối đa TTL" (`plan/phases/P02-identity.md`). **Cần N1/N2 review** vì đổi hành vi bảo mật. Bằng chứng: `LiveSessionCacheTests` 2/0/0/0 ở cả 5 service; `LiveSessionValidatorTests` cũ vẫn PASS. Không làm trong GĐ7: F-01 (cần phân tích ngữ nghĩa thông báo theo contract và test DB thật), F-14 (cần scanner do người dùng cung cấp), F-35.
- [x] P04-CS-08: Compose cloud (`backend/platform/cloud/compose.yaml`) trên Neon + MongoDB Atlas, có Gateway và RabbitMQ (F-34) — **LOCAL_VERIFIED** (chỉ cấu hình; chưa chạy với Neon/Atlas thật) · Người làm: Claude, nhánh `feature/platform-cloud-compose` (từ `main` `56e9cfe`), commit `50f801d`. 11 container: `gateway` (port duy nhất, mặc định `127.0.0.1:58080`), 6 service không publish port trong mạng `backend`, `rabbitmq` không mở port + `rabbit-init`, `key-init`, `community-migrate` (migration schema lên Atlas, cần vì Community từ chối chạy khi thiếu migration), `db-check` (profile `tools`). Bỏ 6 DB local, `mongo-init`, `identity-mail`, `dev-issuer` cũ. Không `depends_on` nào trỏ DB. Neon giữ `sslmode=verify-full` (chặt hơn `require`) và tên role cố định `<service>_runtime`/`<service>_migrator` mà migration Flyway yêu cầu. `manage.py` có `prepare()` chỉ sinh secret nội bộ ở dòng còn placeholder/rỗng, không ghi đè, không đụng `NEON_*`/`ATLAS_*`; `up` = validate + preflight + `docker compose up -d --build --wait`. `migrate.js` hỗ trợ xác thực qua URI (`COMMUNITY_MIGRATION_URI_AUTH=true`). Bằng chứng: `docker compose --env-file backend/platform/cloud/.env.example -f backend/platform/cloud/compose.yaml --profile tools config --quiet` PASS (không có `.env` thì báo thiếu biến, đúng thiết kế); `test_cloud_setup.py` 16/0/0/0 (gồm 3 test `prepare()`); `migrate.js` trên MongoDB P02 thật: chế độ password PASS, chế độ URI PASS, URI không credential bị từ chối; image `db-check` build và import PASS; `p03_nonai_tests.py` 98 run / 0 / 0 / 1 skipped. Thiếu: chạy `manage.py up` với Neon/Atlas thật (cần người dùng điền `.env`); profile vẫn `p02-local` vì giao tiếp nội bộ là HTTP · Next: người dùng tạo DB/role Neon, user Atlas rồi chạy `manage.py check`/`up`.
- [x] P04-CS-09: Cấu trúc compose chuẩn: `docker-compose.yml` chỉ chạy app, DB local tách sang `docker-compose.override.yml`, gộp stack cloud, `p02.py` chỉ còn kiểm thử — **LOCAL_VERIFIED** · Người làm: Claude, nhánh `refactor/platform-compose-standard` (từ `main` `57f2bc5`), commit `70ae3a8`. `docker-compose.yml`: Gateway, 6 service, `rabbitmq` (đổi tên từ `identity-broker`, hostname cố định), job `key-init`/`rabbit-init`/`community-migrate`; DB đọc từ `.env` (`<SVC>_DB_URL`, `COMMUNITY_MONGODB_URI`); chỉ Gateway publish port. `docker-compose.override.yml` (Compose tự nạp): 5 PostgreSQL, Mongo (`community-keygen`, `mongo-init` chỉ còn bootstrap), Mailpit, `source-sandbox`/`sandbox-init`, port debug loopback. Cloud dùng cùng file gốc với `.env.cloud` (project `smarttravel-cloud`); xóa `backend/platform/cloud/compose.yaml` và `.env.example` riêng, `db-check` sang `compose.tools.yaml`. `backend/platform/init_env.py` (`--mode local|cloud`) thay `p02.py env`/`prepare()` cloud: chỉ điền giá trị thiếu, không xoay vòng, chế độ cloud không ghi biến DB. `p02.py` bỏ `env/prepare/build/dependencies/up/status/down`, chỉ còn `smoke/monitor/manifest/renew/replay-catalog-dlq`, đọc `.env`; token harness ký bằng khóa đọc từ volume `key-init` (giữ trong bộ nhớ), bỏ `keys.json`/đồng bộ khóa trên host. Harness không dùng client-credentials vì cần scope nội bộ không client runtime nào được cấp. CI: `init_env.py` + `docker compose up -d --build --wait` với `SERVICE_BUILD_TARGET=runtime`. · Bằng chứng (Windows, Docker 29.4, Java 21.0.10, dependency thật, working tree trùng nội dung `70ae3a8` trước khi commit, không đổi Java nên không chạy lại Maven): `test_p02_compose` 9/0/0, `test_cloud_setup` 16/0/0, `test_p03_candidate` 7 run/1 skip, `p03_nonai_tests.py` 98 run/1 skip, init tests OK, `validate_contracts` 183/23 PASS; chuyển stack đang chạy giữ volume: `docker compose up -d --build --wait --remove-orphans` EXIT 0 (98 s), 22 container, 7 job init exit 0; cài mới chuỗi Mongo/khóa trên project tạm `smarttravel-fresh` (`community-migrate` PASS V1–V3, `key-init` exit 0, đã `down -v` project tạm); `p02.py smoke` lần 1 FAIL (504 ở login đầu tiên ngay sau `up --wait`, F-38), lần 2 13/13 PASS; `p03_nonai_e2e` EXIT 0; `p03_nonai_resilience --allow-p02-outages` 22 PASS (dừng/khởi động `rabbitmq`); `p02_import_ack_test` 3, `p02_faults` 9, `p02_privacy_test` 4, `p02_transport_test` 5 PASS; `monitor` `alarms=[]`; `manifest` ghi; FE `test:gateway` PASS, `test:contracts` 15/15, `test:browser` 9 case PASS. Chưa chạy với Neon/Atlas thật · Next: CI run ID, N1/N2 review, F-38

---

## 9. Kết nối BE ↔ FE

Bảng dưới đối chiếu 172 operation public/admin trong OpenAPI (không tính 12 `/internal`), 4 operation media và 2 operation timeline mở rộng: **178 API**. Nguồn quan sát: `integration-coverage.mjs` và suite timeline Gateway/browser, không suy coverage từ source. Extension media: [catalog-media.md](docs/contracts/catalog-media.md); timeline: [trip-planner.openapi.json](backend/contracts/extensions/trip-planner.openapi.json).

**Kiểm lại 30/10/2026:** 160 API không AI đã được gọi qua Gateway; 158 có phản hồi 2xx. Membership DELETE đã kiểm nhánh bảo vệ chủ sở hữu (422, bản ghi giữ nguyên). GET ảnh cách ly trả 404 đúng; review REJECT 202 đúng, nhưng APPROVE 503 vì chưa có scanner thật. Vì vậy hai API media vẫn 🟡, chưa xác nhận nhánh thành công đầy đủ. JWKS chỉ dành cho Gateway (➖); 14 API AI hoãn theo quyết định trước đó.

**Bằng chứng dùng chung cho các dòng API:** Windows, Java 21, Node 24, Chromium Playwright, Docker; Gateway và service thật với PostgreSQL/MongoDB/RabbitMQ thật; email Mailpit, nguồn tổng hợp P02, routing fallback, bản đồ OSM chỉ khi opt-in. Dữ liệu có persist/readback thật, **không phải dữ liệu du lịch production**. Các lỗi chủ động 401/404/422/503 là assertion nghiệp vụ, không phải test bị bỏ qua. Mọi suite dưới đây có 0 failure/error/skipped; các lượt lỗi trước khi sửa không được tính PASS.

| Mã bằng chứng | Lệnh / phạm vi kiểm | Kết quả gần nhất |
|---|---|---|
| A | `npm --prefix frontend run test:browser:account` | 8 nhóm, 39 request; profile/preferences/password/verify/reset/sessions/delete-request; 0 unexpected API/page error |
| B | `npm --prefix frontend run test:browser:business` | 12 nhóm, 120 request; membership/KYC/claim/change-request; price đọc lại 12345, tên admin được bảo vệ; 0 unexpected error |
| C | `npm --prefix frontend run test:browser:admin` | 23 nhóm, 238 request; 7 nhóm tài nguyên Catalog, user, ingestion, contribution → APPLIED qua broker; 0 API/page error |
| D | `npm --prefix frontend run test:browser:media` | 7 nhóm, 56 request; upload thật, PENDING/REJECTED, quarantine404, scanner503; 0 unexpected error; chưa có APPROVE/read200 với scanner thật |
| E | `npm --prefix frontend run test:browser:trip` | 12 nhóm, 410 response; 29 API Trip, collection/review/report, persist/state/privacy/lock/order/snapshot; 0 page error |
| F | `npm --prefix frontend run test:browser` | 9 nhóm + 36 responsive, loading/error/empty, notification503 giữ trạng thái, favorite PUT/DELETE, user/business/admin; 0 page error, 0 AI call; candidate hash trước/sau khớp |
| G | `npm --prefix frontend run test:gateway` | Client thật + 3 nhóm bổ sung: refresh rotation, revoke session401, business soft-delete SUSPENDED, ingestion retry/cancel → CANCELLED đọc lại |
| H | `npm --prefix frontend run test:browser:auth-failure` | Login thật + inject `/me`503: không báo thành công giả, giữ session, phục hồi và logout; 0 page error |
| I | `npm --prefix frontend run test:contracts` / `build` / `test:ui:editorial` | 15/0/0/0 client tests; production build PASS; editorial 32/0/0/0 (API giả lập, không tính coverage Gateway) |
| J | `python backend/services/catalog-service/test-local.py --transport` | 38/0/0/0; UUID PATCH, offering/geography/tag/amenity persist, media fail-closed, pagination101 |
| K | `python backend/services/community-service/test-local.py --transport` | 32/0/0/0; 7 endpoint pagination101, report queue có nội dung/ID đúng |
| L | `python backend/services/trip-service/test-local.py --transport` | 43/0/0/0; sửa CatalogAdapter dùng collection destinations + opaque cursor, bỏ URL detail không tồn tại |
| M | `backend/mvnw.cmd -B -f backend/platform/api-gateway/pom.xml verify` | 22/0/0/0; multipart media11MB, JSON vẫn1MB, không mở rộng route khác |
| N | `python backend/platform/validate_contracts.py`; tại `backend/platform`: `python -m unittest test_contract_checksums test_contract_policy` | 183 HTTP / 23 event PASS; checksum 3/0/0/0, policy 7/0/0/0; tổng 10/0/0/0; candidate chưa freeze. Gọi unittest bằng module từ root lỗi import, đã chạy đúng working directory; không tính lượt lỗi là PASS |
| O | `npm --prefix frontend run test:browser:auth-recovery` / `test:browser:account` / `test:browser:auth-failure` | 13/0/0/0 kiểm khôi phục (gửi lại thật sau 60 giây, mã cũ401, mã mới202, pending login403, sai mật khẩu401), 8 nhóm tài khoản/32 request Gateway (đổi/reset mật khẩu, hồ sơ, phiên, yêu cầu xóa), 1 tình huống lỗi hồ sơ503; 0 page error; viewport 375/768/1440 không tràn và đã xem ảnh. Gateway/PostgreSQL/Mailpit thật; tài khoản synthetic riêng, không ghi đè tài khoản người dùng. Source `2f21c75`, HEAD khi chạy `857faf6` dirty, Node 24/Chromium/Java 21/Docker; chưa CI |
| P | Identity `test-local.py --transport --isolated-source`; Gateway `mvnw.cmd ... verify`; `validate_contracts.py`; platform `test_contract_checksums test_contract_policy`; infra `test_configure_mail`; FE `build` / `test:contracts` | Lần cuối Identity 64/0/0/0 (PostgreSQL/RabbitMQ thật; lần trước 64/0/0/6 không tính broker PASS); Gateway 22/0/0/0; contract 184 HTTP/23 event và manifest PASS (candidate chưa duyệt/freeze); platform 12/0/0/0; cấu hình Gmail 6/0/0/0 (SMTP mock, không gửi thư thật); FE build 4637 modules, client 15/0/0/0. Source `2f21c75`, checkout dirty; Gmail xác thực/gửi thật chưa kiểm vì thiếu credential |

**Revision:** các lượt J/K/M và lượt đầu chạy trên `d04c13a` dirty; L và browser cuối trên `101912f` dirty. Source kiểm thử đã lưu không đổi ở backend `66e6586`, FE `4e020e1`, scripts `edb10cb`; tài liệu contract `40590cf`. Chưa có CI run cho revision mới; chỉ `LOCAL_VERIFIED`, không cấp gate. ScannerBoundary từng có 2 lượt fail503 lúc JDK khởi động lạnh; sửa handshake fixture (không tăng timeout production), sau đó full37 và full38 PASS; không dùng retry che lỗi.

**T — Timeline, 05/11/2026:** workspace `91f15aa` dirty, Node 24.21.0/Chromium, Gateway/Catalog/PostgreSQL thật. `test:browser:trip:timeline` 11 nhóm/0 failure/0 page error, gồm draft không hợp lệ ở một item trong khi item khác lưu, lỗi503 có điều khiển và xung đột phiên bản; `test:gateway:trip:timeline` 5 nhóm/0 failure, có cleanup synthetic fixture. Build FE PASS 4639 modules, `test:contracts` 15/0/0/0; platform checksum/policy 12/0/0/0. Bundle collection vẫn FAIL (F-48); chưa CI/gate.

| Service | ✅ Hoàn thiện | 🟡 Đã nối, chưa kiểm đủ | ❌ Lỗi | ⚪ Chưa thực hiện | ⏸️ Hoãn | ➖ Không áp dụng | Tổng |
|---|---|---|---|---|---|---|---|
| Identity | 19 | 3 | 0 | 0 | 0 | 1 | 23 |
| Catalog | 64 | 2 | 0 | 0 | 0 | 0 | 66 |
| Community | 30 | 0 | 0 | 0 | 0 | 0 | 30 |
| Trip | 28 | 0 | 0 | 0 | 0 | 3 | 31 |
| Ingestion | 14 | 0 | 0 | 0 | 0 | 0 | 14 |
| Intelligence | 0 | 0 | 0 | 0 | 14 | 0 | 14 |
| **Tổng (Candidate)** | **155** | **5** | **0** | **0** | **14** | **4** | **178** |

*Bảng tổng nhóm Extension ngoài 178 API candidate P00 (chi tiết từng dòng ngay trong các mục bên dưới):*

| Nhóm Extension | ✅ Hoàn thiện | 🟡 Đã nối, chưa kiểm đủ | ❌ Lỗi | ⚪ Chưa thực hiện | ⏸️ Hoãn | ➖ Không áp dụng | Tổng |
|---|---|---|---|---|---|---|---|
| Social Auth (Identity — PR #12, #17) | 0 | 3 | 0 | 0 | 0 | 0 | 3 |
| Recommendation Ranking (Intelligence — PR #8) | 6 | 3 | 0 | 0 | 0 | 0 | 9 nhóm |
| Business KYB/KYC, Place Contribute & Moderation (Identity + Catalog + Community) | 0 | 11 | 0 | 0 | 0 | 0 | 11 nhóm |
| **Tổng (Extension)** | **6** | **17** | **0** | **0** | **0** | **0** | **23** |

#### Identity

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `POST /auth/register` | 🟡 Đã nối, chưa kiểm | Chính sách mới 05/11/2026: ACTIVE ngay, không gửi email; browser-registration PASS với API stub, chưa kiểm Gateway/DB thật (F-45) |
| `POST /auth/login` | 🟡 Đã nối, chưa kiểm | Đăng ký xong chuyển form login, giữ email, mật khẩu trống; browser-registration PASS với API stub, chưa kiểm Gateway/DB thật (F-45) |
| `POST /auth/refresh` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `POST /auth/logout` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `POST /auth/verify-email` | ✅ Hoàn thiện | `test:browser:auth-recovery`: 13/0/0/0; FE → Gateway → Identity/PostgreSQL/Mailpit thật, gồm gửi lại sau cooldown và mã cũ bị từ chối. Source `2f21c75`, chạy dirty; SMTP Gmail thật chờ F-44 |
| `POST /auth/resend-verification` | ✅ Hoàn thiện | `test:browser:auth-recovery`: 13/0/0/0; FE → Gateway → Identity/PostgreSQL/Mailpit thật, gồm gửi lại sau cooldown và mã cũ bị từ chối. Source `2f21c75`, chạy dirty; SMTP Gmail thật chờ F-44 |
| `POST /auth/forgot-password` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `POST /auth/reset-password` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /me` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `PATCH /me` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `PUT /me/password` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /me/preferences` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `PUT /me/preferences` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /preference-options` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /me/sessions` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `DELETE /me/sessions/{session_id}` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /me/notifications` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `PATCH /me/notifications/{notification_id}/read` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `POST /me/deletion-requests` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /admin/users` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `PATCH /admin/users/{user_id}/status` | 🟡 Đã nối, chưa kiểm | Mở khóa theo cùng cấu hình xác minh email; chưa kiểm Gateway/DB thật (F-45) |
| `PUT /admin/users/{user_id}/roles` | ✅ Hoàn thiện | Tài khoản / thông báo / quản trị user · Bằng chứng A/F/G/H |
| `GET /.well-known/jwks.json` | ➖ Không áp dụng | Gateway dùng nội bộ, FE không gọi |

*Extension Social Auth (ngoài 178 API candidate P00, đã merge [PR #12](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/12) `0596dc6` & [PR #17](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/17) `aa4dd05`):*

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `POST /auth/social` | 🟡 Đã nối, chưa kiểm đủ | `SocialAuthService` + `AuthController` (Google ID token / Facebook access token); unit 6/0/0/0, controller 2/0/0/0, CI P01 `service (identity)` PASS đến `46403347429` (`8e51b12`); chưa có Playwright E2E OAuth thật |
| `POST /auth/social/google` | 🟡 Đã nối, chưa kiểm đủ | Tài khoản: nút chính thức Google GIS (`renderButton`) + `GoogleSignInDialog` + COOP `_headers` (PR #17); FE contract 18/0/0/0 PASS (`8e51b12`), probe Gateway/Neon thật trả 401 đúng với token giả; cần kiểm OAuth tương tác thật (lưu ý đăng ký origin `http://127.0.0.1:5173` / `http://localhost:5173` / `https://smarttravel-vn.pages.dev` trên Google Cloud Console) |
| `POST /auth/social/facebook` | 🟡 Đã nối, chưa kiểm đủ | Tài khoản: Facebook JS SDK (`FB.login`); FE contract 18/0/0/0 PASS, backend verifier + unit/controller/Gateway PASS; cần `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` để kiểm live |

#### Catalog

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `GET /admin/places` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/places` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G; `test:browser:map` 8/0/0/0 qua Gateway/DB thật, tạo địa điểm kiểm tra có địa chỉ rồi archive khi kết thúc (03/11/2026) |
| `GET /admin/places/{place_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/places/{place_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G; `test:browser:map` 8/0/0/0: chọn địa chỉ gợi ý, chỉnh ghim, lưu và đọc lại đúng address/latitude/longitude qua Gateway; geocoder fixture có kiểm soát (03/11/2026) |
| `DELETE /admin/places/{place_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /places` | ✅ Hoàn thiện | Khám phá · `browser-demo-data.mjs`: tìm/lọc, phân trang và public list qua Vite/Gateway P02; 29 địa điểm có tên, không còn legacy public (03/11/2026). `browser-filters.mjs` 29/0/0/0; ca Gateway thật gửi tỉnh + khu vực và xác nhận địa điểm trong khu vực là tập con kết quả tỉnh. Contract/CI + N1 review còn theo F-15 Bổ sung địa chỉ: `test:browser:map` 8/0/0/0 qua Gateway/PostGIS thật, tìm không dấu sau khi lưu và mở đúng ghim; tra Photon thật trên browser trả 5 gợi ý Cầu Rồng (03/11/2026). |
| `GET /places/{place_id}` | ✅ Hoàn thiện | Chi tiết điểm đến · `browser-demo-data.mjs`: trang Văn Miếu hiển thị mô tả/giá/điểm và dữ liệu thật qua Gateway P02 (03/11/2026). Contract/CI + N1 review còn theo F-15 |
| `PUT /admin/places/{place_id}/status` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/geographic-units` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/geographic-units` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/geographic-units/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/geographic-units/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/geographic-units/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /geographic-units` | ✅ Hoàn thiện | Khám phá · seed Catalog có 6 tỉnh và 12 đơn vị con dùng làm khu vực du lịch minh họa; browser filters kiểm selector theo quan hệ cha–con qua Gateway (03/11/2026) |
| `GET /admin/destinations` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/destinations` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/destinations/{destination_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/destinations/{destination_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/destinations/{destination_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /destinations` | ✅ Hoàn thiện | Khám phá · 12 khu vực du lịch con có phạm vi gắn với 6 tỉnh; dropdown chỉ hiện khu vực thuộc tỉnh đang chọn; ca Gateway thật Đà Nẵng → Hội An hẹp hơn kết quả tỉnh (03/11/2026) |
| `GET /admin/categories` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/categories` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/categories/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/categories/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/categories/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /categories` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/tags` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/tags` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/tags/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/tags/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/tags/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /tags` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/amenities` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/amenities` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/amenities/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/amenities/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/amenities/{id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /amenities` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/offerings` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/offerings` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /admin/offerings/{offering_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /admin/offerings/{offering_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /admin/offerings/{offering_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /offerings` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /places/{place_id}/offerings` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /businesses` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /businesses` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /businesses/{business_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /businesses/{business_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /businesses/{business_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /businesses/{business_id}/members` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /businesses/{business_id}/members` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `GET /businesses/{business_id}/members/{member_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `PATCH /businesses/{business_id}/members/{member_id}` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `DELETE /businesses/{business_id}/members/{member_id}` | ✅ Hoàn thiện | Doanh nghiệp · B: chủ sở hữu tự xóa →422, membership vẫn còn; nhánh bảo vệ đúng |
| `POST /businesses/{business_id}/verification` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /businesses/{business_id}/claims` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /claims/{claim_id}/change-requests` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/claims/{id}/review` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/change-requests/{id}/review` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/business-verifications/{id}/review` | ✅ Hoàn thiện | Khám phá / Catalog admin / doanh nghiệp / kiểm duyệt · Bằng chứng B/C/E/G |
| `POST /admin/media/{id}/review` | 🟡 Đã nối, chưa kiểm đủ | Admin media · D: REJECT202; APPROVE503 đúng khi thiếu scanner, chưa xác nhận clean→APPROVED (F-14) |
| `POST /media` | ✅ Hoàn thiện | Review: upload ảnh thật201 PENDING, anonymous401 · D; extension |
| `POST /admin/media` | ✅ Hoàn thiện | Admin media: upload201, invalid PNG400 · D; extension |
| `GET /admin/media/{id}` | ✅ Hoàn thiện | Admin media: đọc metadata PENDING/REJECTED · D; extension |
| `GET /media/{id}` | 🟡 Đã nối, chưa kiểm đủ | Ảnh qua media_keys · D: quarantine404; chưa xác nhận approved200 với scanner thật (F-14), extension |

#### Community

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `GET /places/{place_id}/reviews` | ✅ Hoàn thiện | Đánh giá điểm đến · `browser-demo-data.mjs`: chi tiết Văn Miếu hiển thị review đã duyệt, tác giả và rating projection qua Gateway P02 (03/11/2026). Contract/CI + N1 review còn theo F-15 |
| `POST /places/{place_id}/reviews` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PATCH /reviews/{review_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `DELETE /reviews/{review_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /reviews/{review_id}/reports` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /me/favorites` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PUT /me/favorites/{place_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `DELETE /me/favorites/{place_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /me/collections` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /me/collections` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /me/collections/{collection_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PATCH /me/collections/{collection_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `DELETE /me/collections/{collection_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /collections/{collection_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /collections/{collection_id}/items` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /collections/{collection_id}/items` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /collections/{collection_id}/items/{item_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PATCH /collections/{collection_id}/items/{item_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `DELETE /collections/{collection_id}/items/{item_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PUT /collections/{collection_id}/items/order` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /contributions` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /me/contributions` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `PATCH /contributions/{contribution_id}` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /contributions/{contribution_id}/withdraw` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /admin/reviews` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /admin/reviews/{id}/moderate` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /admin/contributions` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /admin/contributions/{id}/moderate` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `GET /admin/reports` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |
| `POST /admin/reports/{id}/moderate` | ✅ Hoàn thiện | Đánh giá / yêu thích / bộ sưu tập / đóng góp / kiểm duyệt · Bằng chứng C/E/F |

#### Trip

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `GET /me/trips` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /me/trips` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `PATCH /trips/{trip_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `DELETE /trips/{trip_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `PUT /trips/{trip_id}/state` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/destinations` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /trips/{trip_id}/destinations` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/destinations/{segment_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `PATCH /trips/{trip_id}/destinations/{segment_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `DELETE /trips/{trip_id}/destinations/{segment_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/days` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /trips/{trip_id}/days` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/days/{day_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `PATCH /trips/{trip_id}/days/{day_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `DELETE /trips/{trip_id}/days/{day_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/days/{day_id}/items` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /trips/{trip_id}/days/{day_id}/items` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/days/{day_id}/items/{item_id}` | ➖ Không áp dụng | Timeline đọc danh sách item; API vẫn giữ tương thích |
| `PATCH /trips/{trip_id}/days/{day_id}/items/{item_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `DELETE /trips/{trip_id}/days/{day_id}/items/{item_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `PUT /trips/{trip_id}/days/{day_id}/items/order` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/transfers` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /trips/{trip_id}/transfers` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/transfers/{transfer_id}` | ➖ Không áp dụng | Timeline dùng danh sách chặng; API vẫn giữ tương thích |
| `PATCH /trips/{trip_id}/transfers/{transfer_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `DELETE /trips/{trip_id}/transfers/{transfer_id}` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `POST /trips/{trip_id}/route-estimates` | ➖ Không áp dụng | Timeline tính tuyến nền qua chặng tự động; API vẫn giữ tương thích |
| `POST /trips/{trip_id}/snapshots/refresh` | ✅ Hoàn thiện | Chuyến đi: chi tiết, lịch trình, chặng và di chuyển · Bằng chứng E |
| `GET /trips/{trip_id}/days/{day_id}/travel-legs` | ✅ Hoàn thiện | Timeline và bản đồ theo dõi chặng tự động · Bằng chứng T |
| `PATCH /trips/{trip_id}/days/{day_id}/travel-legs/{leg_id}` | ✅ Hoàn thiện | Đổi phương tiện và thử tính lại ngay trên timeline · Bằng chứng T |

#### Ingestion

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `GET /admin/data-sources` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `POST /admin/data-sources` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `GET /admin/data-sources/{source_id}` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `PATCH /admin/data-sources/{source_id}` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `DELETE /admin/data-sources/{source_id}` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `PATCH /admin/data-sources/{source_id}/policy` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `POST /admin/data-sources/{source_id}/import-jobs` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `GET /admin/import-jobs/{job_id}` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `GET /admin/import-jobs/{job_id}/items` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `GET /admin/import-jobs/{job_id}/errors` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `GET /admin/import-jobs/{job_id}/candidates` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `POST /admin/import-jobs/{job_id}/retry` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `POST /admin/import-jobs/{job_id}/cancel` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |
| `POST /admin/import-items/{item_id}/decision` | ✅ Hoàn thiện | Quản trị nguồn, policy, import và quyết định ứng viên · Bằng chứng B/C/G |

#### Intelligence

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `POST /recommendations` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /interactions/batch` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `GET /me/interactions` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `DELETE /me/interactions` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/datasets` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `GET /admin/datasets/{dataset_id}` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/training-jobs` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `GET /admin/training-jobs/{job_id}` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/training-jobs/{job_id}/cancel` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `GET /admin/models` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `GET /admin/models/{model_id}/metrics` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/models/{model_id}/validate` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/models/{model_id}/deploy` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |
| `POST /admin/models/{model_id}/rollback` | ⏸️ Hoãn (AI) | Ẩn khi `VITE_AI_ENABLED=false` |



#### Intelligence (Extension Recommendation Ranking — bật mặc định FE `VITE_AI_ENABLED !== 'false'`, Gateway `AI_ENABLED=true`)

Các endpoint mở rộng ngoài 178 API candidate gốc (không phá vỡ contract `POST /recommendations` v1); tổng **9 nhóm endpoint (6 ✅ · 3 🟡)**. CI P02 (`45350347056`, `af09490`) kiểm đồng thời kill-switch non-AI (`VITE_AI_ENABLED=false` → 0 request `/api/intelligence`) và smoke AI mặc định (`test:browser:ranking:smoke` PASS):

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `POST /recommendations/rank` | ✅ Hoàn thiện | `/goi-y` (`RecommendationSection`) · `test:browser:ranking` **13/13 PASS** (`p50=307.4ms`, `p95=423.6ms`, `nonFallback=20/20` trên Neon cloud) + CI P02 `45350347056` (`browser-ranking-smoke.mjs` 200 PASS) |
| `GET /recommendations/stats` | ✅ Hoàn thiện | `/goi-y` hero counters thật · `test:browser:ranking` 13/13 PASS + CI P02 `45350347056` |
| `POST /recommendations/impressions` | ✅ Hoàn thiện | `/goi-y` `IntersectionObserver` (≥50%, ≥400ms, dedup) · `test:browser:ranking` 202 PASS |
| `POST /recommendations/feedback` | ✅ Hoàn thiện | `/goi-y` nút Phù hợp / Không phù hợp & click · `test:browser:ranking` 202 PASS |
| `POST /admin/ranking/playground` | ✅ Hoàn thiện | `/quan-tri` Tab A Playground (có A/B compare, không ghi vào analytics) · `test:browser:ranking` 13/13 PASS + CI P02 `45350347056` (`AdminRankingDashboard` mounted) |
| `GET/POST /admin/ranking/datasets/**` | 🟡 Đã nối, chưa kiểm đủ | `/quan-tri` Tab B Human Labeling Workbench · đã kiểm API `create-labeling-pool` (11 truy vấn / 85 ứng viên nhãn trống), `seed-fixture` 201, DB integration test split-leakage & `test:browser:ranking` 13/13 PASS; chưa chạy full UI import CSV trên browser |
| `GET/POST /admin/ranking/evaluations/**`, `/tuning/**` | 🟡 Đã nối, chưa kiểm đủ | `/quan-tri` Tab C Evaluation & Tuning · đã kiểm API start eval 202, guardrail chặn synthetic tuning 400, unit/eval tests PASS; chưa có dataset nhãn người thật (`F-55`) |
| `GET/POST /admin/ranking/configs/**`, `/cf/**`, `/deployments/**`, `/projections/sync` | 🟡 Đã nối, chưa kiểm đủ | `/quan-tri` Tab D Registry & Rollback · đã kiểm API sync 200, CF job 202, DB concurrent activation/rollback test PASS |
| `GET /admin/ranking/analytics` | ✅ Hoàn thiện | `/quan-tri` Tab E Operational Analytics (loại `is_admin_test=true`) · `test:browser:ranking` 13/13 PASS |

#### Extension Business KYB/KYC & Place Contribute (ngoài 178 API candidate gốc, đã merge [PR #15](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/15) `927aafa`, CI P01/P02 PASS trên `8e51b12`)

| API | Trạng thái kết nối | Màn hình FE / ghi chú |
|---|---|---|
| `POST /api/v1/auth/kyc-documents` | 🟡 Đã nối, kiểm stub browser + DB test | `/tai-khoan` (SignUp `BUSINESS` upload Giấy phép ĐKDN PDF/JPG/PNG ≤ 10MB) · `BusinessKycDatabaseTests` PG 16 Docker PASS + `browser-kyc-contribute.mjs` PASS; chờ kiểm E2E qua stack Gateway P02 đầy đủ |
| `GET /api/v1/kyc-documents/{id}` · `GET /api/v1/admin/kyc-documents/{id}` | 🟡 Đã nối, kiểm DB test | `/kiem-duyet` & `/quan-tri` xem/tải Giấy phép ĐKDN · `BusinessKycDatabaseTests` PG 16 Docker PASS |
| `GET /api/v1/me/kyc-status` | 🟡 Đã nối, kiểm stub browser + DB test | `AuthProvider` & `/dong-gop` đồng bộ `accountType`/`kycStatus` tức thì không cần đăng nhập lại · `browser-kyc-contribute.mjs` PASS |
| `GET /api/v1/admin/businesses` · `PATCH /api/v1/admin/businesses/{id}/kyc-status` | 🟡 Đã nối, kiểm stub browser + DB test | `/kiem-duyet` & `/quan-tri` Tab Duyệt Doanh nghiệp (`APPROVED` / `REJECTED` + lý do) · `BusinessKycDatabaseTests` + `browser-kyc-contribute.mjs` PASS |
| `POST /api/v1/places/contribute/upload` · `GET /api/v1/contribute-files/{id}` · `GET /api/v1/contribute-licenses/{id}` | 🟡 Đã nối, kiểm stub browser + PostGIS test | `/dong-gop` upload tối đa 10 ảnh & giấy phép chi nhánh · `PlaceContributeDatabaseTests` PostGIS Docker PASS |
| `POST /api/v1/places/contribute` · `GET /api/v1/places/contribute/mine` | 🟡 Đã nối, kiểm stub browser + PostGIS test | `/dong-gop` (`ROLE_USER` → `PENDING_APPROVAL`; `ROLE_BUSINESS` chưa duyệt → `403`, đã duyệt `APPROVED` → `PUBLISHED` trực tiếp + PostGIS `GEOGRAPHY(Point, 4326)`) · `PlaceContributeDatabaseTests` + `browser-kyc-contribute.mjs` PASS |
| `GET /api/v1/admin/places/contributions` · `PATCH /api/v1/admin/places/{id}/status` | 🟡 Đã nối, kiểm Gateway live + PostGIS test | `/kiem-duyet` & `/quan-tri` Tab Duyệt Bài đóng góp (`authorType=USER\|BUSINESS\|ALL`, `hasBranchLicense`, xem giấy phép cơ sở `branch_license_url`) · `PlaceContributeDatabaseTests` + `browser-kyc-contribute.mjs` PASS |
| `PATCH /api/v1/admin/places/{id}/approve` | 🟡 Đã nối, kiểm stub browser + PostGIS test | `/kiem-duyet` Drawer **Sửa nhanh & Duyệt** (`ApprovePlaceRequest`, `@Transactional` cập nhật PostGIS `GEOGRAPHY(Point, 4326)`, validate `geographicUnitId != null`, giữ ảnh chọn lọc, chuyển `PUBLISHED`) · `PlaceContributeDatabaseTests` + `browser-kyc-contribute.mjs` PASS |
| `GET /api/v1/admin/users/search` | 🟡 Đã nối, kiểm Gateway live + PG test | `/quan-tri` (`AdminUsersPanel`) tìm theo email/tên, lọc `role`/`status`, hiển thị email · `BusinessKycDatabaseTests` + Gateway live Neon PASS |
| `GET /api/v1/me/notifications?rich=true` · `POST /internal/v1/notifications` | 🟡 Đã nối, kiểm stub browser + PG test | `/thong-bao` hiển thị thông báo đăng bài, duyệt/từ chối KYC & Contribute/Review kèm lý do · `BusinessKycDatabaseTests` + `browser-kyc-contribute.mjs` PASS |
| `POST /api/v1/reviews/{id}/media` · `GET /api/v1/review-media/{mediaId}` · `GET /api/v1/admin/review-media/{mediaId}` · `POST /api/v1/admin/review-media/{mediaId}/moderate` · `GET /api/v1/admin/reviews/queue` · `GET /api/v1/admin/reports?rich=true` | 🟡 Đã nối, kiểm Gateway live + MongoDB test | `/kiem-duyet` xem/duyệt ảnh đính kèm `review_media`, lọc `approved-history` (`APPROVED`) kèm nút ẩn trực tiếp (`HIDE`), nút `Ẩn đánh giá` trên Báo cáo vi phạm (`RESOLVED` + ẩn review gốc) + trả `reporter_id`/`created_at` · `CommunityDatabaseTests` 11/0/0/0 + Gateway live Atlas PASS |

## 10. Vấn đề đang mở

| ID | Mức | Phase | Vấn đề | Người xử lý | Trạng thái |
|---|---|---|---|---|---|
| F-01 | Cao | P01/P02 | Identity chưa nhận `catalog.contribution.applied/rejected.v1` và `intelligence.model.deployed.v1` dù registry khai báo; message bị bỏ trong môi trường kết nối | N1 + N2 | OPEN |
| F-02 | Trung bình | P00 | 11 endpoint ngoài candidate contract: 9 endpoint cũ và `POST /media`, `GET /admin/media/{id}` (và các extension Social Auth, Recommendation Ranking, Business KYB/KYC & Place Contribute). Media đã có tài liệu extension và kiểm thử, chưa freeze/duyệt phiên bản mới | N1, N2 | OPEN |
| F-03 | Thấp | P01 | Seed category chưa có `homestay` | N1 | OPEN |
| F-04 | Thấp | P03 | Tìm alias dùng `LIKE '%q%'`, không có index trigram | N1 | OPEN |
| F-05 | Trung bình | P00 | Gate P00 chưa đóng nhưng P01–P04 đã triển khai/merge | Điều phối | OPEN |
| F-06 | Trung bình | P02 | Chưa có object storage dùng chung hoàn toàn (Catalog đã có Cloudinary tùy chọn từ PR #7, Community/Identity keys trên Azure B1 dùng Azure File Shares, local vẫn dùng Docker volume) và chưa có distributed tracing | N1 | PARTIAL |
| F-07 | Trung bình | P02/P03 | Chưa test tương thích schema cũ/mới | Owner producer/consumer | OPEN |
| F-09 | Trung bình | P01/P02 | PR #14–#17 (repo cũ) không có run ID CI riêng; đã có CI đầy đủ cho cây file hiện tại đến `8e51b12` | Người merge | PARTIAL |
| F-14 | Cao | P00/P03 | Đã có upload user/admin, metadata, public read approved ở Gateway/provider; kiểm thử P02 upload/quarantine/reject PASS. Thiếu scanner thật để xác nhận APPROVE và public200; chưa có media version/If-Match và upload idempotency replay như candidate. Người dùng 30/10/2026 xác nhận chưa có scanner, tiếp tục dữ liệu P02; không bypass quarantine | N1 + N2; người dùng cung cấp scanner | PARTIAL |
| F-15 | Trung bình | P00/P02 | Place representation và OpenAPI/schema có `name_en`, `address`, `description`, `price_min/max`, `rating_avg`, `review_count`; Review có `author_name` tùy chọn. Trên `main` `8e51b12`, `python backend/platform/validate_contracts.py` PASS (`184 HTTP / 23 event / 1 additive`, SHA-256 manifest khớp) và CI P01/P02 PASS (`46403347429`/`46403347336`). Giữ PARTIAL chờ N1 review thống nhất phiên bản contract tiếp theo. `media_keys` FE đang dùng; giá Offering null không tự gán 0 | N1 | PARTIAL |
| F-16 | Trung bình | P00 | Thiếu API liệt kê hàng chờ duyệt cho admin (claim, yêu cầu sửa, xác minh doanh nghiệp, media) và cho doanh nghiệp (claim của mình); màn admin doanh nghiệp cũ vẫn phải nhập ID tay (lưu ý: luồng mới Business KYB/KYC PR #15 đã có `GET /api/v1/admin/businesses` & `GET /api/v1/admin/places/contributions`) | N1 | OPEN |
| F-17 | Trung bình | — | Plan chưa có scope di động: push/device token, deep link email, lưu token trên thiết bị, ảnh thu nhỏ/CDN | Người dùng quyết định | OPEN |
| F-19 | Thấp | — | Plan lệch: còn ô `[x]` trong `plan/`; "Reviewer: A–F" thay vì N1/N2; SLO Basic recommendation P03 (< 800 ms) khác P00 (≤ 1 giây). Đã đồng bộ dòng Trạng thái các file `plan/` chính theo progress; hướng dẫn song song cũ cần đọc theo quyết định Basic trước ML tại P00 | Điều phối | OPEN |
| F-20 | Trung bình | P03 | Chưa có dữ liệu du lịch/media production có giấy phép. Người dùng xác nhận 30/10/2026 tiếp tục kiểm thử bằng P02 (và bộ 200 địa điểm OSM + Cloudinary PR #7); không coi dữ liệu tổng hợp là dữ liệu production đã cấp phép | N1 + người dùng cung cấp nguồn | OPEN |
| F-21 | Trung bình | P03 | Lighthouse preview production local: Performance 80, LCP 4,0 s (mục tiêu < 2,5 s) trên UI editorial (nhánh FE ghi là F-15, đánh số lại vì trùng ID) | N2 | OPEN |
| F-24 | Thấp | P03 | Đã cập nhật browser-nonai và thêm suite nghiệp vụ cho UI hiện tại; code FE cũ không còn dùng và clay-ui-check cũ chưa dọn. Không ảnh hưởng entry hiện tại `src/app/App.tsx` | N2 | PARTIAL |
| F-25 | Trung bình | P00/P01 | OpenAPI `POST /api/v1/interactions/batch` khai báo `security: []` nhưng `SecurityConfiguration` Intelligence yêu cầu `intelligence:write`; chưa thống nhất contract/provider security. Khảo sát tĩnh tại `89eb8cb`, chưa thay code/quyền | N2 + N1 review contract | OPEN |
| F-26 | Trung bình | P01/P03 (AI) | `BasicRepository.candidates` lấy 1.000 PUBLISHED theo UUID trước bộ lọc, có thể bỏ sót ứng viên hợp lệ; `persist` lấy `data_as_of` max trên candidate pool, chưa phản ánh freshness bảo thủ của kết quả thực dùng. Khảo sát tĩnh `BasicRepository.java:86,115` tại `89eb8cb`; cần regression >1.000 place và mixed freshness trong RC-G1-08/11, chưa có runtime evidence | N2 + N1 review | OPEN |
| F-32 | Cao | P02/P04 | Token service-to-service do `p02.py` (`workload()`) tự ký bằng khóa riêng của Identity, TTL 24 giờ, nhúng tĩnh vào env/property (`intelligence.catalog-token`…); hết hạn phải chạy `p02.py renew`, script triển khai giữ khóa ký JWT. Khảo sát tĩnh `c7ea5ba` | N1 (Identity) + N2 | PARTIAL: đã sửa ở P04-CS-03, CI P01/P02 PASS trên `main` (`46403347429`/`46403347336` tại `8e51b12`), chờ N1/N2 review bảo mật |
| F-33 | Trung bình | P02/P03 | Mỗi request có token người dùng gọi Identity đồng bộ 2 lần (Gateway `PrincipalExchangeFilter` + `LiveSessionValidator` ở 5 service), không cache, fail-closed: Identity chậm/sập làm mọi chức năng cần đăng nhập ở cả 6 service lỗi. Khảo sát tĩnh `c7ea5ba` | N1 + N2 | PARTIAL: P04-CS-07 cache phía service, còn 1 lần gọi/request ở Gateway; Identity vẫn là điểm lỗi duy nhất cho request đã đăng nhập (giữ thu hồi tức thời), cần N1/N2 quyết định có cache exchange ở Gateway hay không |
| F-34 | Trung bình | P04 | Không có compose triển khai hoàn chỉnh: `backend/platform/cloud/compose.yaml` thiếu Gateway và RabbitMQ; stack P02 chỉ dựng được qua compose sinh động bởi `p02.py`, port bind loopback. Xử lý theo mục 8.1 & 8.2 | N1 | PARTIAL: đã chuẩn hóa `docker-compose.yml` + Neon/Atlas (`P04-CS-09/10`) và triển khai production Plan B1 trên Azure ACA + CloudAMQP + Cloudflare Pages (PR #13 `7197adc`, deploy `46403336652` PASS); còn rà soát TLS/mTLS giao tiếp nội bộ giữa các Container Apps khi đóng P04 |
| F-35 | Thấp | P00 | Skeleton monolith thừa từ commit đầu: `backend/pom.xml` (artifact `demo`, JPA/Redis/Spring AI) và `backend/src/com/example/demo`, không thuộc service nào | N1 | OPEN |
| F-38 | Thấp | P02/P04 | Request đầu tiên qua Gateway ngay sau `docker compose up --wait` có thể vượt `response-timeout` 2 s của Gateway (lần chạy 05/11/2026: `p02.py smoke` 504 `GATEWAY_TIMEOUT` ở login đầu tiên, chạy lại 13/13 PASS; 2 lần chạy, 1 lần FAIL). Trên cloud Plan B1 đã tăng timeout cold-start; local vẫn cần warm-up hoặc timeout riêng cho route Identity | N2 | OPEN |
| F-39 | Trung bình | P02/P04 | Đã chuyển dữ liệu lên Neon/Atlas (`P04-CS-10`) và triển khai live Plan B1 (`https://smarttravel-vn.pages.dev`, 8/8 smoke HTTP 200). Chưa chạy full Playwright browser suite trên domain cloud production và chưa kiểm máy dev thứ hai | N1 + N2 | PARTIAL |
| F-41 | Trung bình | P02/P03 | PR #3 có hai lượt P02 FAIL: run 42185847207 (`90cc4d5`) và 42188156510 (`d47b6ed`), cùng PATCH Catalog đầu tiên trong `slow_consumer_backpressure` trả 503. Chẩn đoán lượt hai: `AnnotatedConnectException`, không phải timeout/HTTP status; không log token/credential. Giữ nguyên timeout 3 s, fail-closed và không retry mutation. Gateway test Java 21.0.11 23/0/0/0 kiểm mapping/log an toàn. Lượt ba 42189700759 (`1e54b37`) FAIL sớm ở lệnh phục hồi broker bằng `start --wait`, báo `RuntimeError`, chưa tới kiểm backpressure. Đã bỏ bước Docker wait dư thừa: chỉ `compose start` container cũ, sau đó vẫn chờ readiness ứng dụng có deadline qua `disrupted()`; kiểm Identity container ID không đổi và giữ build target nhất quán cả job. Chưa chứng minh đổi build target là nguyên nhân (config hash Identity bằng nhau). Python 3.14.2: resilience unit 10/0/0/0; P03 tooling trước chỉnh wait 99/0/0/1, skip symlink Windows. P00/P01/P03 PASS trên `d47b6ed` và `1e54b37` | N1 + N2 | OPEN: P02 run 42190791665 PASS trên `0b14e46` (và liên tục PASS đến `46403347336` trên `8e51b12`); giữ lịch sử FAIL, chưa chứng minh nguyên nhân gốc; không nâng gate/ACCEPTED |
| F-42 | Trung bình | P02 | Sandbox import job có 4 item (`APPLIED`×2, `NEEDS_REVIEW`, `FAILED`), chưa có item trùng riêng. Ngoài ra `PipelineService.publicItemStatus` đổi nội bộ `DUPLICATE` thành `APPLIED` và `SKIPPED` thành `APPLIED` (trừ `REVIEW_REJECTED`), nên API/UI không phân biệt trùng với ghi thành công; chưa thể kiểm scenario trùng qua màn hiện tại | N1 | OPEN |
| F-44 | Cao | P01/P02 | Đã sửa khôi phục xác minh/email hết hạn, chống gửi dồn và chuyển bước FE (`2f21c75`), kiểm local BE/Gateway/browser/SMTP Mailpit PASS (mục 9/O/P). PR #17 (`aa4dd05`) đã thêm `backend/platform/configure_gmail.py` (`test_configure_gmail.py` 4/0/0/0 PASS), nối biến/secret Gmail SMTP & Google OAuth vào `deploy-b1.yml`, `deploy_b1.py`, `AccountPanel.tsx` (`VITE_EMAIL_VERIFICATION_REQUIRED`) và `frontend/public/_headers` (COOP). Thiếu: xác nhận gửi/nhận email thật end-to-end trên production và kiểm OAuth tương tác thật; chưa N1/N2 review | Người dùng kiểm thực tế; N1/N2 review | PARTIAL |
| F-45 | Trung bình | P01/P02 | Chính sách đăng ký mới mặc định bỏ xác minh email ở local (`IDENTITY_EMAIL_VERIFICATION_REQUIRED=false`), trong khi production Gmail SMTP bật xác minh (`VITE_EMAIL_VERIFICATION_REQUIRED=true`); cần kiểm E2E trên Gateway/DB thật cho cả 2 chế độ và đồng bộ suite smoke/recovery | Codex + N1/N2 review | PARTIAL |
| F-48 | Trung bình | P02 | Suite collection trong workspace trước đây gặp `POST /collections/{id}/items` 503 (log Community báo workload token tới Catalog thất bại); Timeline browser/Gateway riêng PASS; không coi bundle Trip/collection PASS trên local nếu chưa chạy lại sạch | N1/N2 + Codex | OPEN |
| F-54 | Trung bình | P01/CI | Job CI `platform` (`npm audit --audit-level=high` trước đó) FAIL ở devDependency chuyển tiếp `picomatch <= 4.0.7` (GHSA-fc5q-39xc-vjpf qua `vite -> tinyglobby/fdir -> picomatch`, chưa có bản vá trên npm). Theo quyết định người dùng ngày 18/11/2026, commit `5752a5f` đổi `platform` CI audit sang `npm audit --omit=dev --audit-level=high` (runtime/production 0 lỗ hổng); đã merge PR #7 (`650550c`) và CI `platform` PASS đến `46403347429` (`8e51b12`), tiếp tục theo dõi bản vá upstream devDependency | N2 | PARTIAL |
| F-55 | Trung bình | P02/P03 (Ranking) | Đã xử lý xong 3/4 hạng mục kỹ thuật + CI: nối thời tiết thật `OpenMeteoWeatherAdapter` (1 lần/origin, cache 15 phút), hạ độ trễ Neon cloud từ `p95=898.5ms` xuống `p50=307.4ms / p95=423.6ms` (đạt `< 800ms`), chạy xong `test-local.py --transport` `58/0/0/0`, CI 12/12 PASS trên PR #8 `af09490` (và tiếp tục PASS đến `8e51b12`), và khởi tạo bộ `Human Evaluation Benchmark Pool` (11 truy vấn: 6 `VALIDATION`, 5 `TEST`, 85 ứng viên từ DB thật, nhãn trống). Còn lại duy nhất điều kiện nghiệp vụ: chờ người dùng chấm nhãn 0–3 / `? Không đủ thông tin` trên Tab B `/quan-tri`, sau đó tuning `VALIDATION` và đánh giá độc lập `TEST` kèm xác nhận reviewer trước khi xét nâng từ `UNVALIDATED` / `QUALITY_PENDING` | N2 + người dùng chấm nhãn | PARTIAL |
| F-56 | Thấp | Chore | Tệp thừa `df` ở thư mục gốc repo (17 dòng đầu ra lệnh `git branch`) bị commit nhầm trong [PR #15](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/15) (`0df6a41`); cần xóa trong PR dọn dẹp tiếp theo | N1/N2 | OPEN |

Đã đóng (rà soát 08/12/2026 trên `main` `8e51b12`): F-36 (Trung bình, P02/P03, N2: đã sửa `545e2b1`, CI P02 PASS liên tục đến `46403347336` trên `8e51b12`), F-37 (Thấp, P02, N2: cổng DB tùy chọn qua `docker-compose.db-ports.yml` tại `545e2b1`, CI P01/P02 PASS đến `8e51b12`), F-43 (Cao, P00/P01, N1: lỗi `CatalogProviderTests` ngày 03/11/2026 chỉ phát sinh trên checkout dirty `ca83db7` khi schema event đang sửa dở; trên `main` `8e51b12`, `catalog.place.upserted.v1.schema.json` khớp `CatalogRepository.emit`, `validate_contracts.py` PASS 184/23 và CI P01 `service (catalog)` PASS tại `46403347429` — việc mở rộng thêm 7 trường nếu chọn sẽ theo `F-15`).


Đã đóng: F-40 (Thấp, P00, N2: xung đột cổng host CI; overlay cổng Docker cấp trong PR #3, P00 run 42190791704 PASS trên `0b14e46`, merge `32e14e9`), F-31 (Trung bình, P03, Codex: smoke phụ thuộc candidate của suite trước; fixture độc lập `fc370e8`, CI cũ `41334918573` FAIL, CI mới `41336264376` PASS trên `2f2e702`; PR #23), F-30 (Trung bình, P03, Codex: header cố định che nút quay lại chi tiết; `7b04167`, filters lần đầu FAIL, sau sửa 22/0/0/0), F-18 (khôi phục màn và nối đủ API không AI, còn hai nhánh media tách F-14; `4e020e1`/`edb10cb`, A–G), F-22 (sửa body/path/form thật; `4e020e1`, A/B/C/E/G), F-23 (bỏ bản ghi giả, chỉ cập nhật sau API thành công; `4e020e1`, F/H và negative assertions các suite).

Đã đóng trong lượt tích hợp này: F-27 (Cao, P02, N1: UUID PATCH500 và các field PATCH Catalog không persist; `66e6586`, J 38/0/0/0 và C readback), F-28 (Cao, P02, N2: Trip gọi URL Catalog destination detail không tồn tại; `66e6586`, L 43/0/0/0 và E tạo/sửa/xóa chặng thật), F-29 (Trung bình, P02, N1/N2: cap100 trước cursor và report queue thiếu nội dung/ID; `66e6586`, J/K pagination101, C/E report moderation). Không dùng stub destination detail cũ làm bằng chứng kết nối thật.

Đã đóng: F-08 (dòng trạng thái plan lỗi thời, PR #19), F-10 (PR #3/#4 đã ghi vào lịch sử), F-11 (môi trường thiếu Java 21/Docker; CI Linux đã chạy đủ), F-12 (MongoDB 8 lỗi với kernel runner ≥ 6.19; pin Ubuntu 22.04, PR #20), F-13 (kiểm phục hồi đường Community → Catalog bằng probe GET, PR #20).

### Đã đóng trong PR #5

F-47: kết nối GitHub đã hoạt động lại; tạo nhánh, push, tạo và merge [PR #5](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/5) thành công ngày 13/11/2026. Không kết luận nguyên nhân lỗi mạng trước đó.

CI 11/11 PASS: `4229b54`, P00 `43387717254`, P01 `43387717316`, P02 `43387717255`, P03 `43387717308`. Lịch sử lỗi và các lần kiểm trước sửa được giữ bên dưới; không đóng gate.

| ID | Mức | Phase | Lịch sử và cách sửa | Người xử lý | Trạng thái |
|---|---|---|---|---|---|
| F-52 | Trung bình | P02/P03 | P02 run 43385449288 trên `8f6068e`: real Gateway/domain/deletion PASS, browser FAIL do chờ iframe trong khi UI dùng Leaflet. `ea98d08` đổi assertion vùng/marker/popup; Node syntax PASS. Kiểm browser cloud local timeout, không tính PASS. P02 run 43386712489 trên `50ce165`: domain/deletion PASS; browser FAIL vì nhãn locator tiếng Việt bị chuyển thành dấu hỏi khi ghi file. Sửa UTF-8 `ee98bcd`, Node syntax và đối chiếu chính xác aria-label component PASS; chờ CI | Codex | CLOSED |
| F-53 | Trung bình | P00/P01 | CI Catalog run 43386712496 trên `50ce165`: domain/broker Maven PASS, `p01.py up --service catalog` FAIL do broker host 55672 bị chiếm. `833e35c` cấp cổng broker động cho job không phải Identity, giữ default dev/P02; test_p01_ports 4/0/0/0 và test_p02_compose 14/0/0/0 PASS (Python + render Compose thật). Chờ CI, giữ lịch sử lỗi | Codex | CLOSED |
| F-46 | Trung bình | P01 | CI contracts trên `b9dd657`, run 43384535643 FAIL do SQL trong DayTravelService; sửa repository tại `1ed0792`, layout 7/0/0/0 và Trip unit/security 61/0/0/41, Java 21, dirty. CI contracts run 43385449305 PASS trên `8f6068e`; giữ task/gate hiện có | Codex | CLOSED |
| F-49 | Trung bình | P01 | CI ingestion trên `b9dd657`, run 43384535643: 45/0/1/0 do fixture candidate thiếu metadata HTTP; sửa tại `560194f`. Runner `test-local.py`, Java 21/PostgreSQL Docker thật: 45/0/0/12, riêng DB 17/0/0/0; broker skip, dirty. CI ingestion run 43385449305 PASS trên `8f6068e` | Codex | CLOSED |
| F-50 | Trung bình | P01 | CI Trip trên `b9dd657`, run 43384535643: 61/1/0/0 do worker của context broker xử lý dữ liệu trong suite domain; sửa isolation `572c619`. `test-local.py --transport`, Java 21/PostgreSQL và RabbitMQ Docker thật: 61/0/0/0, dirty. CI DB/broker run 43385449305 PASS trên `8f6068e`, nhưng image smoke FAIL do đếm 7 migration thay vì 8. Sửa `b4875c6`; image probe PostgreSQL Docker thật PASS V1–V8/non-root/auth/CRUD/schema; chờ CI cuối | Codex | CLOSED |
| F-51 | Trung bình | P01/P02 | CI Identity live probe và P02 run 43384535589 trên `b9dd657` thiếu thư xác minh vì mặc định đăng ký mới không cần xác minh; cấu hình kiểm thử riêng bật xác minh tại `35bc97b`/`958907f`, cloud vẫn false. Compose regression 14/0/0/0. CI P01 run 43385449305 trên `8f6068e` FAIL tiếp vì checker lấy dòng hướng dẫn cuối email làm token; sửa parser `e558b1a`, unit 5/0/0/0. Hai lượt CI FAIL khác nguyên nhân; chờ CI cuối | Codex | CLOSED |


---

## 11. Lệnh chạy kiểm thử backend

Yêu cầu: Java 21, Docker, Python 3, Node 24. Chạy từ thư mục gốc repo.

| Mục đích | Lệnh | Ghi chú |
|---|---|---|
| Unit/security 6 service | `backend/mvnw -B -f backend/services/pom.xml verify` | Suite DB/broker bị skip; **không** tính là DB PASS |
| DB/broker thật một service | `python backend/services/<service>-service/test-local.py` | Identity thêm `--transport --isolated-source`; các service khác thêm `--transport` để chạy broker |
| Gateway | `backend/mvnw -B -f backend/platform/api-gateway/pom.xml verify` | |
| Contract | `python backend/platform/validate_contracts.py` | 184 operation, 23 message, 1 additive extension |
| Giám sát Cloud Plan B1 | `python backend/platform/azure/ops_monitor.py --hours 24` (hoặc `--web`) | Kiểm tra tài nguyên/chi phí Azure ACA, Neon, Atlas, CloudAMQP, Cloudinary, Cloudflare Pages; unit test: `python -m unittest discover -s backend/platform/azure -p test_ops_monitoring.py -v` |
| Cấu hình Gmail SMTP / Google OAuth | `python backend/platform/configure_gmail.py --check` | Kiểm tra xác thực STARTTLS Gmail mà không in credential; unit test: `python -m unittest discover -s backend/platform -p test_configure_gmail.py -v` |
| Môi trường kết nối P02 | `python backend/platform/init_env.py` → `docker compose up -d --build --wait` → `python backend/infra/p02.py smoke` → `monitor` | `docker compose ps`, `p02.py manifest`, `replay-catalog-dlq` khi cần; dừng bằng `docker compose down` (không `-v`) |
| Lỗi phụ thuộc P02 | `python backend/infra/p02_faults.py` | Cần stack P02 đang chạy |
| Tooling P03 | `python backend/infra/p03_nonai_tests.py` | Windows skip 1 test symlink |
| Gate P03 không AI | `python backend/infra/p03_gate.py --scope non-ai --release-id <id>` | Bằng chứng phải cùng release, dưới 24 giờ, khớp source |
| Test kết nối BE ↔ FE | `npm --prefix frontend run test:gateway` · `npm --prefix frontend run test:browser` | Cần stack P02 đang chạy; kết quả dùng để cập nhật mục 9. Lệnh FE khác: `progress_fe.md` |

Lỗi môi trường Windows: nếu JVM báo `Unable to establish loopback connection`, đặt `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<thư mục ngắn, có quyền ghi>`.

---

## 12. Lịch sử cập nhật

Mới nhất ở trên. Mỗi dòng: ngày giờ · thay đổi · PR/commit.

| Thời điểm | Thay đổi | PR / commit |
|---|---|---|
| 19/12/2026 23:55 | Hoàn thiện bộ tính năng Quản trị & Kiểm duyệt mở rộng trên nhánh `feature/moderation-admin-ui-sync` (rebase sạch trên `origin/main` `6015d93`, commit `9b56473`, `5ec7bed`): (1) thêm `BootstrapAdminInitializer` (`BOOTSTRAP_ADMIN_EMAIL`/`BOOTSTRAP_ADMIN_PASSWORD` trong `identity-service`, `docker-compose.yml`, `deploy_b1.py`, `test_p02_compose.py`); (2) mở rộng `GET /api/v1/admin/users/search` (tìm theo email/tên, lọc `role`/`status`), `GET /api/v1/me/notifications?rich=true` & `POST /internal/v1/notifications` đẩy thông báo kèm lý do cho KYC, Contribute và Review vào `/thong-bao`; (3) thêm `ApprovePlaceRequest` & `@Transactional` `PATCH /api/v1/admin/places/{id}/approve` (Sửa nhanh & Duyệt cập nhật PostGIS `GEOGRAPHY(Point, 4326)`, kiểm `geographicUnitId != null`, lọc `retainedImageUrls`) và tham số `hasBranchLicense` trên `catalog-service`; (4) cập nhật `ModerationRepository` & `CommunityController` (`community-service`) giữ `RESOLVED`/`DISMISSED` trên `review_reports` đồng thời tự ẩn review gốc khi `action=HIDE`, thêm `?rich=true` trên `GET /api/v1/admin/reports`, mở `approved-history` (`status=APPROVED`) và trọn bộ API `review_media` (`/reviews/{id}/media`, `/admin/reviews/queue`, `/admin/review-media/{mediaId}/moderate`); (5) bổ sung đặc tả `backend/contracts/extensions/business-kyc-contribute-admin.openapi.json` và cập nhật `checksums.json`. Kiểm local trên checkout sạch `5ec7bed` (Windows, Java 21.0.10, Docker): `identity-service/test-local.py` **85/0/0/6** (PG 16 Docker), `catalog-service/test-local.py` **54/0/0/5** (PostGIS 16-3.5 Docker), `community-service/test-local.py` **40/0/0/5** (`CommunityDatabaseTests` 11/0/0/0 & `CommunityProviderTests` 3/0/0/0 trên MongoDB 8 replica set Docker), `api-gateway` **24/0/0/0**, `validate_contracts.py` PASS (184 HTTP, 23 event, 2 extension), `test_contract_policy` **9/0/0/0**, `test_service_layout` **7/0/0/0**, `test_p02_compose` **14/0/0/0**, `p03_nonai_tests` **99/0/0/1**, kiểm live qua Gateway `127.0.0.1:18080` + Neon + Atlas PASS. Giữ `PARTIAL`, không tự đóng gate/ACCEPTED | Nhánh `feature/moderation-admin-ui-sync` (`9b56473`, `5ec7bed`) |
| 08/12/2026 23:12 | Rà soát và đồng bộ `progress_be.md`, `progress_fe.md` và dòng Trạng thái các file `plan/` chính theo source hiện hành trên `main` (`8e51b12`) và lịch sử CI/PR #11–#18: bổ sung các mốc merge PR #12 (`0596dc6`), PR #13 (`7197adc`), PR #14 (`1b6fc36`), PR #15 (`927aafa`), PR #17 (`aa4dd05`), PR #18 (`8e51b12`); cập nhật P04 từ `NOT_STARTED` sang `PARTIAL` kèm mục 8.2 (Plan B1 live + ops monitor + Gmail/OAuth + Maven Wrapper), bổ sung bảng tổng 3 nhóm Extension ở mục 1 & 9, đóng `F-36`/`F-37`/`F-43` theo bằng chứng CI `8e51b12`, cập nhật `P01-CA-09`/`P03-TR-PUBLISH`/`P04-CS-06`, đưa `F-48` vào bảng và mở `F-56` (file thừa `df` ở gốc repo). Kiểm local trên `8e51b12` (Windows, Python 3.14, Node 24, checkout dirty chỉ bởi file chưa commit local): `validate_contracts.py` PASS (`184 HTTP / 23 event / 1 additive`, SHA-256 manifest khớp), `test_configure_gmail.py` **4/0/0/0**, `test_ops_monitoring.py` **10/0/0/0**, FE `test:contracts` **18/0/0/0** & `build` PASS (`4663` modules). Không tự đóng gate hay đặt `ACCEPTED` | Đối chiếu `main` `8e51b12` |
| 30/11/2026 17:47 | Merge [PR #18](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/18) (`ec1fbf1`, `b84bc84`) vào `main` (`8e51b12`): **CI 4/4 workflow PASS** (`P00 46403347268`, `P01 46403347429` đủ 8/8 job, `P02 46403347336`, `P03 46403347264`; push `P00 46403336619`, `P01 46403336708`) và **Deploy Plan B1** (`46403336652`) PASS 7/7 Container Apps + `smoke-verify` + `notify-deploy` | [PR #18](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/18), merge `8e51b12` |
| 30/11/2026 17:40 | Bổ sung trực tiếp binary Maven Wrapper 3.3.4 (`distributionType=bin`, Maven 3.9.16) vào Git tại `backend/.mvn/wrapper/` và `backend/services/.mvn/wrapper/` (`maven-wrapper.jar` + `maven-wrapper.properties`), bỏ chặn `maven-wrapper.jar` trong `backend/.gitignore`, cố định binary/LF trong `backend/.gitattributes`, cập nhật `backend/mvnw` & `backend/mvnw.cmd` và tách tầng khởi tạo Maven Wrapper có retry + cache `/root/.m2/repository` trong cả 7 `Dockerfile` backend để khắc phục triệt để lỗi mạng `wget: Failed to fetch` khi build image `catalog-service` trên CI/CD (trước đó đã chạy bù deploy `catalog` trên `main` `aa4dd05` tại run `46398238366` PASS). Kiểm local (Windows, Java 21.0.10, Docker): `mvnw.cmd --version` PASS (Maven 3.9.16), `test_service_layout.py` **7/0/0/0**, `test_identity_runner.py` **3/0/0/1**, `p03_nonai_tests.py` **99/0/0/1**, `validate_contracts.py` PASS (184 HTTP / 23 event), `catalog-service` Maven verify **54/0/0/28** (unit/security PASS, DB/broker skip offline), `docker build --build-context backend=backend --target source` cho `catalog-service` PASS | Nhánh `feature/business-kyc-contribute` (`ec1fbf1`, `b84bc84`) |
| 30/11/2026 16:53 | Merge [PR #17](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/17) (`aa4dd05`) nối Gmail SMTP verification và Google OAuth production deploy: thêm `backend/platform/configure_gmail.py` + `test_configure_gmail.py`, cập nhật `.env.example`, `deploy_b1.py`, `.github/workflows/deploy-b1.yml`, `frontend/.env.example`, `frontend/public/_headers` (COOP) và `AccountPanel.tsx` (`VITE_EMAIL_VERIFICATION_REQUIRED`). CI PASS 4/4 (`P00 46394851900`, `P01 46394851800`, `P02 46394851710`, `P03 46394851872`); lượt deploy push đầu `46394841435` FAIL tại `smoke-verify` (và `46400815784` FAIL trước PR #18), hai lượt bù `46395740762` (frontend + `smoke-verify`) và `46398238366` (catalog + `smoke-verify`) PASS. Giữ `F-44` `PARTIAL` chờ kiểm nhận email/OAuth thực tế | [PR #17](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/17), `aa4dd05` |
| 30/11/2026 15:59 | Merge [PR #15](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/15) (`0df6a41` → `927aafa`) luồng USER/BUSINESS KYB/KYC & Place Contribute vào `main`: CI PASS 4/4 (`P00 46392643020`, `P01 46392643117`, `P02 46392643001`, `P03 46392643027`); lượt deploy push `46386394089` FAIL ở `catalog` do lỗi tải Maven Wrapper (đã khắc phục ở PR #18). Ghi nhận `F-56` cho file thừa `df` bị commit kèm | [PR #15](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/15), merge `927aafa` |
| 30/11/2026 11:55 | Triển khai luồng Đăng ký `USER` vs `BUSINESS` (KYB/KYC), duyệt KYC doanh nghiệp và phân quyền `Contribute` trên nhánh `feature/business-kyc-contribute` (baseline `7197adc`, dirty): thêm migration `V9__business_kyc_profiles.sql` (`identity.business_profiles` 1-1 với `identity.users`, MST unique 10/13 chữ số, `identity.kyc_documents`, cấp quyền `identity_runtime`), enum `AccountType`/`KycStatus`, nhúng `accountType` & `kycStatus` vào JWT và đồng bộ trực tiếp qua `/internal/v1/security/exchange` + `/internal/v1/security/session` (không cần đăng nhập lại sau khi Admin duyệt KYC), API `POST /api/v1/auth/kyc-documents`, `GET /api/v1/me/kyc-status`, `GET /api/v1/admin/businesses`, `PATCH /api/v1/admin/businesses/{id}/kyc-status`; thêm migration `V10__place_contributions_and_moderation.sql` trên `catalog-service`, parser tọa độ Google Maps + PostGIS `GEOGRAPHY(Point, 4326)`, `POST /api/v1/places/contribute` (`ROLE_USER` → `PENDING_APPROVAL`, `ROLE_BUSINESS` `kycStatus != APPROVED` → `403 Forbidden`, `kycStatus == APPROVED` → `PUBLISHED` trực tiếp kèm giấy phép chi nhánh & 1..10 ảnh) và `PATCH /api/v1/admin/places/{id}/status`; mở giới hạn multipart 10MB trên `api-gateway`. Kiểm local (Windows, Java 21.0.10, Docker, dirty): `python backend/services/identity-service/test-local.py` **85/0/0/6** (PostgreSQL 16 Docker thật, 6 broker test skip do không bật `--transport`), `python backend/services/catalog-service/test-local.py` **54/0/0/5** (PostGIS 16-3.5 Docker thật, 5 broker test skip), `api-gateway` Maven **24/0/0/0**, `validate_contracts.py` PASS (184 HTTP / 23 event). Giữ `PARTIAL`, không tự đóng gate/ACCEPTED | Nhánh `feature/business-kyc-contribute` (`0df6a41`) |
| 28/11/2026 17:17 | Merge [PR #14](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/14) (`1b6fc36`) bổ sung hệ thống giám sát Plan B1 (`ops_monitor.py`, `ops_dashboard.html`, `DbStatsProbe.java`, `setup_monitoring.py`, `workbook_b1.json`, `test_ops_monitoring.py`), thông báo deploy trong `.github/workflows/deploy-b1.yml` và quy tắc tối ưu chi phí vận hành Cloud (`AGENTS.md` §11). CI PR PASS 4/4 (`P00 46133932785`, `P01 46133932751`, `P02 46133932744`, `P03 46133932807`), push PASS (`P00 46134459600`, `P01 46134459598`, `Deploy B1 46134459698`) | [PR #14](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/14), `1b6fc36` |
| 28/11/2026 03:01 | Merge [PR #13](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/13) (`7197adc`) triển khai Plan B1 & workflow auto-deploy `.github/workflows/deploy-b1.yml` (`892a592`): CI PR PASS 4/4 (`P00 46059498296`, `P01 46059498183`, `P02 46059498177`, `P03 46059498195`), push PASS (`P00 46060703351`, `P01 46060703422`, `Deploy B1 46060703282` triển khai đủ 7/7 backend + frontend + `smoke-verify`) | [PR #13](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/13), merge `7197adc` |
| 28/11/2026 02:36 | Triển khai phương án B1 (Azure Container Apps Consumption Scale-to-Zero + GHCR + CloudAMQP Little Lemur + Cloudflare Pages same-origin proxy + 5 Neon DB + MongoDB Atlas + Cloudinary) trên nhánh `feature/azure-b1-container-apps`: tạo hạ tầng Azure (`rg-smarttravel-b1`, `law-smarttravel-b1` cap `0.15 GB/ngày`, `stsmarttravelb12452` với 3 Azure File Shares `identity-keys`/`community-media`/`intelligence-artifacts`, `cae-smarttravel-b1` mode `WorkloadProfiles`/`Consumption` tại `malaysiawest`, Static IP `85.211.224.173`, budget `budget-smarttravel-b1` $15/tháng); tối ưu 7 Dockerfile sang `eclipse-temurin:21-jre-alpine` + JVM `SerialGC`, thêm env timeout cold-start (`INTERNAL_HTTP_TIMEOUT_SECONDS`, `GATEWAY_IDENTITY_EXCHANGE_TIMEOUT_SECONDS`), hỗ trợ `BROKER_SHARED_VHOST=true` trong `broker_topology.py`, thêm `backend/platform/azure/deploy_b1.py` và workflow `.github/workflows/publish-ghcr.yml` (CI GHCR run `46051573462` PASS 7/7 image); khởi tạo 65 lệnh topology lên CloudAMQP (`armadillo.rmq.cloudamqp.com`, AMQPS 5671) và triển khai cả 7 Container Apps (`minReplicas=0`, `0.25 vCPU / 0.5 GiB`, KEDA RabbitMQ scaler trên 6 hàng đợi `*.inbox`). Kiểm thử live qua `https://smarttravel-vn.pages.dev` PASS 8/8 HTTP 200 (FE `/kham-pha` 202ms, Catalog `/places` 2518ms, Identity `/auth/login` 2822ms & `/me` 2495ms, Trip `/me/trips` 2782ms, Intelligence `/recommendations/rank` 4383ms, Ingestion `/admin/data-sources` 3124ms/20 nguồn, Community `/reviews` 626ms/3 review từ Atlas); kiểm CloudAMQP xác nhận đủ 13/13 queue, 6/6 `*.inbox` `consumers=1`, 18 custom exchanges, 12/20 kết nối AMQPS. Kiểm local Java 21.0.11: Gateway unit PASS, 6 service `test-compile` PASS, `platform/init` 8/8 PASS. Giữ nguyên trạng thái gate P03/P04 chờ review N1/N2 | Nhánh `feature/azure-b1-container-apps` (`d368408`…`1e8821a`) |
| 27/11/2026 00:32 | Merge [PR #12](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/12) (`0596dc6`) xác thực mạng xã hội Google & Facebook vào `main`: CI PR PASS (`P00 45867582069`, `P01 45867582053`, `P02 45867582167`), push PASS (`P00 45868631821`, `P01 45868631825`) | [PR #12](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/12), merge `0596dc6` |
| 27/11/2026 00:23 | Triển khai xác thực mạng xã hội Google & Facebook trên nhánh `feature/identity-social-login` (baseline `1719fee`): thêm `com.google.api-client:google-api-client:2.7.2` vào `identity-service/pom.xml`; migration `V8__social_accounts.sql` (`identity.social_accounts`, cấp quyền `identity_runtime`, dọn bảng khi xóa tài khoản trong `DeletionRepository`); `SocialTokenVerifier`/`DefaultSocialTokenVerifier` (Google `GoogleIdTokenVerifier`, Facebook Graph API v21.0 + `/debug_token`) và `SocialAuthService` (tạo/liên kết user, kích hoạt `PENDING`, chặn `SUSPENDED`/`DELETED`/xung đột 409, cấp cặp token chuẩn); mở public route `POST /api/v1/auth/social`, `/social/google`, `/social/facebook` ở Identity & API Gateway; thêm biến tùy chọn `GOOGLE_CLIENT_ID`/`FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` vào `docker-compose.yml`, `.env.example` và `EXTRA_SETTINGS['identity']` trong `test_p02_compose.py`. Kiểm local (Windows, Java 21.0.10, Maven 3.9.14, Python 3.12, dirty trước commit): `identity-service` `82/0/0/45` (37 unit/controller/security gồm `SocialAuthServiceTests` 6/0/0/0 & `SocialAuthControllerTests` 2/0/0/0 PASS; 45 DB/broker suite skip do chạy offline không bật `IDENTITY_DB_TESTS`), `api-gateway` `24/0/0/0`, `test_service_layout.py` `7/0/0/0`, `test_p02_compose.py` `14/0/0/0`, `validate_contracts.py` PASS (184 HTTP / 23 event), `test_contract_checksums.py` `3/0/0/0`; probe live qua Gateway + Neon xác nhận migration V8 áp dụng thành công và `/auth/social/google` trả JSON 401 đúng với token giả. Giữ `PARTIAL`, không đóng gate/ACCEPTED; đẩy nhánh tạo PR chạy CI | Nhánh `feature/identity-social-login` |
| 25/11/2026 13:10 | Hoàn thiện [PR #10](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/10) (`7455a4a`…`5efb349`) tối ưu độ trễ tải ban đầu cho `catalog-service`, `trip-service`, HikariCP (`identity`, `catalog`, `trip`, `intelligence`) và FE. **CI GitHub Actions 12/12 PASS** trên `5efb349`: P00 `45557749509` (`frontend` + `verify`), P01 `45557749553` (`contracts`, `platform`, đủ 6/6 service DB/broker thật gồm `service (catalog)`, `service (trip)`, `service (intelligence)`), P02 `45557749485` (`connected` non-AI `browser-nonai` + `browser-ranking-smoke`), P03 `45557749648` (`tooling`). Bằng chứng local (Java 21.0.11, Node 24.21.0, Python 3.14.2): `catalog-service` 23/0/0/1, `trip-service` 20/0/0/0, `intelligence-service` 30/0/0/3 (offline skip DB suite), `validate_contracts.py` PASS (184 HTTP / 23 event), Docker + Neon + Playwright E2E 0 lỗi / `X-Trip-Warnings` khớp chuẩn. Giữ `PARTIAL`; không tự đóng gate/ACCEPTED | [PR #10](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/10), `7455a4a`…`5efb349` |
| 25/11/2026 12:53 | Tối ưu độ trễ tải ban đầu cho `catalog-service` và `trip-service` trên nhánh `fix/initial-load-latency` (baseline `f896769`): `CatalogRepository.hydratePlaces` gộp 4 truy vấn quan hệ thành 1 `UNION ALL` (giảm từ 7 xuống 4 round-trip mỗi trang `/places`); `TripStore` chuyển `guardUser` luồng đọc sang khóa chia sẻ `pg_advisory_xact_lock_shared`, gộp kiểm tra tombstone/status thành 1 truy vấn và gộp `warnings(trip)` từ 2 xuống 1 truy vấn; `TripController.ok()` bỏ gọi lặp `owner()` qua `service.tripWarnings()`; thêm `max-lifetime=120000` / `keepalive-time=30000` cho HikariCP của `catalog`, `trip`, `intelligence`, `identity`. Kiểm local (Java 21.0.11, Python 3.14.2): `catalog-service` 23/0/0/1, `trip-service` 20/0/0/0, `intelligence-service` 30/0/0/3 (suite DB `*DatabaseTests` skip khi chạy offline), `validate_contracts.py` PASS (184 HTTP / 23 event), và chạy thật qua 5 container Docker + Postgres Neon + Playwright E2E 0 lỗi / `X-Trip-Warnings` khớp chuẩn. Giữ nguyên `PARTIAL` và `F-xx`; đẩy lên PR để chạy CI | Nhánh `fix/initial-load-latency` |
| 25/11/2026 12:02 | Sửa triệt để lỗi đồng thời `RankingGovernanceRepository` trên [PR #9](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/9) (`9800031`, sau lần CI `45548531514` phát hiện `deactivated_at < activated_at` 6µs khi 2 transaction kích hoạt đồng thời): dùng `GREATEST(clock_timestamp(), activated_at)` khi đóng deployment cũ và `clock_timestamp()` cho `activated_at` khi tạo deployment mới. Kiểm local `intelligence-service/test-local.py --transport` **58/0/0/0** (PostgreSQL 16.15 + RabbitMQ Docker), `test_service_layout.py` **7/0/0/0** PASS; **CI GitHub Actions 12/12 PASS** trên `9800031`: P00 `45549849163`, P01 `45549849175` (đủ `contracts`, `platform`, 6/6 service gồm `service (intelligence)`), P02 `45549849145` (`connected` non-AI `320/390/768/1280px` + AI smoke), P03 `45549849155`. Giữ `PARTIAL` và `F-55`; không tự ký gate/ACCEPTED | [PR #9](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/9), `7db8b9c`…`9800031` |
| 25/11/2026 11:18 | Tạo nhánh `feature/ui-ocean-navy-and-intelligence-sync` từ `main` (`d36928e`): bổ sung cập nhật payload rebuild trong `ProjectionRepository`, tăng timeout `SnapshotRebuild` lên `120s`, gọi `data.invalidateCaches()` trong `RankingGovernanceService`; đồng thời chuẩn hóa đồng bộ giao diện FE Ocean Navy, ảnh địa điểm, tương phản sáng/tối và selector E2E. Kiểm local (Windows, Java 21.0.11, Python 3.14.2, Node 24.21.0, Docker 29.4.0, dirty trên `d36928e` trước commit): `intelligence-service/test-local.py --transport` **58/0/0/0** (PostgreSQL 16.15 + RabbitMQ Docker thật), `test_service_layout.py` 7/0/0/0, `validate_contracts.py` PASS (184 HTTP / 23 event), `test_contract_checksums` 3/0/0/0, `test_contract_policy` 9/0/0/0, `test_contract_stubs` 3/0/0/0, `test_event_harness` 2/0/0/0, `p03_nonai_tests` 99/0/0/1, `test_p02_compose` 14/0/0/0; FE `build` (`4655` modules) + `test:contracts` 17/0/0/0 PASS. Giữ nguyên `PARTIAL` và `F-55`; chờ CI trên nhánh PR và review N1/N2 | Nhánh `feature/ui-ocean-navy-and-intelligence-sync` |
| 25/11/2026 11:00 | Merge [PR #8](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/8) (`af09490`, CI 12/12 PASS) nguyên trạng vào `main` theo lựa chọn người dùng (merge commit `d36928e4ad161c69523a7c8419ae73c272906887`); giữ lại các sửa đổi UI/BE local chưa commit trên máy để tách nhánh/PR tiếp theo. Giữ `PARTIAL` chờ chấm nhãn `F-55` và review N1/N2; không đóng gate | [PR #8](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/8), merge `d36928e4ad161c69523a7c8419ae73c272906887` |
| 24/11/2026 15:12 | Đồng bộ progress theo code & CI PR #8 (`af09490`). Từ 22/11 → 24/11 đã: (1) tạo PR #8 chia 10 commit sạch (`c5ae811`…`a78f64f`); (2) tách toàn bộ JDBC/SQL trong `RankingServingService`/`RankingEvaluationService`/`RankingGovernanceService` sang 3 repository và bỏ import repository khỏi `RankingController` (`0f615ae`) để pass `test_service_layout.py`; (3) sửa non-AI kill-switch (`05fd664`) và tách `<h1>` của `TripPlanner` (`b00df91`); (4) theo yêu cầu người dùng, bật mặc định AI Ranking ở FE (`VITE_AI_ENABLED !== 'false'`, `b4c3fce`), mở matrix `intelligence` trong `p01-services.yml` + cập nhật `check-local.py` (V1–V12) và bổ sung smoke AI mặc định `browser-ranking-smoke.mjs` trong `p02-integration.yml` (`af09490`). **CI 12/12 PASS** trên `af09490`: P00 `45350347036`, P01 `45350347078` (đủ 6 service + `contracts` + `platform`), P02 `45350347056`, P03 `45350347041`. Giữ `PARTIAL` chờ chấm nhãn `F-55` và review/merge PR #8 | [PR #8](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/8), `0f615ae`…`af09490` |
| 22/11/2026 01:08 | Nâng cấp Recommendation Ranking theo xác nhận người dùng: thêm `OpenMeteoWeatherAdapter` (thời tiết thật theo tọa độ `origin`, cache 15 phút), cache snapshot 15s (không cache Catalog visibility) hạ độ trễ Neon xuống `p50=307.4ms / p95=423.6ms`, migration `V12__human_labeling_workflow.sql` (`UNLABELED`/`LABELED 0..3`/`INSUFFICIENT_INFO`), endpoint `datasets/create-labeling-pool` + giao diện chấm nhãn Tab B + `LABELING_GUIDELINES.md`, và `seed_ranking_demo.py` (36 review duyệt, cohort `sample=12/prior=4.0`, CF job `SUCCEEDED`, tạo bộ `Human Evaluation Benchmark Pool` 11 truy vấn / 85 ứng viên nhãn trống). Bằng chứng: `intelligence-service/test-local.py --transport` **58/0/0/0** (PG 16 + RabbitMQ Docker thật), FE `build` + `test:contracts` 17/17 + `test:browser:ranking` **13/13 PASS**. Cập nhật `F-55` sang `PARTIAL` (chờ người dùng chấm nhãn) | Checkout dirty trên `main` (`650550c`) |
| 21/11/2026 22:09 | Triển khai hoàn chỉnh Recommendation Ranking Hybrid (B/C/F/X, `V11__recommendation_ranking_engine.sql`, config/cohort/CF/eval/tuning/deployment/analytics, tối ưu batch `CatalogRepository.validateBatch` loại N+1, batch insert `recommendation_results`, `afterCommit` background jobs, tài liệu `docs/recommendation/OPERATIONAL_RUNBOOK.md` & template CSV/JSONL). Kiểm local (dirty trên `650550c`): `intelligence-service/test-local.py` 51/0/0/4 (PG 16 Docker thật, 4 skip broker), `catalog-service` & `api-gateway` Maven PASS, `test:browser:ranking` 12/12 PASS qua Gateway+Neon thật (`p50=665.9ms, p95=898.5ms`, `nonFallback=20/20`). Mở `F-55` (chưa có nhãn con người `UNVALIDATED`, chưa nối provider thời tiết thật, p95 Neon cloud RTT); chưa CI/review, không đóng gate | Checkout dirty trên `main` (`650550c`) |
| 18/11/2026 12:37 | Theo quyết định người dùng xử lý F-54, commit `5752a5f` đổi `platform` CI audit tại [.github/workflows/p01-services.yml](.github/workflows/p01-services.yml#L119) sang `npm audit --omit=dev --audit-level=high` (né devDependency chuyển tiếp `picomatch <= 4.0.7` chưa có bản vá). Kiểm local: `npm --prefix frontend audit --omit=dev --audit-level=high` `0 vulnerabilities`, `test_p01_ports.py` `4/0/0/0`, `test_p02_compose.py` `14/0/0/0`; hạ F-54 sang `PARTIAL` và push lên PR #7 để chạy lại CI | [PR #7](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/7), `5752a5f` |
| 18/11/2026 12:22 | Sửa `test_p02_compose.py` (`EXTRA_SETTINGS['catalog']`) và `ExploreSection`/`osmCatalog`/`browser-nonai` cho P02/tooling CI; kiểm local `p03_nonai_tests` 99 (1 skip), `test_p02_compose` 14/0/0/0, `validate_contracts` PASS, `test_cloud_setup` 17/0/0/0, `build` PASS, `test:contracts` 17/0/0/0. Ghi nhận F-54 cho lỗi `npm audit` upstream của job `platform`; push lên PR #7 để chạy lại CI | [PR #7](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/7) |
| 18/11/2026 11:42 | Cấu hình Cloudinary làm provider lưu ảnh tùy chọn trong Catalog (`MediaService`, `.env.example`, `docker-compose.yml`), tối ưu query Catalog và parallel exchange session ở Identity/Gateway; thêm `osm_importer.py` đồng bộ 200 địa điểm OSM và archive 29 địa điểm demo cũ trên Neon `catalog_db`. Java 21.0.11: Gateway `23/0/0/0`, Catalog `51/0/0/27` (unit/security + Cloudinary tests PASS, 27 DB/broker skip), Identity `74/0/0/45` (45 DB/broker skip), `test_cloud_setup.py` `17/0/0/0`, `manage.py check` 6/6 DB PASS. Chưa có scanner (F-14 giữ nguyên); chưa nâng gate/ACCEPTED | Nhánh PR `feature/recommendations-cloudinary-rounded-ui` |
| 13/11/2026 14:49 | Merge source workspace ưu tiên chức năng local, giữ hạ tầng cloud main; giải quyết conflict và sửa harness/CI. 11/11 checks PASS trên `4229b54`: P00 43387717254, P01 43387717316, P02 43387717255, P03 43387717308. Không nâng gate/ACCEPTED; browser cloud vẫn cần kiểm riêng | [PR #5](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/5), merge `ded22c89899530d0dbc4663f1392b223d0f4adac` |
| 06/11/2026 19:44 | Merge cấu hình mặc định dùng cloud; 11 checks PASS trên head `0b14e46`: P00 run 42190791704, P01 42190791670, P02 42190791665, P03 42190791684. Giữ trạng thái task/gate; F-41 OPEN vì chưa chứng minh nguyên nhân gốc | [PR #3](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/3), merge `32e14e902795740828269605fd70838665a75c56` |
| 06/11/2026 14:26 | Merge tài liệu chuyển dữ liệu local sang Neon/Atlas; giữ LOCAL_VERIFIED (dirty), F-39 PARTIAL và trạng thái FE hiện có. Kiểm diff, secret và link PASS; CI không chạy do bộ lọc đường dẫn tài liệu, chưa có N1/N2 xác nhận/gate | [PR #1](https://github.com/24521914-ux/SmartTravel_VN_2.0/pull/1), merge `ef90aa9e111445e5a59fe81d1ae86ea80d5a2a20` |
| 05/11/2026 17:21 | Push thẳng P04-CS-09 (compose chuẩn app + override DB local) lên `main` (fast-forward, không qua PR) theo yêu cầu người dùng; **chưa có CI và chưa có N1/N2 review** (lệch AGENTS.md mục 7). Trạng thái task giữ nguyên; F-38 vẫn OPEN | `70ae3a8`…`d86e39b` trên `main` |
| 05/11/2026 16:21 | P04-CS-09 LOCAL_VERIFIED trên nhánh (chưa merge): compose chuẩn app + override DB local, gộp cloud, `init_env.py`, `p02.py` chỉ còn kiểm thử; mở F-38 (504 lần đầu sau `up --wait`); F-34 cập nhật | `70ae3a8` (nhánh `refactor/platform-compose-standard`) |
| 04/11/2026 07:14 | Push thẳng P04-CS-08 (compose cloud Neon/Atlas) lên `main` (fast-forward, không qua PR) theo yêu cầu người dùng; **chưa có CI, chưa có N1/N2 review và chưa chạy với Neon/Atlas thật** (lệch AGENTS.md mục 7). Trạng thái task giữ nguyên | `50f801d`…`cb45655` trên `main` |
| 04/11/2026 06:57 | P04-CS-08 LOCAL_VERIFIED trên nhánh (chưa merge): compose cloud Neon/Atlas với Gateway, RabbitMQ, `prepare()` sinh secret nội bộ; F-34 cập nhật PARTIAL | `50f801d` (nhánh `feature/platform-cloud-compose`) |
| 04/11/2026 06:30 | Push thẳng P04-CS-04…07 lên `main` (fast-forward, không qua PR) theo yêu cầu người dùng; **chưa có CI và chưa có N1/N2 review** (lệch AGENTS.md mục 7). Trạng thái task giữ nguyên; F-33, F-34, F-36, F-37 vẫn PARTIAL chờ review/CI | `545e2b1`…`e4760ae` trên `main` |
| 04/11/2026 06:28 | GĐ4–GĐ7 trên nhánh (chưa merge): compose tĩnh + `.env.example` (P04-CS-04), `p02.py` thành wrapper (P04-CS-05), cache session tùy chọn (P04-CS-07) LOCAL_VERIFIED; P04-CS-06 PARTIAL (toàn bộ kiểm thử local PASS, thiếu CI run ID); F-33, F-34, F-36, F-37 PARTIAL | `545e2b1`…`7e54b3c` (nhánh `feature/platform-static-compose`) |
| 04/11/2026 05:47 | Push thẳng P04-CS-01…03 lên `main` (fast-forward, không qua PR) theo yêu cầu người dùng; **chưa có CI và chưa có N1/N2 review** (lệch AGENTS.md mục 7). Trạng thái task giữ LOCAL_VERIFIED, F-32 vẫn PARTIAL chờ review | `ba0d301`…`6d31d22` trên `main` |
| 04/11/2026 01:40 | P04-CS-03 LOCAL_VERIFIED trên nhánh (chưa merge): token service-to-service qua client-credentials của Identity, smoke P02 PASS 13/13; F-32 PARTIAL; thêm F-36, F-37 | `0aa99d0`, `c8a7b5f` (nhánh `feature/identity-workload-tokens`) |
| 03/11/2026 00:46 | Seed thêm 12 khu vực du lịch con và chuyển 29 địa điểm từ phạm vi tỉnh sang khu vực qua Catalog API; 18 test seed và browser filters 29/0/0/0 PASS, có xác nhận Gateway thật; build FE PASS. Giữ trạng thái API tổng, không đổi contract, chưa CI/review | Nhánh feature/explore-ui-demo-content, HEAD ca83db7 (checkout dirty) |
| 03/11/2026 13:18 | Sửa luồng đăng ký/xác minh/gửi lại/login và khôi phục mật khẩu; local BE64/Gateway22/browser13+8+1/client15 PASS; cập nhật 4 API tài khoản về ✅, tổng159✅/2🟡/176. Đã cập nhật riêng Identity/Gateway local; SMTP Gmail thật chờ người dùng cấu hình, F-44 PARTIAL; chưa CI/gate | Nhánh `fix/identity-registration-verification`, source `2f21c75`, chạy dirty |
| 03/11/2026 00:34 | Mở rộng fixture P02 lên 8 tài khoản/29 địa điểm/29 review và các queue; 16 test seed PASS, seed + `--verify-only` PASS, lượt lặp tạo 0/cập nhật 0; 21 kiểm tra Playwright thật qua Vite/Gateway, 0 lỗi trang; ẩn 2 legacy public qua Catalog, tổng 50 ID hidden; mở F-42. Contract validator dừng tại checksum manifest dirty, chưa refresh khi chưa review; chưa CI/gate | Nhánh `feature/explore-ui-demo-content`, HEAD `ca83db7` |
| 02/11/2026 23:23 | Mở rộng representation/schema Place và Review cho giá, điểm, số review, tên người đánh giá; build Catalog/Community `-DskipTests`, P02 health và GET qua Gateway thủ công PASS; suite/CI chưa chạy. Hạ ba API về 🟡 do chưa có kiểm thử contract/FE trên revision mới; giữ F-15 PARTIAL | Nhánh `feature/explore-ui-demo-content`, HEAD `ca83db7` (checkout dirty) |
| 02/11/2026 01:33 | Merge tích hợp BE–FE, seed mẫu, path/bộ lọc/giao diện; 11 check CI PASS trên revision PR `2f2e702`; sửa F-30/F-31, không đóng gate | [PR #23](https://github.com/24521914-ux/SmartTravel_VN/pull/23), merge `4223631bc955ca47475fe2bb630a7a48576a3681` |
| 30/10/2026 22:48 | Rà soát: 7/7 report được công cụ tổng hợp chấp nhận, 160/175 API được quan sát, 158 có 2xx; bảng API khớp tổng. Đồng bộ dòng Trạng thái hai README plan và P04 (lệch tài liệu thuộc F-19). Chỉ đọc lại bằng chứng cũ, không chạy lại suite nghiệp vụ/CI, không nâng trạng thái hoặc đóng gate | Baseline `5015912`; nhánh `fix/frontend-backend-integration`, checkout có `.ai-memory/` untracked |
| 30/10/2026 22:03 | Kiểm lại FE↔BE trên P02: 158✅/2🟡; sửa provider UUID/PATCH/pagination, Trip destination path, media cap, report queue, refresh/login; đóng F-18/F-22/F-23. Chỉ local, chưa CI/merge/gate | `66e6586`, `4e020e1`, `edb10cb`, `40590cf` |
| 29/10/2026 15:07 | Hoàn thành master plan Unified Modular Recommendation (chỉ tài liệu), 13 file/60 task; kiểm lại 11 nhóm tĩnh sau khi đồng bộ dataset/model/policy JSON examples; thêm F-25/F-26 từ đối chiếu source/contract; đồng bộ dòng Trạng thái P07/P08, giữ AI DEFERRED và trạng thái kết nối hiện hữu | Nhánh `docs/intelligence-modular-recommendation-plan`, commit `0df6399` |
| 23/10/2026 01:05 | Merge frontend v4 (`feature/frontend-floria-v4-refinement`) vào cấu trúc progress BE/FE; xóa `progress/` cũ còn trong nhánh FE; đối chiếu lại kết nối BE ↔ FE trên UI mới: 0 ✅, 27 🟡, 9 ❌; hạ P02-09, P03-07 xuống `PARTIAL`; thêm F-20…F-24. Sửa giờ hai dòng 22/10 bên dưới (trước ghi nhầm giờ UTC) | Merge `eed140a`, nhánh `docs/progress-frontend-v4-merge` |
| 22/10/2026 23:50 | Tách progress thành `progress_be.md` và `progress_fe.md`; thêm mục 9 trạng thái kết nối BE ↔ FE cho 172 API | Nhánh `docs/progress-be-fe-split` |
| 22/10/2026 23:25 | Gộp toàn bộ progress vào một file `PROGRESS.md`, sắp theo phase; xóa thư mục `progress/`; thêm F-14…F-19; P03 ghi đúng `PARTIAL` theo từng task (bản cũ ghi `NOT_STARTED` trong thân) | Nhánh `docs/progress-single-file` |
| 21/10/2026 11:00 | P03 phạm vi không AI, tooling P03, tắt AI mặc định; CI 11/11 PASS | PR #20, `c1e8e29` |
| 20/10/2026 15:32 | Đối chiếu source với progress, thêm quy tắc ghi progress, findings F-01…F-11 | PR #19, `3e20d63` |
| 16/10/2026 | Ổn định test DLQ và cấp port Catalog trong CI | PR #17, `9f4beca` |
| 15/10/2026 | P02: Gateway, môi trường kết nối, frontend nghiệp vụ | PR #16, `14b342c` |
| 15/10/2026 | P01: Identity vòng đời, Catalog, Community, Trip, Ingestion, Intelligence, Gateway + frontend client | PR #9–#15 |
| 14/10/2026 | Identity hộp thư thông báo | PR #8, `cb44518` |
| 10/10/2026 | P01 M1 storage/runtime; Identity xác thực, preferences, admin | PR #5–#7 |
| 10/10/2026 | Cấu hình database cloud | PR #4, `5319942` |
| 08/10/2026 | P00 nền tảng; quy tắc Git; landing frontend | PR #1–#3 |

- [ ] Chuẩn bị PR tích hợp — **BLOCKED** · Codex, nhánh `feature/travel-timeline-account-integration`, source `4e6651e`, checkout dirty chỉ do `.env`/`.ai-memory/` chưa theo dõi. Java 21: Identity `mvn -f backend/services/identity-service/pom.xml test -q` 66/0/0/44; Trip `mvn -f backend/services/trip-service/pom.xml test -q` 54/0/0/41 (run/failed/errors/skipped); chỉ unit/security, DB/broker bị skip, không dùng đóng gate. `python backend/platform/validate_contracts.py` PASS: 184 HTTP, 23 event/command, 1 additive contract. Quét secret: không có credential thật; hai chuỗi mật khẩu synthetic trong test. GitHub cổng 443 timeout, chưa fetch/push/PR/CI; Codex tiếp tục đồng bộ main và tạo PR khi kết nối phục hồi. `origin/main` cache lệch 19 commit so với baseline; chưa tích hợp cache vì chưa xác nhận remote mới nhất.
