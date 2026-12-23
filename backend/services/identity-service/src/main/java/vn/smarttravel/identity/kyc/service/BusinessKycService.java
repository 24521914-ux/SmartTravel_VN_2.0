package vn.smarttravel.identity.kyc.service;

import java.security.MessageDigest;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.smarttravel.identity.auth.domain.AccountType;
import vn.smarttravel.identity.auth.domain.KycStatus;
import vn.smarttravel.identity.auth.repository.AuthRepository;
import vn.smarttravel.identity.infrastructure.persistence.service.IdentityMutations;
import vn.smarttravel.identity.kyc.dto.UpdateKycStatusRequest;
import vn.smarttravel.identity.kyc.repository.BusinessKycRepository;
import vn.smarttravel.identity.security.service.CurrentUser;
import vn.smarttravel.identity.shared.exception.IdentityException;

@Service
public class BusinessKycService {
    public static final int MAX_FILE_BYTES = 10 * 1024 * 1024;
    private static final byte[] PNG_MAGIC = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10};
    private static final byte[] PDF_MAGIC = new byte[]{0x25, 0x50, 0x44, 0x46, 0x2D}; // %PDF-

    public record KycDocumentContent(String filename, String mimeType, byte[] bytes) {}

    private final BusinessKycRepository repository;
    private final AuthRepository authRepository;
    private final CurrentUser currentUser;
    private final IdentityMutations mutations;
    private final TransactionTemplate tx;

    public BusinessKycService(
            BusinessKycRepository repository,
            AuthRepository authRepository,
            CurrentUser currentUser,
            IdentityMutations mutations,
            TransactionTemplate tx) {
        this.repository = repository;
        this.authRepository = authRepository;
        this.currentUser = currentUser;
        this.mutations = mutations;
        this.tx = tx;
    }

    public Map<String, Object> uploadKycDocument(byte[] bytes, String rawMimeType, String originalFilename) {
        if (bytes == null || bytes.length < 5 || bytes.length > MAX_FILE_BYTES) {
            throw new IdentityException(400, "INVALID_KYC_DOCUMENT_SIZE", "File Giấy phép ĐKDN phải có dung lượng từ 5 byte đến tối đa 10MB.");
        }
        String normalizedMime = detectAndValidateMime(bytes, rawMimeType);
        byte[] storedBytes = bytes;
        long storedSize = bytes.length;
        String sha256;
        if (!"application/pdf".equals(normalizedMime)) {
            ImageSanitizer.SanitizedImage clean = ImageSanitizer.sanitize(bytes, rawMimeType, true);
            storedBytes = clean.bytes();
            normalizedMime = clean.mimeType();
            storedSize = clean.byteSize();
            sha256 = clean.checksum();
        } else {
            sha256 = sha256Hex(bytes);
        }
        String safeName = sanitizeFilename(originalFilename, normalizedMime);
        UUID docId = UUID.randomUUID();
        byte[] finalBytes = storedBytes;
        String finalMime = normalizedMime;
        long finalSize = storedSize;
        tx.executeWithoutResult(status -> repository.createDocument(docId, safeName, finalMime, finalSize, sha256, finalBytes));
        return Map.of(
                "document_id", docId,
                "document_url", "/api/identity/api/v1/kyc-documents/" + docId,
                "file_name", safeName,
                "mime_type", finalMime,
                "byte_size", finalSize);
    }

    public KycDocumentContent readDocument(Jwt jwt, UUID documentId) {
        return tx.execute(status -> {
            var verified = currentUser.requireActiveSession(jwt);
            var doc = repository.findDocument(documentId);
            if (doc == null) {
                throw new IdentityException(404, "DOCUMENT_NOT_FOUND", "Không tìm thấy tài liệu pháp lý.");
            }
            UUID ownerId = (UUID) doc.get("user_id");
            boolean isAdmin = verified.roles().contains("ADMIN");
            if (!isAdmin && (ownerId == null || !ownerId.equals(verified.user()))) {
                throw new IdentityException(403, "FORBIDDEN", "Bạn không có quyền truy cập tài liệu này.");
            }
            return new KycDocumentContent(
                    (String) doc.get("original_filename"),
                    (String) doc.get("mime_type"),
                    (byte[]) doc.get("file_bytes"));
        });
    }

    public Map<String, Object> myKycStatus(Jwt jwt) {
        return tx.execute(status -> {
            var verified = currentUser.requireActiveSession(jwt);
            var row = repository.findUserKycContext(verified.user());
            if (row == null) {
                throw IdentityException.unauthorized();
            }
            AccountType accountType = AccountType.fromNullable((String) row.get("account_type"));
            if (verified.roles().contains("BUSINESS") && accountType == AccountType.USER) {
                accountType = AccountType.BUSINESS;
            }
            KycStatus kycStatus = KycStatus.fromNullable((String) row.get("effective_kyc_status"));
            var out = new LinkedHashMap<String, Object>();
            out.put("user_id", verified.user());
            out.put("account_type", accountType.name());
            out.put("kyc_status", kycStatus.name());
            out.put("rejection_reason", row.get("rejection_reason"));
            out.put("phone_number", row.get("phone_number"));
            if (row.get("business_profile_id") != null) {
                var bp = new LinkedHashMap<String, Object>();
                bp.put("business_profile_id", row.get("business_profile_id"));
                bp.put("company_name", row.get("company_name"));
                bp.put("tax_code", row.get("tax_code"));
                bp.put("headquarters_address", row.get("headquarters_address"));
                bp.put("business_license_url", row.get("business_license_url"));
                bp.put("bank_name", row.get("bank_name"));
                bp.put("bank_branch", row.get("bank_branch"));
                bp.put("bank_account_number", row.get("bank_account_number"));
                bp.put("bank_account_holder", row.get("bank_account_holder"));
                bp.put("kyc_status", kycStatus.name());
                bp.put("rejection_reason", row.get("rejection_reason"));
                out.put("business_profile", bp);
            } else {
                out.put("business_profile", null);
            }
            return out;
        });
    }

    public Map<String, Object> internalKycStatus(UUID userId) {
        return tx.execute(status -> {
            var row = repository.findUserKycContext(userId);
            if (row == null) {
                throw new IdentityException(404, "USER_NOT_FOUND", "User not found");
            }
            var roles = authRepository.roles(userId);
            AccountType accountType = AccountType.fromNullable((String) row.get("account_type"));
            if (roles.contains("BUSINESS") && accountType == AccountType.USER) {
                accountType = AccountType.BUSINESS;
            }
            KycStatus kycStatus = KycStatus.fromNullable((String) row.get("effective_kyc_status"));
            return Map.of(
                    "user_id", userId,
                    "account_type", accountType.name(),
                    "kyc_status", kycStatus.name());
        });
    }

    public Map<String, Object> listBusinesses(Jwt jwt, String statusFilter, int limit) {
        int boundedLimit = Math.max(1, Math.min(100, limit));
        String normalizedStatus = statusFilter == null || statusFilter.isBlank()
                ? "PENDING"
                : statusFilter.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("PENDING", "APPROVED", "REJECTED", "ALL").contains(normalizedStatus)) {
            throw new IdentityException(400, "INVALID_KYC_STATUS", "Trạng thái lọc không hợp lệ (PENDING, APPROVED, REJECTED, ALL).");
        }
        return tx.execute(status -> {
            requireAdmin(jwt);
            var items = repository.listBusinesses(normalizedStatus, boundedLimit);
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
        });
    }

    public Map<String, Object> reviewBusinessKyc(Jwt jwt, UUID targetId, UpdateKycStatusRequest body) {
        String rawDecision = body == null || body.kycStatus() == null ? "" : body.kycStatus().trim().toUpperCase(Locale.ROOT);
        String decision = switch (rawDecision) {
            case "APPROVE", "APPROVED" -> "APPROVED";
            case "REJECT", "REJECTED" -> "REJECTED";
            default -> throw new IdentityException(400, "INVALID_KYC_DECISION", "Trạng thái duyệt KYC phải là APPROVED hoặc REJECTED.");
        };
        String reason = body.rejectionReason() == null ? null : body.rejectionReason().trim();
        if ("REJECTED".equals(decision) && (reason == null || reason.isEmpty())) {
            throw new IdentityException(400, "REJECTION_REASON_REQUIRED", "Vui lòng nhập lý do từ chối hồ sơ doanh nghiệp.");
        }
        String persistedReason = "APPROVED".equals(decision) ? null : reason;

        return tx.execute(status -> {
            UUID adminId = requireAdmin(jwt);
            var target = repository.lockBusinessByIdOrUser(targetId);
            if (target == null) {
                throw new IdentityException(404, "BUSINESS_PROFILE_NOT_FOUND", "Không tìm thấy hồ sơ pháp lý doanh nghiệp.");
            }
            UUID businessProfileId = (UUID) target.get("business_profile_id");
            UUID businessUserId = (UUID) target.get("user_id");
            String companyName = String.valueOf(target.get("company_name"));
            var updated = repository.updateKycStatus(businessProfileId, businessUserId, decision, persistedReason, adminId);
            mutations.audit(adminId, businessUserId, "ADMIN_BUSINESS_KYC_" + decision);
            var notifPayload = new LinkedHashMap<String, Object>();
            if ("APPROVED".equals(decision)) {
                notifPayload.put("title", "Hồ sơ KYC doanh nghiệp đã được phê duyệt: " + companyName);
                notifPayload.put("body", "Chúc mừng! Tài khoản doanh nghiệp \"" + companyName + "\" đã được xác thực KYB/KYC (APPROVED). Bạn có thể đăng cơ sở kinh doanh xuất bản trực tiếp tại mục Đóng góp.");
            } else {
                notifPayload.put("title", "Hồ sơ KYC doanh nghiệp bị từ chối: " + companyName);
                notifPayload.put("body", "Hồ sơ pháp nhân của \"" + companyName + "\" chưa đạt yêu cầu xét duyệt KYC.");
            }
            notifPayload.put("category", "KYC");
            notifPayload.put("status_badge", decision);
            notifPayload.put("company_name", companyName);
            notifPayload.put("kyc_status", decision);
            if (persistedReason != null) {
                notifPayload.put("rejection_reason", persistedReason);
                notifPayload.put("reason", persistedReason);
            }
            repository.createKycDecisionNotification(
                    businessUserId, decision, companyName, persistedReason, mutations.encode(notifPayload));
            return updated;
        });
    }

    private UUID requireAdmin(Jwt jwt) {
        UUID actor = currentUser.requireUser(jwt);
        if (!authRepository.roles(actor).contains("ADMIN")) {
            throw new IdentityException(403, "FORBIDDEN", "Chỉ quản trị viên mới có quyền thực hiện thao tác này.");
        }
        return actor;
    }

    static String detectAndValidateMime(byte[] bytes, String declaredMime) {
        String declared = declaredMime == null ? "" : declaredMime.trim().toLowerCase(Locale.ROOT);
        if ("image/jpg".equals(declared)) {
            declared = "image/jpeg";
        }
        boolean isPdf = bytes.length >= 5 && Arrays.equals(Arrays.copyOf(bytes, 5), PDF_MAGIC);
        boolean isPng = bytes.length >= 8 && Arrays.equals(Arrays.copyOf(bytes, 8), PNG_MAGIC);
        boolean isJpeg = bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF;

        if (isPdf && (declared.isEmpty() || "application/pdf".equals(declared) || "application/octet-stream".equals(declared))) {
            return "application/pdf";
        }
        if (isPng && (declared.isEmpty() || "image/png".equals(declared) || "application/octet-stream".equals(declared))) {
            return "image/png";
        }
        if (isJpeg && (declared.isEmpty() || "image/jpeg".equals(declared) || "application/octet-stream".equals(declared))) {
            return "image/jpeg";
        }
        throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Chỉ chấp nhận tệp PDF, JPG hoặc PNG hợp lệ (tối đa 10MB).");
    }

    private static String sanitizeFilename(String raw, String mimeType) {
        String ext = switch (mimeType) {
            case "application/pdf" -> ".pdf";
            case "image/png" -> ".png";
            default -> ".jpg";
        };
        if (raw == null || raw.isBlank()) {
            return "business-license" + ext;
        }
        String base = raw.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        base = base.replaceAll("[^a-zA-Z0-9._\\-]", "_");
        if (base.isBlank()) {
            return "business-license" + ext;
        }
        if (base.length() > 180) {
            base = base.substring(0, 180);
        }
        if (!base.toLowerCase(Locale.ROOT).endsWith(ext)
                && !(ext.equals(".jpg") && base.toLowerCase(Locale.ROOT).endsWith(".jpeg"))) {
            base = base + ext;
        }
        return base;
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
