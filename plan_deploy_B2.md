# SmartTravel VN | Kế hoạch triển khai B2 trên hạ tầng B1

Ngày lập 20/12/2026 · Múi giờ Việt Nam (UTC+7) · Mốc source B1 `0cb7110`

**Mục tiêu** là cho khách thấy danh sách địa điểm trong 2 giây ngay cả khi backend đang ngủ, tự cập nhật khi API sẵn sàng và duy trì dịch vụ đến 27/11/2027 bằng credit sinh viên. Đây là mục tiêu kiểm thử. Chưa có kết quả đo B2.

**Phạm vi** là nâng cấp hệ thống B1 đang chạy. Giữ resource group, domain, dữ liệu, danh tính và secret hiện có. Không tạo subscription, cụm Azure, database, tài khoản trả phí hay bản sao production mới. Các file và biến ghi “cần thêm” bên dưới chưa tồn tại. Tài liệu này không tự thay đổi production.

## 1. Quyết định triển khai

1. Phát hành **cache trước** với cả 7 app vẫn có `minReplicas=0`. Nếu đã đạt mục tiêu trải nghiệm và API trực tiếp đủ nhanh, dừng tại đây để tiết kiệm credit.
2. Khi cần giảm thêm độ trễ của API, chủ dự án phê duyệt riêng ngoại lệ mục 11.2 của [AGENTS.md](AGENTS.md) cho đúng `gateway` và `catalog`. Ghi phạm vi, ngày kết thúc và người chịu trách nhiệm trong PR trước khi bật. Giữ mặc định của script B1 bằng 0.
3. Thử 7 ngày, bắt đầu 08:00–16:00. Chỉ mở rộng tới **08:00–20:00** sau khi đo chi phí, số lượt dùng ngoài giờ và trạng thái revision. Nếu không đủ dư địa thì giữ 8 giờ, rút ngắn hoặc tắt lịch. Ngoài giờ web vẫn phục vụ, API tự khởi động theo request.
4. Không nâng cấp Pay-As-You-Go, không bỏ Spending Limit, không thêm ping giữ nóng. Nếu credit hết hoặc hết hạn, backend có thể ngừng. Snapshot chỉ bảo đảm một phần nội dung công khai.

### Kiến trúc đích

```text
Trình duyệt /kham-pha
  ├─ IndexedDB theo phiên bản và ngôn ngữ ─────────┐
  ├─ Cloudflare Pages /data/b2/places-preview.json ─┴─> hiện thẻ địa điểm
  └─ GET /api/catalog/api/v1/places?limit=12
       └─ Pages Function /api/* → gateway → catalog → Neon
                                      └─> cập nhật danh sách và cache
```

| Thành phần | Trong khung giờ đã duyệt | Ngoài giờ |
|---|---|---|
| gateway, catalog | min 1, max 2 mỗi app | min 0, max 2 |
| identity | min 0, max 2 | giữ nguyên |
| community, trip, ingestion, intelligence | min 0, max 1 | giữ nguyên |
| Neon, Atlas, CloudAMQP, Cloudinary | giữ gói và giới hạn B1 | không tạo truy vấn nền |
| Cloudflare Pages | giao diện, snapshot và proxy API | giữ nguyên |

Mỗi replica vẫn dùng 0,25 vCPU và 0,5 GiB. Neon vẫn có thể ngủ. Đăng nhập, gợi ý cá nhân, chuyến đi và đánh giá vẫn có thể gặp cold start riêng. Không dùng snapshot để xác nhận quyền, giá hiện tại, thao tác đặt dịch vụ hoặc ghi dữ liệu.

## 2. Ngân sách và điều kiện dừng

Lần kiểm tra 20/12/2026 ghi nhận Azure for Students còn 100 USD, Spending Limit On, hết hạn 27/11/2027. Xác minh lại trước khi chạy. Lần đo API danh sách lần lượt 28,77 giây và 0,64 giây. Hai mẫu này chưa đủ để suy ra p95 hay quy toàn bộ độ trễ cho Azure.

