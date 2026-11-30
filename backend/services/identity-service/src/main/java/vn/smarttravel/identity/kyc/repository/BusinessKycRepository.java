package vn.smarttravel.identity.kyc.repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class BusinessKycRepository {
    private final JdbcTemplate db;

    public BusinessKycRepository(JdbcTemplate db) {
        this.db = db;
    }

    private Map<String, Object> first(String sql, Object... args) {
        var rows = db.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public void createDocument(UUID documentId, String originalFilename, String mimeType, long byteSize, String sha256, byte[] fileBytes) {
        db.update("""
            INSERT INTO identity.kyc_documents(document_id, original_filename, mime_type, byte_size, sha256, file_bytes)
            VALUES (?, ?, ?, ?, ?, ?)
            """, documentId, originalFilename, mimeType, byteSize, sha256, fileBytes);
    }

    public Map<String, Object> findDocument(UUID documentId) {
        return first("""
            SELECT document_id, user_id, original_filename, mime_type, byte_size, sha256, file_bytes, created_at
            FROM identity.kyc_documents
            WHERE document_id = ?
            """, documentId);
    }

    public Map<String, Object> findUserKycContext(UUID userId) {
        return first("""
            SELECT u.user_id,
                   u.email,
                   u.display_name,
                   u.phone_number,
                   u.account_type,
                   COALESCE(bp.kyc_status, u.kyc_status) AS effective_kyc_status,
                   bp.business_profile_id,
                   bp.company_name,
                   bp.tax_code,
                   bp.headquarters_address,
                   bp.business_license_url,
                   bp.bank_name,
                   bp.bank_branch,
                   bp.bank_account_number,
                   bp.bank_account_holder,
                   bp.rejection_reason,
                   bp.reviewed_at,
                   bp.version AS profile_version,
                   bp.created_at AS profile_created_at,
                   bp.updated_at AS profile_updated_at
            FROM identity.users u
            LEFT JOIN identity.business_profiles bp ON bp.user_id = u.user_id
            WHERE u.user_id = ?
            """, userId);
    }

    public List<Map<String, Object>> listBusinesses(String statusFilter, int limit) {
        var sql = new StringBuilder("""
            SELECT bp.business_profile_id,
                   bp.user_id,
                   u.email,
                   u.display_name,
                   u.phone_number,
                   u.status AS user_status,
                   bp.company_name,
                   bp.tax_code,
                   bp.headquarters_address,
                   bp.business_license_url,
                   bp.bank_name,
                   bp.bank_branch,
                   bp.bank_account_number,
                   bp.bank_account_holder,
                   bp.kyc_status,
                   bp.rejection_reason,
                   bp.reviewed_by,
                   bp.reviewed_at,
                   bp.version,
                   bp.created_at,
                   bp.updated_at
            FROM identity.business_profiles bp
            JOIN identity.users u ON u.user_id = bp.user_id
            WHERE u.status <> 'DELETED'
            """);
        var args = new ArrayList<Object>();
        if (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter)) {
            sql.append(" AND bp.kyc_status = ?");
            args.add(statusFilter);
        }
        sql.append(" ORDER BY bp.created_at DESC, bp.business_profile_id DESC LIMIT ?");
        args.add(limit);
        return db.queryForList(sql.toString(), args.toArray()).stream().map(BusinessKycRepository::formatBusinessRow).toList();
    }

    public Map<String, Object> lockBusinessByIdOrUser(UUID id) {
        var row = first("""
            SELECT bp.*, u.email, u.display_name, u.phone_number, u.status AS user_status
            FROM identity.business_profiles bp
            JOIN identity.users u ON u.user_id = bp.user_id
            WHERE bp.business_profile_id = ? OR bp.user_id = ?
            FOR UPDATE OF bp, u
            """, id, id);
        return row;
    }

    public Map<String, Object> updateKycStatus(UUID businessProfileId, UUID userId, String kycStatus, String rejectionReason, UUID reviewerId) {
        db.update("""
            UPDATE identity.business_profiles
            SET kyc_status = ?,
                rejection_reason = ?,
                reviewed_by = ?,
                reviewed_at = now(),
                version = version + 1,
                updated_at = now()
            WHERE business_profile_id = ?
            """, kycStatus, rejectionReason, reviewerId, businessProfileId);
        db.update("""
            UPDATE identity.users
            SET account_type = 'BUSINESS',
                kyc_status = ?,
                version = version + 1,
                updated_at = now()
            WHERE user_id = ?
            """, kycStatus, userId);
        db.update("""
            INSERT INTO identity.user_roles(user_id, role_code, assigned_by)
            VALUES (?, 'BUSINESS', ?)
            ON CONFLICT (user_id, role_code) DO NOTHING
            """, userId, reviewerId);
        var updated = first("""
            SELECT bp.business_profile_id,
                   bp.user_id,
                   u.email,
                   u.display_name,
                   u.phone_number,
                   u.status AS user_status,
                   bp.company_name,
                   bp.tax_code,
                   bp.headquarters_address,
                   bp.business_license_url,
                   bp.bank_name,
                   bp.bank_branch,
                   bp.bank_account_number,
                   bp.bank_account_holder,
                   bp.kyc_status,
                   bp.rejection_reason,
                   bp.reviewed_by,
                   bp.reviewed_at,
                   bp.version,
                   bp.created_at,
                   bp.updated_at
            FROM identity.business_profiles bp
            JOIN identity.users u ON u.user_id = bp.user_id
            WHERE bp.business_profile_id = ?
            """, businessProfileId);
        return updated == null ? Map.of() : formatBusinessRow(updated);
    }

    public void createKycDecisionNotification(UUID userId, String kycStatus, String companyName, String rejectionReason, String payloadJson) {
        UUID notificationId = UUID.randomUUID();
        UUID sourceEventId = UUID.randomUUID();
        String notificationType = "APPROVED".equals(kycStatus) ? "BUSINESS_KYC_APPROVED" : "BUSINESS_KYC_REJECTED";
        db.update("""
            INSERT INTO identity.notifications(notification_id, user_id, source_event_id, notification_type, payload)
            VALUES (?, ?, ?, ?, ?::jsonb)
            """, notificationId, userId, sourceEventId, notificationType, payloadJson);
        db.update("""
            INSERT INTO identity.notification_deliveries(delivery_id, notification_id, channel, status, attempts, sent_at)
            VALUES (?, ?, 'IN_APP', 'SENT', 1, now())
            """, UUID.randomUUID(), notificationId);
    }

    public static Map<String, Object> formatBusinessRow(Map<String, Object> row) {
        var out = new LinkedHashMap<String, Object>();
        out.put("id", row.get("business_profile_id"));
        out.put("business_profile_id", row.get("business_profile_id"));
        out.put("user_id", row.get("user_id"));
        out.put("email", row.get("email"));
        out.put("display_name", row.get("display_name"));
        out.put("phone_number", row.get("phone_number"));
        out.put("user_status", row.get("user_status"));
        out.put("company_name", row.get("company_name"));
        out.put("tax_code", row.get("tax_code"));
        out.put("headquarters_address", row.get("headquarters_address"));
        out.put("business_license_url", row.get("business_license_url"));
        out.put("bank_name", row.get("bank_name"));
        out.put("bank_branch", row.get("bank_branch"));
        out.put("bank_account_number", row.get("bank_account_number"));
        out.put("bank_account_holder", row.get("bank_account_holder"));
        out.put("kyc_status", row.get("kyc_status"));
        out.put("rejection_reason", row.get("rejection_reason"));
        out.put("reviewed_by", row.get("reviewed_by"));
        out.put("reviewed_at", isoOrNull(row.get("reviewed_at")));
        out.put("version", row.get("version"));
        out.put("created_at", isoOrNull(row.get("created_at")));
        out.put("updated_at", isoOrNull(row.get("updated_at")));
        return out;
    }

    private static String isoOrNull(Object ts) {
        if (ts instanceof Timestamp t) {
            return t.toInstant().toString();
        }
        if (ts instanceof Instant i) {
            return i.toString();
        }
        return ts == null ? null : ts.toString();
    }
}
