package vn.smarttravel.catalog.contribute.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.contribute.dto.AdminPlaceStatusPatchRequest;
import vn.smarttravel.catalog.contribute.dto.ApprovePlaceRequest;
import vn.smarttravel.catalog.contribute.dto.PlaceContributeRequest;
import vn.smarttravel.catalog.contribute.repository.PlaceContributeRepository;
import vn.smarttravel.catalog.contribute.support.GoogleMapsUrlParser;
import vn.smarttravel.catalog.media.service.ImageSanitizer;
import vn.smarttravel.catalog.shared.http.LimitedBodyHandler;

@Service
public class PlaceContributeService {
    public static final int MAX_FILE_BYTES = 10 * 1024 * 1024;
    public static final int MAX_IMAGES = 10;

    private static final byte[] PNG_MAGIC = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10};
    private static final byte[] PDF_MAGIC = new byte[]{0x25, 0x50, 0x44, 0x46, 0x2D};
    private static final java.util.regex.Pattern CONTRIBUTE_IMAGE_PATTERN =
            java.util.regex.Pattern.compile("^/api/catalog/api/v1/contribute-files/([0-9a-fA-F-]{36})$");
    private static final java.util.regex.Pattern CONTRIBUTE_LICENSE_PATTERN =
            java.util.regex.Pattern.compile("^/api/catalog/api/v1/contribute-licenses/([0-9a-fA-F-]{36})$");

    public record StoredFile(String filename, String mimeType, byte[] bytes, boolean publicVisible) {
        public StoredFile(String filename, String mimeType, byte[] bytes) {
            this(filename, mimeType, bytes, false);
        }
    }

    private final PlaceContributeRepository repository;
    private final String identitySessionUri;
    private final String identityBaseUrl;
    private final String internalSecret;
    private final HttpClient httpClient;
    private final ObjectMapper json = new ObjectMapper();

    public PlaceContributeService(
            PlaceContributeRepository repository,
            String identitySessionUri) {
        this(repository, identitySessionUri, "", "");
    }

    @Autowired
    public PlaceContributeService(
            PlaceContributeRepository repository,
            @Value("${security.identity-session-uri:}") String identitySessionUri,
            @Value("${catalog.identity-url:}") String identityBaseUrl,
            @Value("${catalog.internal-secret:}") String internalSecret) {
        this.repository = repository;
        this.identitySessionUri = identitySessionUri == null ? "" : identitySessionUri.trim();
        this.identityBaseUrl = identityBaseUrl == null ? "" : identityBaseUrl.trim().replaceAll("/+$", "");
        this.internalSecret = internalSecret == null ? "" : internalSecret.trim();
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    public Map<String, Object> uploadFile(Jwt jwt, byte[] bytes, String declaredMime, String originalFilename, String rawKind) {
        UUID actorId = requireAuthenticatedUser(jwt);
        String kind = rawKind == null || rawKind.isBlank() ? "IMAGE" : rawKind.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("IMAGE", "LICENSE").contains(kind)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Loại tệp tải lên không hợp lệ (IMAGE hoặc LICENSE).");
        }
        if (bytes == null || bytes.length < 5 || bytes.length > MAX_FILE_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dung lượng tệp phải từ 5 byte đến tối đa 10MB.");
        }
        String mimeType = detectAndValidateMime(bytes, declaredMime, "LICENSE".equals(kind));
        byte[] storedBytes = bytes;
        long storedSize = bytes.length;
        String sha256;
        String sanitizerVersion = null;
        Instant sanitizedAt = null;
        if (!"application/pdf".equals(mimeType)) {
            ImageSanitizer.SanitizedImage clean = ImageSanitizer.sanitize(bytes, declaredMime, true);
            storedBytes = clean.bytes();
            mimeType = clean.mimeType();
            storedSize = clean.byteSize();
            sha256 = clean.checksum();
            sanitizerVersion = clean.sanitizerVersion();
            sanitizedAt = clean.sanitizedAt();
        } else {
            sha256 = sha256Hex(bytes);
        }
        String safeName = sanitizeFilename(originalFilename, mimeType);
        UUID fileId = UUID.randomUUID();
        repository.saveFile(fileId, actorId, kind, safeName, mimeType, storedSize, sha256, storedBytes, sanitizerVersion, sanitizedAt);

        String url = "LICENSE".equals(kind)
                ? "/api/catalog/api/v1/contribute-licenses/" + fileId
                : "/api/catalog/api/v1/contribute-files/" + fileId;

        return Map.of(
                "file_id", fileId,
                "url", url,
                "kind", kind,
                "file_name", safeName,
                "mime_type", mimeType,
                "byte_size", storedSize);
    }

    public StoredFile readPublicImage(UUID fileId) {
        return readPublicImage(null, fileId);
    }

    public StoredFile readPublicImage(Jwt jwt, UUID fileId) {
        var row = repository.findFile(fileId, "IMAGE");
        boolean isPublic = repository.isContributeImagePubliclyVisible(fileId);
        if (!isPublic) {
            if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
            }
            UUID actorId = requireAuthenticatedUser(jwt);
            var roles = jwt.getClaimAsStringList("roles");
            boolean isAdmin = roles != null && roles.contains("ADMIN");
            UUID ownerId = (UUID) row.get("owner_user_id");
            if (!isAdmin && !actorId.equals(ownerId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Bạn không có quyền truy cập hình ảnh chưa duyệt này.");
            }
        }
        return new StoredFile(
                (String) row.get("original_filename"),
                (String) row.get("mime_type"),
                (byte[]) row.get("file_bytes"),
                isPublic);
    }

    public StoredFile readLicenseDocument(Jwt jwt, UUID fileId) {
        UUID actorId = requireAuthenticatedUser(jwt);
        var roles = jwt.getClaimAsStringList("roles");
        boolean isAdmin = roles != null && roles.contains("ADMIN");
        var row = repository.findFile(fileId, "LICENSE");
        UUID ownerId = (UUID) row.get("owner_user_id");
        if (!isAdmin && !actorId.equals(ownerId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Bạn không có quyền truy cập giấy phép cơ sở này.");
        }
        return new StoredFile(
                (String) row.get("original_filename"),
                (String) row.get("mime_type"),
                (byte[]) row.get("file_bytes"));
    }

    public Map<String, Object> contribute(Jwt jwt, PlaceContributeRequest req) {
        UUID actorId = requireAuthenticatedUser(jwt);
        List<String> roles = jwt.getClaimAsStringList("roles");
        String claimAccountType = jwt.getClaimAsString("accountType");
        boolean isBusiness = "BUSINESS".equalsIgnoreCase(claimAccountType)
                || (roles != null && roles.contains("BUSINESS"));

        if (!isBusiness && (roles == null || (!roles.contains("USER") && !roles.contains("ADMIN")))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing role");
        }

        if (isBusiness) {
            String kycStatus = resolveLiveKycStatus(jwt);
            if (!"APPROVED".equalsIgnoreCase(kycStatus)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Tài khoản doanh nghiệp chưa được duyệt KYC");
            }
        }

        String name = trimToNull(req.name());
        if (name == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    isBusiness ? "Tên cơ sở kinh doanh / Chi nhánh là bắt buộc." : "Tên địa điểm là bắt buộc.");
        }

        String description = trimToNull(req.description());
        if (description == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Mô tả địa điểm / cơ sở kinh doanh là bắt buộc.");
        }

        String googleMapsUrl = trimToNull(req.googleMapsUrl());
        if (isBusiness && googleMapsUrl == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Link Google Maps của cơ sở là bắt buộc.");
        }
        if (googleMapsUrl != null && !GoogleMapsUrlParser.isValidGoogleMapsUrl(googleMapsUrl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Link Google Maps không hợp lệ.");
        }

        GoogleMapsUrlParser.Coordinates coords = resolveCoordinates(googleMapsUrl, req.latitude(), req.longitude());

        List<String> cleanImages = sanitizeStringList(req.imageUrls(), MAX_IMAGES);
        if (req.imageUrls() != null && req.imageUrls().size() > MAX_IMAGES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chỉ được phép tải lên tối đa 10 hình ảnh.");
        }
        for (String imgUrl : cleanImages) {
            validateOwnedContributeFile(actorId, imgUrl, "IMAGE", CONTRIBUTE_IMAGE_PATTERN);
        }

        String branchLicenseUrl = trimToNull(req.branchLicenseUrl());
        if (isBusiness) {
            if (branchLicenseUrl == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Giấy chứng nhận đăng ký kinh doanh của cơ sở/chi nhánh là bắt buộc.");
            }
            if (cleanImages.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Cơ sở kinh doanh phải tải lên tối thiểu 1 hình ảnh (tối đa 10 ảnh).");
            }
        }
        if (branchLicenseUrl != null) {
            validateOwnedContributeFile(actorId, branchLicenseUrl, "LICENSE", CONTRIBUTE_LICENSE_PATTERN);
        }

        String businessCategory = trimToNull(req.businessCategory());
        List<UUID> resolvedCategoryIds = repository.resolveCategoryIds(req.categoryIds(), businessCategory);
        if (isBusiness && businessCategory == null && resolvedCategoryIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Loại hình kinh doanh là bắt buộc.");
        }

        List<String> cleanServices = sanitizeStringList(req.services(), 50);
        String address = Optional.ofNullable(trimToNull(req.address())).orElse(name);
        UUID geoUnitId = repository.resolveGeographicUnitId(req.geographicUnitId(), coords.latitude(), coords.longitude());

        String authorType = isBusiness ? "BUSINESS" : "USER";
        String initialStatus = isBusiness ? "PUBLISHED" : "PENDING_APPROVAL";

        var created = repository.createContribution(
                actorId,
                authorType,
                initialStatus,
                name,
                address,
                description,
                coords.latitude(),
                coords.longitude(),
                geoUnitId,
                googleMapsUrl,
                branchLicenseUrl,
                businessCategory,
                cleanServices,
                cleanImages,
                resolvedCategoryIds,
                req.price());

        UUID createdId = (UUID) created.get("place_id");
        if (isBusiness) {
            sendUserNotification(
                    actorId,
                    "PLACE_CONTRIBUTE_PUBLISHED",
                    "Đã xuất bản cơ sở kinh doanh: " + name,
                    "Cơ sở kinh doanh \"" + name + "\" của bạn đã được xuất bản trực tiếp trên bản đồ và danh mục SmartTravel.",
                    null,
                    "PUBLISHED",
                    createdId);
        } else {
            sendUserNotification(
                    actorId,
                    "PLACE_CONTRIBUTE_SUBMITTED",
                    "Đã gửi bài đóng góp địa điểm: " + name,
                    "Bài đóng góp địa điểm \"" + name + "\" đã được ghi nhận và đang chờ Quản trị viên kiểm duyệt trước khi hiển thị công khai.",
                    null,
                    "PENDING_APPROVAL",
                    createdId);
        }
        return created;
    }

    public Map<String, Object> myContributions(Jwt jwt, int limit) {
        UUID actorId = requireAuthenticatedUser(jwt);
        int boundedLimit = Math.max(1, Math.min(100, limit));
        var items = repository.listByAuthor(actorId, boundedLimit);
        return pageEnvelope(items);
    }

    public Map<String, Object> adminListContributions(
            Jwt jwt,
            String statusFilter,
            String authorTypeFilter,
            Boolean hasBranchLicense,
            int limit) {
        requireAdmin(jwt);
        int boundedLimit = Math.max(1, Math.min(100, limit));
        String normalizedStatus = statusFilter == null || statusFilter.isBlank() ? "PENDING_APPROVAL" : statusFilter.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("PENDING_APPROVAL", "PUBLISHED", "REJECTED", "HIDDEN", "ALL").contains(normalizedStatus)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid status filter");
        }
        var items = repository.listForAdminModeration(normalizedStatus, authorTypeFilter, hasBranchLicense, boundedLimit);
        return pageEnvelope(items);
    }

    public Map<String, Object> adminUpdatePlaceStatus(
            Jwt jwt,
            UUID placeId,
            Long expectedVersion,
            AdminPlaceStatusPatchRequest body) {
        UUID adminId = requireAdmin(jwt);
        String raw = body == null || body.status() == null ? "" : body.status().trim().toUpperCase(Locale.ROOT);
        String targetStatus = switch (raw) {
            case "APPROVE", "PUBLISHED" -> "PUBLISHED";
            case "REJECT", "REJECTED" -> "REJECTED";
            case "HIDDEN" -> "HIDDEN";
            case "PENDING_APPROVAL" -> "PENDING_APPROVAL";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Trạng thái duyệt không hợp lệ (PUBLISHED, REJECTED hoặc HIDDEN).");
        };
        String reason = trimToNull(body.rejectionReason());
        if ("REJECTED".equals(targetStatus) && reason == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Vui lòng nhập lý do từ chối bài đóng góp.");
        }
        var updated = repository.moderatePlaceStatus(placeId, adminId, expectedVersion, targetStatus, reason);
        if (updated.get("created_by") instanceof UUID authorId) {
            String placeName = Objects.toString(updated.get("name"), "Địa điểm");
            if ("PUBLISHED".equals(targetStatus)) {
                sendUserNotification(
                        authorId,
                        "PLACE_CONTRIBUTE_APPROVED",
                        "Bài đóng góp địa điểm đã được phê duyệt: " + placeName,
                        "Địa điểm \"" + placeName + "\" của bạn đã được Quản trị viên phê duyệt và xuất bản công khai.",
                        reason,
                        "PUBLISHED",
                        placeId);
            } else if ("REJECTED".equals(targetStatus) || "HIDDEN".equals(targetStatus)) {
                sendUserNotification(
                        authorId,
                        "PLACE_CONTRIBUTE_" + targetStatus,
                        ("REJECTED".equals(targetStatus) ? "Bài đóng góp địa điểm bị từ chối: " : "Bài đăng địa điểm đã bị tạm ẩn: ") + placeName,
                        "Địa điểm \"" + placeName + "\" chưa đạt tiêu chuẩn hiển thị công khai.",
                        reason,
                        targetStatus,
                        placeId);
            }
        }
        return updated;
    }

    public Map<String, Object> adminQuickEditAndApprove(
            Jwt jwt,
            UUID placeId,
            Long expectedVersion,
            ApprovePlaceRequest body) {
        UUID adminId = requireAdmin(jwt);
        ApprovePlaceRequest req = body == null
                ? new ApprovePlaceRequest(null, null, null, null, null, null, null, null)
                : body;
        if ((req.latitude() != null) != (req.longitude() != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Vui lòng cung cấp đồng thời cả latitude và longitude khi chỉnh sửa tọa độ.");
        }
        if (req.latitude() != null && (!Double.isFinite(req.latitude()) || !Double.isFinite(req.longitude())
                || Math.abs(req.latitude()) > 90.0 || Math.abs(req.longitude()) > 180.0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tọa độ vĩ độ/kinh độ không hợp lệ.");
        }
        if (req.retainedImageUrls() != null && req.retainedImageUrls().size() > MAX_IMAGES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tối đa 10 hình ảnh được giữ lại.");
        }
        List<String> cleanServices = req.services() != null ? sanitizeStringList(req.services(), 50) : null;
        List<String> cleanImages = req.retainedImageUrls() != null ? sanitizeStringList(req.retainedImageUrls(), MAX_IMAGES) : null;
        if (cleanImages != null) {
            var existing = repository.findContributionById(placeId);
            @SuppressWarnings("unchecked")
            List<String> originalImages = existing.get("image_urls") instanceof List<?> list
                    ? list.stream().map(Object::toString).toList()
                    : List.of();
            for (String url : cleanImages) {
                if (!originalImages.contains(url)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Danh sách ảnh giữ lại chỉ được chứa ảnh gốc của chính bài đóng góp này.");
                }
            }
        }

        var updated = repository.quickEditAndApprove(
                placeId,
                adminId,
                expectedVersion,
                trimToNull(req.name()),
                req.description(),
                trimToNull(req.category()),
                cleanServices,
                req.geographicUnitId(),
                req.latitude(),
                req.longitude(),
                cleanImages);

        if (updated.get("created_by") instanceof UUID authorId) {
            String placeName = Objects.toString(updated.get("name"), "Địa điểm");
            sendUserNotification(
                    authorId,
                    "PLACE_CONTRIBUTE_APPROVED",
                    "Bài đóng góp đã được biên tập & xuất bản: " + placeName,
                    "Địa điểm \"" + placeName + "\" đã được Quản trị viên chuẩn hóa thông tin và phê duyệt xuất bản công khai.",
                    null,
                    "PUBLISHED",
                    placeId);
        }
        return updated;
    }

    private void sendUserNotification(
            UUID userId,
            String notificationType,
            String title,
            String bodyText,
            String reason,
            String statusBadge,
            UUID placeId) {
        if (userId == null || identityBaseUrl.isBlank() || internalSecret.isBlank()) {
            return;
        }
        try {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("title", title);
            payload.put("body", bodyText);
            payload.put("category", "CONTRIBUTE");
            payload.put("status_badge", statusBadge);
            if (placeId != null) payload.put("object_id", placeId.toString());
            if (reason != null && !reason.isBlank()) payload.put("reason", reason);
            var envelope = new LinkedHashMap<String, Object>();
            envelope.put("user_id", userId.toString());
            envelope.put("notification_type", notificationType);
            envelope.put("payload", payload);
            byte[] bytes = json.writeValueAsBytes(envelope);
            HttpRequest req = HttpRequest.newBuilder(URI.create(identityBaseUrl + "/internal/v1/notifications"))
                    .timeout(Duration.ofSeconds(2))
                    .header("Content-Type", "application/json")
                    .header("X-Internal-Secret", internalSecret)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(bytes))
                    .build();
            httpClient.send(req, HttpResponse.BodyHandlers.discarding());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (Exception ignored) {
            // Best-effort notification delivery; never roll back Catalog persistence if Identity is unreachable.
        }
    }

    private String resolveLiveKycStatus(Jwt jwt) {
        if (!identitySessionUri.isBlank() && jwt.getTokenValue() != null && !jwt.getTokenValue().isBlank()) {
            try {
                HttpRequest req = HttpRequest.newBuilder(URI.create(identitySessionUri))
                        .timeout(Duration.ofSeconds(3))
                        .header("Authorization", "Bearer " + jwt.getTokenValue())
                        .POST(HttpRequest.BodyPublishers.noBody())
                        .build();
                HttpResponse<byte[]> resp = httpClient.send(req, new LimitedBodyHandler(16384, Duration.ofSeconds(3)));
                if (resp.statusCode() == 200 && resp.body() != null && resp.body().length > 0) {
                    Map<String, Object> parsed = json.readValue(resp.body(), new TypeReference<>() {});
                    Object liveKyc = parsed.get("kyc_status");
                    if (liveKyc instanceof String kyc && !kyc.isBlank()) {
                        return kyc.trim().toUpperCase(Locale.ROOT);
                    }
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Identity verification unavailable");
            } catch (Exception ignored) {
                // Fall through to signed JWT claim if live session endpoint does not return kyc_status.
            }
        }
        String claimKyc = jwt.getClaimAsString("kycStatus");
        if (claimKyc == null || claimKyc.isBlank()) {
            claimKyc = jwt.getClaimAsString("kyc_status");
        }
        return claimKyc == null ? "NONE" : claimKyc.trim().toUpperCase(Locale.ROOT);
    }

    private static GoogleMapsUrlParser.Coordinates resolveCoordinates(String googleMapsUrl, Double explicitLat, Double explicitLon) {
        if (explicitLat != null && explicitLon != null) {
            if (!Double.isFinite(explicitLat) || !Double.isFinite(explicitLon)
                    || Math.abs(explicitLat) > 90.0 || Math.abs(explicitLon) > 180.0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tọa độ vĩ độ/kinh độ không hợp lệ.");
            }
            return new GoogleMapsUrlParser.Coordinates(explicitLat, explicitLon);
        }
        Optional<GoogleMapsUrlParser.Coordinates> parsed = GoogleMapsUrlParser.parseCoordinates(googleMapsUrl);
        if (parsed.isPresent()) {
            return parsed.get();
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Không đọc được tọa độ (lat, lng) từ Link Google Maps. Hãy dán link Google Maps đầy đủ có tọa độ @lat,lng hoặc nhập vĩ độ/kinh độ.");
    }

    private static UUID requireAuthenticatedUser(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unauthorized");
        }
        String status = jwt.getClaimAsString("status");
        if (status != null && !"ACTIVE".equals(status)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Account inactive");
        }
        return UUID.fromString(jwt.getSubject());
    }

    private static UUID requireAdmin(Jwt jwt) {
        UUID actorId = requireAuthenticatedUser(jwt);
        List<String> roles = jwt.getClaimAsStringList("roles");
        if (roles == null || !roles.contains("ADMIN")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing role");
        }
        return actorId;
    }

    private void validateOwnedContributeFile(
            UUID actorId, String url, String expectedKind, java.util.regex.Pattern pattern) {
        var matcher = pattern.matcher(url);
        if (!matcher.matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "LICENSE".equals(expectedKind)
                            ? "Đường dẫn giấy phép cơ sở không hợp lệ (chỉ chấp nhận tệp tải lên hệ thống)."
                            : "Đường dẫn hình ảnh không hợp lệ (chỉ chấp nhận tệp tải lên hệ thống).");
        }
        UUID fileId = UUID.fromString(matcher.group(1));
        Map<String, Object> file;
        try {
            file = repository.findFile(fileId, expectedKind);
        } catch (ResponseStatusException notFound) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Không tìm thấy tệp tải lên tương ứng.");
        }
        UUID ownerId = (UUID) file.get("owner_user_id");
        if (ownerId == null || !actorId.equals(ownerId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Bạn không có quyền sử dụng tệp tải lên của tài khoản khác.");
        }
    }

    static String detectAndValidateMime(byte[] bytes, String declaredMime, boolean allowPdf) {
        String declared = declaredMime == null ? "" : declaredMime.trim().toLowerCase(Locale.ROOT);
        if ("image/jpg".equals(declared)) {
            declared = "image/jpeg";
        }
        boolean isPdf = bytes.length >= 5 && Arrays.equals(Arrays.copyOf(bytes, 5), PDF_MAGIC);
        boolean isPng = bytes.length >= 8 && Arrays.equals(Arrays.copyOf(bytes, 8), PNG_MAGIC);
        boolean isJpeg = bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF;

        if (allowPdf && isPdf && (declared.isEmpty() || "application/pdf".equals(declared) || "application/octet-stream".equals(declared))) {
            return "application/pdf";
        }
        if (isPng && (declared.isEmpty() || "image/png".equals(declared) || "application/octet-stream".equals(declared))) {
            return "image/png";
        }
        if (isJpeg && (declared.isEmpty() || "image/jpeg".equals(declared) || "application/octet-stream".equals(declared))) {
            return "image/jpeg";
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                allowPdf
                        ? "Giấy phép cơ sở chỉ chấp nhận định dạng PDF, JPG hoặc PNG (tối đa 10MB)."
                        : "Hình ảnh địa điểm chỉ chấp nhận định dạng JPG hoặc PNG (tối đa 10MB). Ảnh WebP vui lòng chuyển sang JPG trước khi tải lên.");
    }

    private static String sanitizeFilename(String raw, String mimeType) {
        String ext = switch (mimeType) {
            case "application/pdf" -> ".pdf";
            case "image/png" -> ".png";
            default -> ".jpg";
        };
        if (raw == null || raw.isBlank()) {
            return "contribute-file" + ext;
        }
        String base = raw.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("[^a-zA-Z0-9._\\-]", "_");
        if (base.isBlank()) return "contribute-file" + ext;
        if (base.length() > 180) base = base.substring(0, 180);
        return base;
    }

    private static String trimToNull(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static List<String> sanitizeStringList(List<String> raw, int maxSize) {
        if (raw == null || raw.isEmpty()) return List.of();
        var result = new ArrayList<String>();
        for (String item : raw) {
            if (item == null) continue;
            String trimmed = item.trim();
            if (!trimmed.isEmpty() && !result.contains(trimmed)) {
                result.add(trimmed);
                if (result.size() >= maxSize) break;
            }
        }
        return result;
    }

    private static Map<String, Object> pageEnvelope(List<Map<String, Object>> items) {
        long watermark = items.stream()
                .mapToLong(r -> r.get("version") instanceof Number n ? n.longValue() : 1L)
                .max()
                .orElse(1L);
        var out = new LinkedHashMap<String, Object>();
        out.put("items", items);
        out.put("next_cursor", null);
        out.put("as_of", Instant.now().toString());
        out.put("watermark", watermark);
        return out;
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