Theo [Azure Container Apps billing](https://learn.microsoft.com/en-us/azure/container-apps/billing), hạn mức tháng dùng chung toàn subscription là 180.000 vCPU-s, 360.000 GiB-s và 2 triệu HTTP request. Ở cấu hình B1, hai hạn mức tài nguyên tương ứng 200 giờ replica tổng cộng. Chỉ tính idle khi revision có min > 0, số replica bằng min, container đã chạy, không xử lý HTTP, CPU dưới 0,01 vCPU và mạng nhận dưới 1.000 byte/s mỗi replica. Broker, log, probe và xử lý nền có thể làm chi phí tăng. Replica do cron scaler tạo với min 0 không đủ điều kiện idle.

Đơn giá tham khảo Malaysia West, USD/giây, lấy từ [Azure Retail Prices API](https://prices.azure.com/api/retail/prices). CPU idle 0,000004, CPU active 0,000028, RAM 0,000004/GiB cho cả hai. Kiểm tra lại bằng PowerShell trước khi chốt lịch.

```powershell
$filter = [uri]::EscapeDataString("armRegionName eq 'malaysiawest' and serviceName eq 'Azure Container Apps'")
(Invoke-RestMethod "https://prices.azure.com/api/retail/prices?`$filter=$filter").Items |
  Where-Object { $_.meterName -like 'Standard *' } |
  Select-Object meterName, retailPrice, unitOfMeasure
```

Chi phí một giờ replica trước grant là 0,0108 USD idle và 0,0324 USD active. Với 30 ngày, H = 2 × giờ mở mỗi ngày × 30. Hai cột sau dùng max(0, H − 200) nhân đơn giá, giả định toàn bộ grant còn dành cho hai app và mỗi app chỉ có một replica trong lịch.

| Giờ/ngày | H | Nếu toàn idle | Nếu toàn active |
|---:|---:|---:|---:|
| 8 | 480 | $3,02 | $9,07 |
| 10 | 600 | $4,32 | $12,96 |
| 12 | 720 | $5,62 | $16,85 |
| 14 | 840 | $6,91 | $20,74 |
| 24 | 1.440 | $13,39 | $40,18 |

Bảng chưa gồm 5 app khác, thời gian ngoài lịch, replica thứ hai, rollout, request vượt grant, storage, log, egress và CI. Không cộng lại grant cho từng dịch vụ. Ngay cả lịch 8 giờ vẫn có thể vượt mục tiêu. Với tháng 31 ngày hoặc bắt đầu giữa tháng, tính lại theo ngày thực. Dự toán thận trọng khi thiếu số liệu là tính toàn active và coi grant đã dùng hết.

**Quy tắc vận hành**. Đặt trần kế hoạch tháng bằng số nhỏ hơn giữa 8 USD và (credit khả dụng sau khoản chờ ghi nhận − 15 USD dự phòng) / số tháng còn lại, tính cả phần tháng. Nếu kết quả không dương thì tắt giữ nóng. Với 100 USD và khoảng 11,2 tháng, mục tiêu ban đầu khoảng 7,6 USD/tháng. Đây là chi phí tiêu credit, không phải cam kết miễn phí vô thời hạn.

## 3. Kiểm tra trước khi làm

Chạy PowerShell tại root repo. Máy vận hành cần Git, Azure CLI có lệnh containerapp, Python, Node/npm theo workflow, GitHub CLI nếu dùng lệnh gh. Dùng đúng tài khoản của chủ dự án. Không in token, chuỗi kết nối hay toàn bộ cấu hình container.

```powershell
git status --short --branch
git remote -v
az account show --query "{name:name,state:state}" -o table
az rest --url 'https://management.azure.com/subscriptions/{subscriptionId}?api-version=2022-12-01' --query subscriptionPolicies
$rg = 'rg-smarttravel-b1'
az containerapp list -g $rg --query "[].[name,location,properties.configuration.activeRevisionsMode,properties.template.scale.minReplicas,properties.template.scale.maxReplicas]" -o table
az containerapp show -g $rg -n gateway --query properties.configuration.ingress.fqdn -o tsv
python backend/platform/azure/ops_monitor.py --hours 24
gh auth status
gh secret list
gh variable list --json name
```

- Nếu chưa đăng nhập, dùng `az login` và `gh auth login`, chọn subscription Azure for Students đúng ID trong Portal. Dừng nếu `spendingLimit` khác `On`, không đọc được credit, sai vùng, sai resource group hoặc app không ở chế độ Single. Đối chiếu số dư trong Azure Portal → Education hoặc Cost Management + Billing → Credits. Nếu Cost Management trả 429, tuân thủ Retry-After và chưa tăng lịch.
- Xác nhận environment `cae-smarttravel-b1`, 7 app khỏe, gateway có ingress HTTPS công khai, các service nội bộ tiếp tục đi qua Gateway. Lưu tên revision khỏe, image tag/digest và Cloudflare deployment ID trước thay đổi vào nơi vận hành được bảo vệ. Không tải secret vào repo.
- Đối chiếu [script B1](backend/platform/azure/deploy_b1.py) và [workflow](.github/workflows/deploy-b1.yml). Khi máy đã có cấu hình B1 hợp lệ, có thể chạy `python backend/platform/azure/deploy_b1.py --check`. Không dùng `--apply` cho bước bật lịch vì lệnh này cập nhật cả 7 app và đặt lại min 0.
- Giữ Hikari minimum idle 0, keepalive 0, pool tối đa 5, JVM và giới hạn RAM B1. Kiểm tra Neon, Atlas, CloudAMQP, Cloudinary bằng dashboard hiện có. Không tạo DB hay pool mới. Giữ giới hạn log và tránh DEBUG/TRACE.
- Trước khi triển khai code, đồng bộ main sạch bằng `git checkout main`, `git pull --ff-only origin main`, tạo nhánh `git switch -c feature/deploy-b2-cache`. Nếu có thay đổi của người khác, giữ nguyên và dùng worktree riêng. Ghi tiến độ theo [progress_fe.md](progress_fe.md) và [progress_be.md](progress_be.md), không ghi nhật ký triển khai vào tài liệu này.

## 4. Cấu hình GitHub và Cloudflare

### 4.1. Kiểm tra lại B1

| Nơi cấu hình | Giá trị cần có |
|---|---|
| GitHub → Settings → Secrets and variables → Actions | Secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` đã dùng ở B1 |
| GitHub Actions | Giữ quyền GHCR theo workflow B1, Azure đăng nhập OIDC. Token Cloudflare chỉ cấp quyền Pages cần thiết trên đúng tài khoản |
| Cloudflare → Workers & Pages → smarttravel-vn → Settings → Variables and Secrets → Production | `GATEWAY_ORIGIN` bằng https:// cộng FQDN gateway ở mục 3, không thêm /api hay dấu / cuối |
| Pages | Production branch main, build bằng GitHub Actions tại frontend, thư mục xuất dist. Không bật thêm build Git tự động trùng |
| Giao diện | Giữ biến OAuth, Photon theo B1, không đưa secret vào biến VITE_*, giữ `VITE_LOCAL_MAILBOX_URL` rỗng |

Giữ [Pages Function](frontend/functions/api/%5B%5Bpath%5D%5D.ts) cho `/api/*`. Sau khi đổi biến Pages cần deploy lại. Kiểm tra cả preview với backend thử nghiệm phù hợp. Không cấp token production cho PR lạ. Không bật Cache Everything cho API. B2 chỉ cần cache file tĩnh, không bắt buộc mua Workers, KV hay Redis.

### 4.2. Tạo snapshot công khai trước build

**Cần thêm** `frontend/scripts/build-catalog-preview.mjs`. Dùng Node fetch gọi ẩn danh từ CI tới URL cố định `https://smarttravel-vn.pages.dev/api/catalog/api/v1/places?limit=12`. Đây là nguồn B1 đang hoạt động cho lần chuyển đổi. Nếu dựng lại từ đầu, cấu hình Pages Function trước hoặc dùng origin gateway HTTPS đã xác minh với cùng đường dẫn. Không tự suy ra origin từ input PR.

1. Chỉ GET, không gửi cookie hay Authorization. Giới hạn 45 giây/lần, tối đa 2 lần cho lỗi tạm thời. Kiểm tra HTTP 200, JSON, `items` là mảng và cấu trúc từng bản ghi theo DTO thực tế. Từ chối HTML trả về bởi SPA, dữ liệu rỗng bất thường và fixture. Không xuất response thô.
2. Ánh xạ sang schema riêng gồm `schemaVersion`, `generatedAt` UTC, `locale`, `items`. Chỉ cho phép ID công khai, tên, slug, ảnh HTTPS đã duyệt, tỉnh, danh mục và tọa độ công khai nếu cần. Loại bỏ thông tin người đăng, email, token, URL ký tạm, nội dung chưa duyệt, thống kê cá nhân và bản ghi demo. Không xuất dữ liệu cần thu hồi ngay nếu chưa có quy trình xóa cache.
3. Ghi atomically vào `frontend/public/data/b2/places-preview.json` trước build, tối đa 12 thẻ và 150 KiB JSON. Ảnh dùng URL thumbnail, không nhúng base64. Taxonomy có thể xuất riêng theo các endpoint mà `cachedTaxonomy` đang gọi. Không để lỗi taxonomy làm mất 12 thẻ.
4. Khi API lỗi, dùng snapshot hợp lệ từ deployment trước nếu tuổi ≤ 24 giờ, giữ nguyên generatedAt. Nếu không có, phát hành giao diện với dữ liệu mở đã kiểm duyệt hoặc chế độ chỉ API. Nếu phát hiện lộ trường nhạy cảm, dừng build và xử lý sự cố. Không đưa file sinh tự động vào Git.
5. Chạy khi deploy frontend hoặc khi chủ nội dung chủ động làm mới sau thay đổi lớn. Snapshot trên Pages không tự đổi theo DB. Quá 24 giờ, trình duyệt bỏ qua, dùng dữ liệu mở và API. Nếu cần duy trì snapshot hằng ngày, bổ sung lịch xuất một lần/ngày trong giờ nóng sau khi kiểm tra quota CI, không tự chạy workflow deploy toàn hệ thống. Khi gỡ địa điểm khẩn cấp, xuất lại ngay, purge URL liên quan và tăng phiên bản cache.

Trong job frontend của workflow B1, thêm bước giữa `npm ci` và `npm run build`, giữ nguyên working-directory frontend. Các lệnh sau chỉ chạy sau khi đã viết script.

```bash
npm ci
node scripts/build-catalog-preview.mjs
npm run build
```

Bổ sung vào [frontend/public/_headers](frontend/public/_headers), giữ nguyên header OAuth hiện có. Kiểm tra response thực tế sau deploy.

```text
/data/b2/*
  Cache-Control: public, max-age=300, must-revalidate
  X-Content-Type-Options: nosniff
```

### 4.3. Sửa luồng tải giao diện

| File | Thay đổi cần làm |
|---|---|
| [ExploreSection.tsx](frontend/src/features/places/ExploreSection.tsx) | Tách Promise.all đang chờ open data, firstPage và taxonomy. Khởi chạy song song nhưng render ngay nguồn hợp lệ đầu tiên. Giữ requestId để bỏ kết quả cũ |
| [catalogCache.ts](frontend/src/features/places/catalogCache.ts) | Giữ cơ chế dùng chung request, thêm IndexedDB cho DTO công khai, giới hạn dung lượng, TTL và xử lý lỗi |
| [client.ts](frontend/src/api/client.ts) | Bổ sung chính sách timeout theo request, retry có deadline và AbortSignal cho GET an toàn. Giữ nguyên refresh token và hành vi ghi |
| [PlaceCard.tsx](frontend/src/features/places/PlaceCard.tsx) | Ánh xạ preview sang dữ liệu hiển thị, ảnh có kích thước cố định và fallback, mở chi tiết bằng ID thật |

- Lần mở mặc định chạy IndexedDB, snapshot, dữ liệu mở và GET thật song song. Ưu tiên API thành công mới nhất, sau đó dữ liệu công khai còn hạn mới nhất. Không để snapshot đến muộn ghi đè API. Chỉ API thật cung cấp cursor. Không tự tải toàn bộ catalog để hiện trang đầu.
- Bộ lọc, từ khóa, địa phương, locale và trang phải khớp khóa cache. Không đưa 12 thẻ mặc định vào kết quả tìm kiếm khác. Phân biệt API trả mảng rỗng hợp lệ với mất kết nối. Ẩn “Xem thêm” nếu chưa có cursor thật. Khi API thành công, thay dữ liệu cũ và loại trùng theo ID.
- IndexedDB dùng tên `smarttravel-public-v1`, tối đa 5 MiB hoặc 100 khóa, xóa khóa cũ nhất khi đầy. TTL danh sách 1 giờ, chi tiết công khai 30 phút, địa phương và danh mục 7 ngày. Hết hạn thì bỏ. Khi storage bị chặn hoặc hết quota, tiếp tục bằng bộ nhớ giới hạn và API. Chỉ lưu response ẩn danh đã lọc. Không cache tài khoản, chuyến đi, bộ sưu tập, thông báo hay dữ liệu admin.
- Hiện skeleton ngay. Sau 2 giây nếu có dữ liệu cũ, hiển thị thời điểm cập nhật. Sau 8 giây chưa có dữ liệu, báo đang kết nối và cho phép hủy. Giữ thẻ hiện có khi API lỗi. Chỉ hiện lỗi toàn trang khi hết nguồn và hết lượt thử. Nút Thử lại tạo một lượt mới, không cần F5.
- Với GET công khai, đặt tối đa 45 giây/lượt, tổng 65 giây gồm chờ, tối đa 2 lần thử lại với khoảng chờ 1 và 3 giây cộng jitter nhỏ. Mỗi lượt lấy min(45 giây, thời gian còn lại). Chỉ thử lại lỗi mạng, timeout nội bộ, 502/503/504. Tôn trọng Retry-After trong deadline. Không retry khi chuyển trang, hủy thủ công, 4xx, lỗi schema hay thao tác ghi. Không lồng retry nhiều tầng. Gateway cloud hiện chờ 30 giây cho upstream, giữ nguyên lúc đầu và đo 504 riêng.
- Mở rộng lần lượt sang trang chủ, bản đồ, chi tiết sau khi Khám phá đạt kiểm thử. Với đăng nhập và ghi dữ liệu chậm, hiển thị trạng thái chờ, ngăn gửi trùng và cho phép kiểm tra lại kết quả.

## 5. Cài lịch giữ nóng Azure

**Chỉ thực hiện sau phê duyệt ở mục 1.** Chọn cập nhật min bằng Azure CLI theo lịch GitHub Actions. Thay đổi scale tạo revision mới, có thể có thời gian chạy chồng và khởi động lại. Với Single mode, luôn kiểm tra revision mới sẵn sàng trước khi tiếp tục. Không dùng cron KEDA min 0 để dự toán theo giá idle.

### 5.1. Quyền và biến cần thêm

1. Trong Entra ID tạo app riêng cho lịch hoặc dùng managed identity có federated credential. Chọn GitHub Actions, đúng owner/repo, entity Branch `main`, audience `api://AzureADTokenExchange`. Không tạo client secret dài hạn.
2. Trong IAM cấp quyền đọc và cập nhật Container Apps ở scope từng resource `gateway` và `catalog` cho principal này. Ưu tiên custom role gồm `Microsoft.App/containerApps/read`, `Microsoft.App/containerApps/write`, `Microsoft.App/containerApps/revisions/read` và quyền đọc operation cần cho CLI. Thử ở môi trường kiểm thử, bổ sung đúng quyền đọc bị thiếu khi có 403. Quyền write có thể đổi nhiều trường ngoài min, phải bảo vệ main và review workflow. Không cấp Owner hoặc quyền sửa billing.
3. Tạo secret Actions `AZURE_B2_CLIENT_ID` của principal mới, dùng lại tenant và subscription ID B1. Tạo repository variables `B2_ENABLED=false`, `B2_END_HOUR=16`, `B2_UNTIL` dạng YYYY-MM-DD theo ngày Việt Nam, là ngày đầu tiên ngừng giữ nóng. Lần đầu đặt bằng ngày bắt đầu cộng 7 ngày. Không tự gia hạn.
4. Tạo workflow dưới đây trong PR riêng sau đợt cache. Đặt concurrency cùng nhóm với B1. GitHub có thể trễ hoặc bỏ lượt chạy, một lượt pending có thể bị thay thế. Kiểm tra cả workflow deploy và lịch sau mỗi lần chạy gần nhau.

### 5.2. Mẫu cần thêm tại `.github/workflows/b2-warm.yml`

Các mốc UTC tương ứng 07:53, 08:13, 16:03, 18:03, 20:03 và 20:33 tại Việt Nam. Lần 07:53 dành vài phút khởi động. Job tính lại giờ thực khi chạy, không gọi API ứng dụng. Mốc 20:33 dự phòng nếu lệnh tắt trước đó trễ. Phần khởi động sớm và cooldown cần cộng vào dự toán.

```yaml
name: B2 warm window
on:
  schedule:
    - cron: '53 0 * * *'
    - cron: '13 1 * * *'
    - cron: '3 9,11,13 * * *'
    - cron: '33 13 * * *'
  workflow_dispatch:
    inputs:
      mode:
        type: choice
        options: [reconcile, 'off']
        default: reconcile
        required: true
permissions:
  contents: read
  id-token: write
concurrency:
  group: deploy-b1-production
  cancel-in-progress: false
jobs:
  reconcile:
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 20
    env:
      TZ: Asia/Ho_Chi_Minh
      RG: rg-smarttravel-b1
      ENABLED: ${{ vars.B2_ENABLED }}
      END_HOUR: ${{ vars.B2_END_HOUR }}
      UNTIL: ${{ vars.B2_UNTIL }}
      MODE: ${{ inputs.mode }}
    steps:
      - uses: azure/login@v2
        with:
          client-id: ${{ secrets.AZURE_B2_CLIENT_ID }}
          tenant-id: ${{ secrets.AZURE_TENANT_ID }}
          subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}
      - name: Reconcile minimum replicas
        shell: bash
        run: |
          set -euo pipefail
          desired=0
          today=$(date +%F)
          now=$(date +%H%M)
          if [[ "$MODE" != off && "$ENABLED" == true &&
                "$END_HOUR" =~ ^(16|18|20)$ &&
                "$UNTIL" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ &&
                "$today" < "$UNTIL" && "$now" > "0752" &&
                "$now" < "${END_HOUR}00" ]] &&
             [[ "$(date -d "$UNTIL" +%F 2>/dev/null)" == "$UNTIL" ]]; then
            desired=1
          fi
          failed=0
          for app in gateway catalog; do
            current=$(az containerapp show -g "$RG" -n "$app" \
              --query properties.template.scale.minReplicas -o tsv) || { failed=1; continue; }
            if [[ "$current" != "$desired" ]]; then
              az containerapp update -g "$RG" -n "$app" --min-replicas "$desired" \
                --only-show-errors -o none || { failed=1; continue; }
            fi
            ready=false
            for attempt in {1..24}; do
              state=$(az containerapp show -g "$RG" -n "$app" \
                --query '[properties.template.scale.minReplicas,properties.latestRevisionName,properties.latestReadyRevisionName]' \
                -o tsv) || break
              read -r actual latest serving <<< "$(echo "$state" | tr '\n' ' ')"
              if [[ "$actual" == "$desired" && -n "$latest" && "$latest" == "$serving" ]]; then
                ready=true
                break
              fi
              sleep 10
            done
            echo "$app min=$desired ready=$ready"
            if [[ "$ready" != true ]]; then failed=1; fi
          done
          exit "$failed"
```

Kiểm tra runner có `az containerapp update --help` và hỗ trợ `--min-replicas`. Nếu cần, cài extension containerapp đã thử nghiệm trước bước reconcile. Bật thông báo workflow thất bại cho người vận hành. Nếu CLI thất bại một phần, xác minh cả hai app ngay và dùng mục 9. Mẫu này chưa tự đọc billing, chưa tự tắt theo số tiền và không bảo đảm tắt khi GitHub hoặc OIDC mất kết nối.

### 5.3. Trình tự bật

- Merge workflow với `B2_ENABLED=false`. Actions → B2 warm window → Run workflow → main → off. Xác nhận cả hai min 0, không có revision mới khi giá trị đã đúng.
- Sau khi phê duyệt, trong giờ thử đặt ngày kết thúc hợp lệ, giờ 16, bật true rồi chạy reconcile. Xác nhận min 1, revision Ready, số replica và API. Chạy reconcile lần nữa phải giữ nguyên revision. Thử off, kiểm tra min 0. Nếu quay lại chạy thử, dùng reconcile. Lệnh off đơn lẻ chỉ có hiệu lực tới lần reconcile tiếp theo.
- Sau giờ kết thúc xác minh min 0 và kiểm tra số replica sau cooldown 300 giây. Traffic và RabbitMQ có thể giữ replica chạy. Nếu không còn cần B2, đặt false, chạy off, xác minh rồi mới disable workflow.
- Sau deploy B1 hoặc đổi image luôn chạy reconcile và so sánh lại HTTP scaler, RabbitMQ scaler, giới hạn max, biến môi trường, ingress và health probes. Không lưu bản xuất chứa secret vào Git.

## 6. Kiểm thử và phát hành

### 6.1. Trước merge

```powershell
Push-Location frontend
npm ci
npm run test:contracts
npm run build
npm run test:browser:filters
Pop-Location
git diff --check
git status --short --branch
```

Cài browser và chạy frontend theo yêu cầu của [script bộ lọc](frontend/scripts/browser-filters.mjs) trước bài browser. Kiểm tra từng exit code. Bổ sung test riêng cho exporter, cache, abort và deadline bằng đồng hồ giả. Dùng actionlint cho workflow và chạy thử trên tài nguyên kiểm thử nếu có. Không dùng production để giả lập lỗi bằng cách tắt service.

| Kịch bản | Điều kiện đạt |
|---|---|
| Trình duyệt mới, API bị trì hoãn 35 giây bằng mock | Có thẻ thật từ snapshot trong 2 giây, sau đó cập nhật đúng ID, không cần F5 |
| API lần đầu 504 rồi 200 | Tự phục hồi, không nhấp nháy màn hình lỗi hoặc request trùng |
| API 401/403, POST đăng nhập, hủy khi chuyển trang | Không retry do cơ chế B2 |
| Snapshot lỗi, quá hạn, IndexedDB bị chặn | API vẫn hoạt động, không crash và không dùng dữ liệu quá hạn |
| Đổi bộ lọc khi response cũ đang về, API trả rỗng | Đúng bộ lọc mới, không hiển thị thẻ mặc định sai |
| Đổi tài khoản, đăng xuất, xem Network và IndexedDB | Không còn dữ liệu riêng tư trong snapshot hoặc cache công khai |
| Lịch tắt, biến thiếu, hết ngày, chạy lặp, job bị trễ | Min đúng theo giờ thực, không rollout thừa, 5 app khác giữ nguyên |
| Mất quyền Azure hoặc lỗi cập nhật một app | Workflow báo lỗi, người trực nhận thông báo và xác minh thủ công |

### 6.2. Phát hành có kiểm soát

1. PR cache phải kèm test và progress đúng quy tắc repo. Review và CI đạt trước khi merge. Workflow B1 tự deploy từ main, thay đổi chỉ Markdown bị bỏ qua. Kiểm tra job Cloudflare thực sự chạy vì thiếu token có thể làm bước bị skip.
2. Khi cần chạy lại riêng frontend sau khi main có code, dùng `gh workflow run deploy-b1.yml --ref main -f targets=frontend`. Không chọn `all` cho thay đổi giao diện. Kiểm tra deployment ID, commit SHA, Pages Functions và biến Production.
3. Đo bản cache với min 0 trước. Để backend ngủ tự nhiên, mở cửa sổ ẩn danh và ghi thời điểm có thẻ đầu tiên trước khi dùng curl. Lệnh curl có thể đánh thức backend. Không tự động ping định kỳ.
4. Nếu còn cần giữ nóng, thực hiện PR lịch và quy trình mục 5. Kiểm tra sau khi đổi revision, sau giờ tắt và sáng hôm sau. Lưu bằng chứng đã lọc vào hai file progress theo phạm vi.

```powershell
$site = 'https://smarttravel-vn.pages.dev'
$preview = Invoke-RestMethod "$site/data/b2/places-preview.json"
$preview | Select-Object schemaVersion, generatedAt, locale
$preview.items.Count
curl.exe -sSI "$site/data/b2/places-preview.json"
curl.exe -sS --max-time 65 -o NUL -w "HTTP %{http_code} type=%{content_type} time=%{time_total}s\n" "$site/api/catalog/api/v1/places?limit=12"
az containerapp list -g rg-smarttravel-b1 --query "[].[name,properties.template.scale.minReplicas,properties.latestRevisionName,properties.latestReadyRevisionName]" -o table
```

Xác minh JSON có thẻ thật khi đã xuất snapshot. Nếu chủ động chạy chế độ chỉ API, ghi rõ thiếu snapshot và chưa đạt mục tiêu cold start. Không tính HTTP 200 trả HTML là thành công.

## 7. Theo dõi chi phí và quyết định sau 7 ngày

1. Azure Portal → Cost Management + Billing → chọn đúng subscription → Budgets → Add. Tạo budget tháng 8 USD, ngày hết không muộn hơn hạn credit, email người vận hành. Tạo cảnh báo actual 62,5%, 87,5%, 100% và forecast 100%. Nếu giao diện chỉ nhận số nguyên, dùng 62%, 87%, 100%. Theo dõi toàn subscription, lọc thêm resource group khi phân tích.
2. Khi chạm 5 USD kiểm tra nguồn chi. Khi chạm 7 USD hoặc forecast vượt mục tiêu cá nhân ở mục 2, giảm giờ hoặc tắt. Khi đạt 8 USD, credit còn ≤ 15 USD hoặc mất khả năng theo dõi chi phí, đặt false và chạy off ngay. Budget chỉ gửi cảnh báo. Các hành động ở đây do người vận hành thực hiện. Không chờ mốc 9 USD.
3. Mỗi ngày trong tuần thử, kiểm tra Cost Analysis theo meter và resource, Credits, Azure Monitor → Replicas, CPU, Network In, Requests, Restart Count và lỗi 5xx. Dùng `python backend/platform/azure/ops_monitor.py --hours 168` để đối chiếu. Kiểm tra cả quota GitHub Actions, Pages Functions, log, Neon và broker. Dữ liệu billing có độ trễ, chi phí 0 đầu tháng có thể do grant.
4. Đo tối thiểu 20 lượt mỗi nhóm khi có đủ lưu lượng, tách khách mới, khách quay lại, trong giờ và ngoài giờ. Ghi số mẫu, p50/p95 thời gian có thẻ đầu tiên, thời gian API, tỷ lệ lỗi và số lần cần F5. Dùng Performance marks trên trình duyệt, không ghi định danh người dùng. Nếu chưa đủ mẫu, ghi thiếu và chưa tăng giờ.
5. Sau 7 ngày, dự phóng theo giờ replica thực tế và tỷ lệ active/idle từ meter, cộng phần chi khác, tính grant một lần cho cả tháng. Nếu thiếu meter do grant, dùng kịch bản thận trọng mục 2. Chỉ gia hạn khi p95 thẻ đầu ≤ 2 giây với snapshot hợp lệ, không có lỗi nghiêm trọng, lịch tắt đáng tin cậy và dự báo còn dưới trần. Nếu cache đã đủ nhanh và giữ nóng không cải thiện API đáng kể, quay về lịch tắt. Đánh giá lại mỗi tháng và trước hạn credit 30 ngày.

## 8. Chẩn đoán nhanh

| Triệu chứng | Kiểm tra và xử lý |
|---|---|
| JSON trả 200 nhưng nội dung HTML | Kiểm tra dist/data/b2, thứ tự build và SPA fallback. Loại snapshot lỗi |
| 503 GATEWAY_NOT_CONFIGURED | Sửa GATEWAY_ORIGIN ở đúng môi trường rồi deploy lại Pages |
| 504 GATEWAY_WARMING_UP hoặc 502 | So khớp thời điểm với readiness, restart, Neon và timeout Gateway. Giữ thẻ cũ nếu hợp lệ |
| API nhanh nhưng giao diện chậm | Kiểm tra Promise.all, taxonomy, tải tất cả các trang, ảnh quá lớn và request lặp |
| Chi phí tăng dù ít khách | Xem active meter, số revision, network nền, broker, CPU, log và min ngoài giờ. Tắt lịch trước khi điều tra tiếp |
| Lịch không chạy | Kiểm tra default branch, Actions quota, workflow bị disable, OIDC, concurrency và giờ UTC. Không chờ cron kế tiếp nếu min vẫn là 1 |

## 9. Quay về B1 và xử lý khẩn cấp

**Tắt giữ nóng trước**. Từ root repo đúng remote, tài khoản có quyền Actions và Azure, chạy các lệnh sau khi workflow đã được cài.

```powershell
gh variable set B2_ENABLED --body false
gh workflow run b2-warm.yml --ref main -f mode=off
gh run list --workflow b2-warm.yml --limit 3
```

Nếu Actions không hoạt động, chặn workflow bật lại, kiểm tra không còn job đang ghi cấu hình, xác minh subscription ở mục 3 rồi chạy trực tiếp. Chỉ thay đổi hai app B2.

```powershell
$rg = 'rg-smarttravel-b1'
foreach ($app in @('gateway','catalog')) {
  $min = az containerapp show -g $rg -n $app --query properties.template.scale.minReplicas -o tsv
  if ($LASTEXITCODE -ne 0) { Write-Warning "Không đọc được $app"; continue }
  if ($min -ne '0') {
    az containerapp update -g $rg -n $app --min-replicas 0 --only-show-errors -o none
    if ($LASTEXITCODE -ne 0) { Write-Warning "Chưa tắt được $app" }
  }
}
az containerapp list -g $rg --query "[].[name,properties.template.scale.minReplicas,properties.latestRevisionName,properties.latestReadyRevisionName]" -o table
```

Xác nhận 7 min đều 0, revision mới Ready, scaler khác còn nguyên và không có lịch bật lại. Kiểm tra sau cooldown và sau mốc mở tiếp theo. Nếu lỗi chỉ liên quan lịch, giữ cache đang hoạt động.

Nếu lỗi giao diện, Cloudflare Pages → smarttravel-vn → Deployments → chọn bản production tốt đã lưu → Rollback. Xác minh cả Function và biến môi trường. Tạo PR hoàn tác phần lỗi để lần deploy tiếp theo không đưa lỗi trở lại. Khi có dữ liệu không được phép công khai, dừng xuất, gỡ file, purge cache, phát hành phiên bản xóa IndexedDB cũ và kiểm tra cả URL deployment trước. Không thể thu hồi ngay bản đã tải trên thiết bị ngoại tuyến. Không xóa database hoặc resource group để rollback B2.

## 10. Tài liệu vận hành chính thức

- [Giá và điều kiện tính phí Azure Container Apps](https://learn.microsoft.com/en-us/azure/container-apps/billing) · [Cơ chế revision](https://learn.microsoft.com/en-us/azure/container-apps/revisions) · [Azure CLI containerapp](https://learn.microsoft.com/en-us/cli/azure/containerapp)
- [Spending Limit](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit) · [Tạo Azure Budget](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets)
- [GitHub Actions schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [OIDC cho Azure](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-azure)
- [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/) · [Pages Functions routing](https://developers.cloudflare.com/pages/functions/routing/) · [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## 11. Điểm vào cấu hình B2 trong source

- [b2_schedule.py](backend/platform/azure/b2_schedule.py) là chính sách giờ dùng chung cho workflow và lệnh vận hành. Chỉ nhận hạn hiệu lực tối đa 7 ngày tính từ ngày chạy, 07:53 tới giờ kết thúc tại Việt Nam, cấu hình thiếu hoặc sai chọn min 0. Người dùng yêu cầu triển khai đầy đủ B2 ngày 23/12/2026, bao gồm ngoại lệ giữ nóng hai app trong lịch thử. Đối chiếu bằng chứng triển khai tại [progress_be.md](progress_be.md).
- [b2-warm.yml](.github/workflows/b2-warm.yml) dùng danh tính riêng `id-smarttravel-b2`, OIDC chỉ trên main, secret `AZURE_B2_CLIENT_ID`. Cấp role Container Apps Contributor tại đúng hai resource gateway/catalog, không cấp toàn subscription. Các biến `B2_ENABLED`, `B2_END_HOUR`, `B2_UNTIL` điều khiển lịch. Tắt bằng false rồi chạy mode off. GitHub có thể trễ hoặc bỏ lịch nên vẫn cần xác minh sau giờ kết thúc.
- Job `frontend` trong [ci.yml](.github/workflows/ci.yml) chạy Node, contract, build và browser mock trên PR; test lịch Python chạy ở [p03-tooling.yml](.github/workflows/p03-tooling.yml). [b2-preview-refresh.yml](.github/workflows/b2-preview-refresh.yml) làm mới frontend một lần/ngày lúc 09:23 Việt Nam bằng workflow deploy hiện có. Sửa snapshot không rollout backend. Kiểm tra quota CI và Pages Functions theo tài khoản hiện tại.
- `npm run test:b2`, `npm run test:browser:b2`, `npm run snapshot:b2` là các lệnh tại frontend. Lệnh browser dùng `B2_FRONTEND_URL`, mặc định http://127.0.0.1:5175, cần Vite và Chromium. Snapshot chỉ lấy API công khai ẩn danh và được tạo trước build. Khi snapshot không hợp lệ và không có bản cũ còn hạn, build dừng. Chỉ dùng `B2_ALLOW_API_ONLY=true` khi chủ động chấp nhận chế độ chỉ API.
- IndexedDB chỉ lưu snapshot tĩnh đã xác minh và lọc trường. Response từ TravelClient có thể mang bearer nên không lưu bền, kể cả sau khi ánh xạ trường. Cache API trong bộ nhớ hiện có tiếp tục hoạt động. Việc merge open data và catalog đầy đủ vẫn chạy nền nhằm giữ hành vi bộ lọc cũ.
- Budget 8 USD là cảnh báo tiêu credit, không tự ngắt tài nguyên. Giữ Spending Limit On và kiểm tra cả phí ngoài compute. Không suy ra mức tiêu thực tế từ chi phí tháng đang bằng 0 khi grant chưa hết.
- Trang chủ và Khám phá tải snapshot ẩn danh ngay từ HTML, trước khi React khởi động. Module preview tái sử dụng bản phản hồi bằng clone trong 30 giây đầu, sau đó fetch bình thường. CSS phông Google tải không chặn hiển thị ban đầu và vẫn áp dụng khi sẵn sàng. Đo cả thời gian từ điều hướng và thời gian riêng của dữ liệu, tránh nhầm kết quả mock với tốc độ mạng production.
- Federated credential phải khớp chính xác subject claim mà GitHub phát hành cho repo này. Nếu log Azure Login hiển thị subject có ID bất biến sau owner/repository, cấu hình theo claim đó thay vì mẫu tên repo cũ. Giữ issuer GitHub, audience AzureADTokenExchange và ref main chính xác, không dùng wildcard. Đọc claim trong log đăng nhập, không sao chép token vào terminal, tài liệu hoặc Git.
