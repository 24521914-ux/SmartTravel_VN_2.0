package vn.smarttravel.catalog.contribute.repository;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.infrastructure.persistence.repository.UserMutationFence;
import vn.smarttravel.catalog.places.repository.CatalogRepository;

@Repository
public class PlaceContributeRepository {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final CatalogRepository catalogRepository;

    public PlaceContributeRepository(JdbcTemplate db, ObjectMapper json, CatalogRepository catalogRepository) {
        this.db = db;
        this.json = json;
        this.catalogRepository = catalogRepository;
    }

    @Transactional
    public void saveFile(
            UUID fileId,
            UUID ownerUserId,
            String fileKind,
            String originalFilename,
            String mimeType,
            long byteSize,
            String sha256,
            byte[] fileBytes) {
        saveFile(fileId, ownerUserId, fileKind, originalFilename, mimeType, byteSize, sha256, fileBytes, null, null);
    }

    @Transactional
    public void saveFile(
            UUID fileId,
            UUID ownerUserId,
            String fileKind,
            String originalFilename,
            String mimeType,
            long byteSize,
            String sha256,
            byte[] fileBytes,
            String sanitizerVersion,
            Instant sanitizedAt) {
        UserMutationFence.acquire(db, ownerUserId);
        db.update("""
            INSERT INTO catalog.contribute_files(
              file_id, owner_user_id, file_kind, original_filename, mime_type, byte_size, sha256, file_bytes,
              sanitizer_version, sanitized_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
                fileId, ownerUserId, fileKind, originalFilename, mimeType, byteSize, sha256, fileBytes,
                sanitizerVersion, sanitizedAt == null ? null : Timestamp.from(sanitizedAt));
    }

    public Map<String, Object> findFile(UUID fileId, String expectedKind) {
        var rows = db.queryForList("""
            SELECT file_id, owner_user_id, file_kind, original_filename, mime_type, byte_size, sha256, file_bytes,
                   sanitizer_version, sanitized_at, created_at
            FROM catalog.contribute_files
            WHERE file_id = ? AND file_kind = ?
            """, fileId, expectedKind);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found");
        }
        return rows.getFirst();
    }

    public boolean isContributeImagePubliclyVisible(UUID fileId) {
        String url = "/api/catalog/api/v1/contribute-files/" + fileId;
        Boolean visible = db.queryForObject("""
            SELECT EXISTS (
              SELECT 1 FROM catalog.places p
              WHERE p.status = 'PUBLISHED'
                AND p.image_urls @> jsonb_build_array(?::text)
            ) OR EXISTS (
              SELECT 1 FROM catalog.place_media pm
              JOIN catalog.places p USING (place_id)
              JOIN catalog.media_assets m USING (media_id)
              WHERE p.status = 'PUBLISHED'
                AND m.object_key = ?
                AND m.moderation_status = 'APPROVED'
            )
            """, Boolean.class, url, url);
        return Boolean.TRUE.equals(visible);
    }

    public UUID resolveGeographicUnitId(UUID requestedGeoId, double lat, double lon) {
        if (requestedGeoId != null) {
            Integer activeCount = db.queryForObject("""
                SELECT count(*) FROM catalog.geographic_units
                WHERE geographic_unit_id = ? AND status = 'ACTIVE'
                  AND valid_from <= current_date AND (valid_to IS NULL OR valid_to >= current_date)
                """, Integer.class, requestedGeoId);
            if (activeCount != null && activeCount == 1) {
                return requestedGeoId;
            }
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Active effective geographic unit required");
        }
        var covered = db.queryForList("""
            SELECT geographic_unit_id
            FROM catalog.geographic_units
            WHERE status = 'ACTIVE'
              AND valid_from <= current_date
              AND (valid_to IS NULL OR valid_to >= current_date)
              AND boundary IS NOT NULL
              AND ST_Covers(boundary, ST_SetSRID(ST_MakePoint(?, ?), 4326))
            ORDER BY CASE unit_type WHEN 'WARD' THEN 0 WHEN 'DISTRICT' THEN 1 WHEN 'PROVINCE' THEN 2 ELSE 3 END
            LIMIT 1
            """, lon, lat);
        if (!covered.isEmpty()) {
            return (UUID) covered.getFirst().get("geographic_unit_id");
        }
        var fallback = db.queryForList("""
            SELECT geographic_unit_id
            FROM catalog.geographic_units
            WHERE status = 'ACTIVE'
              AND valid_from <= current_date
              AND (valid_to IS NULL OR valid_to >= current_date)
            ORDER BY CASE unit_type WHEN 'COUNTRY' THEN 0 WHEN 'PROVINCE' THEN 1 ELSE 2 END, geographic_unit_id
            LIMIT 1
            """);
        if (fallback.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "No active geographic unit available");
        }
        return (UUID) fallback.getFirst().get("geographic_unit_id");
    }

    public List<UUID> resolveCategoryIds(List<UUID> requestedIds, String businessCategory) {
        var resolved = new ArrayList<UUID>();
        if (requestedIds != null) {
            for (UUID cid : requestedIds) {
                if (cid == null || resolved.contains(cid)) continue;
                Integer count = db.queryForObject(
                        "SELECT count(*) FROM catalog.categories WHERE category_id = ? AND active",
                        Integer.class, cid);
                if (count == null || count != 1) {
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Active category required: " + cid);
                }
                resolved.add(cid);
            }
        }
        if (resolved.isEmpty() && businessCategory != null && !businessCategory.isBlank()) {
            String trimmed = businessCategory.trim();
            try {
                UUID parsed = UUID.fromString(trimmed);
                Integer count = db.queryForObject(
                        "SELECT count(*) FROM catalog.categories WHERE category_id = ? AND active",
                        Integer.class, parsed);
                if (count != null && count == 1) {
                    resolved.add(parsed);
                }
            } catch (IllegalArgumentException ignored) {
                var byCodeOrName = db.queryForList("""
                    SELECT category_id FROM catalog.categories
                    WHERE active AND (lower(code) = lower(?) OR lower(name_vi) = lower(?) OR lower(coalesce(name_en, '')) = lower(?))
                    ORDER BY category_id LIMIT 1
                    """, trimmed, trimmed, trimmed);
                if (!byCodeOrName.isEmpty()) {
                    resolved.add((UUID) byCodeOrName.getFirst().get("category_id"));
                }
            }
        }
        return resolved;
    }

    @Transactional
    public Map<String, Object> createContribution(
            UUID actorId,
            String authorType,
            String status,
            String name,
            String address,
            String description,
            double latitude,
            double longitude,
            UUID geographicUnitId,
            String googleMapsUrl,
            String branchLicenseUrl,
            String businessCategory,
            List<String> services,
            List<String> imageUrls,
            List<UUID> categoryIds,
            BigDecimal price) {
        UserMutationFence.acquire(db, actorId);
        UUID placeId = UUID.randomUUID();
        String servicesJson = encodeJson(services == null ? List.of() : services);
        String imagesJson = encodeJson(imageUrls == null ? List.of() : imageUrls);
        String precedenceJson = encodeJson(Map.of("name_vi", "BUSINESS".equals(authorType) ? 3 : 2));

        db.update("""
            INSERT INTO catalog.places(
              place_id, geographic_unit_id, name_vi, address, description,
              location, price_min, price_max, currency, status,
              author_type, google_maps_url, branch_license_url, business_category,
              services, image_urls, created_by, field_precedence, search_document
            ) VALUES (
              ?, ?, ?, ?, ?,
              ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?, ?, 'VND', ?,
              ?, ?, ?, ?,
              ?::jsonb, ?::jsonb, ?, ?::jsonb, catalog.place_search_document(?, ?)
            )
            """,
                placeId, geographicUnitId, name, address, description,
                longitude, latitude, price, price, status,
                authorType, googleMapsUrl, branchLicenseUrl, businessCategory,
                servicesJson, imagesJson, actorId, precedenceJson, name, address);

        for (UUID categoryId : categoryIds) {
            db.update("INSERT INTO catalog.place_categories(place_id, category_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                    placeId, categoryId);
        }

        if ("PUBLISHED".equals(status)) {
            syncApprovedPlaceMedia(placeId, actorId, imageUrls);
        }

        var fullCanonical = catalogRepository.place(placeId, false);
        long version = ((Number) fullCanonical.get("version")).longValue();
        db.update("""
            INSERT INTO catalog.place_versions(place_version_id, place_id, version_no, snapshot, reason, created_by)
            VALUES (?, ?, ?, ?::jsonb, ?, ?)
            """, UUID.randomUUID(), placeId, version, encodeJson(fullCanonical), "CONTRIBUTE_" + authorType, actorId);
        db.update("""
            INSERT INTO catalog.audit_logs(audit_id, actor_id, actor_type, entity_type, entity_id, action, new_value)
            VALUES (?, ?, 'USER', 'place', ?, ?, ?::jsonb)
            """, UUID.randomUUID(), actorId, placeId.toString(), "CONTRIBUTE_" + authorType, encodeJson(fullCanonical));

        if ("PUBLISHED".equals(status)) {
            catalogRepository.emit("catalog.place.upserted.v1", placeId, version, fullCanonical);
            catalogRepository.emit("catalog.place.visibility-changed.v1", placeId, version,
                    Map.of("place_id", placeId, "status", "PUBLISHED", "version", version));
        }

        return findContributionById(placeId);
    }

    @Transactional
    public Map<String, Object> moderatePlaceStatus(
            UUID placeId,
            UUID adminId,
            Long expectedVersion,
            String targetStatus,
            String rejectionReason) {
        UserMutationFence.acquire(db, adminId);
        var locked = db.queryForList("SELECT place_id, status, version, image_urls::text AS image_urls_json, created_by FROM catalog.places WHERE place_id = ? FOR UPDATE", placeId);
        if (locked.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place unavailable");
        }
        var current = locked.getFirst();
        long currentVersion = ((Number) current.get("version")).longValue();
        if (expectedVersion != null && expectedVersion != currentVersion) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Version conflict");
        }
        String previousStatus = Objects.toString(current.get("status"), "");
        long nextVersion = currentVersion + 1;
        String persistedReason = "REJECTED".equals(targetStatus) ? rejectionReason : null;

        db.update("""
            UPDATE catalog.places
            SET status = ?,
                rejection_reason = ?,
                moderated_by = ?,
                moderated_at = now(),
                archived_at = CASE WHEN ? = 'ARCHIVED' THEN coalesce(archived_at, now()) ELSE NULL END,
                version = ?,
                updated_at = now()
            WHERE place_id = ?
            """, targetStatus, persistedReason, adminId, targetStatus, nextVersion, placeId);

        if ("PUBLISHED".equals(targetStatus)) {
            List<String> storedImages = decodeStringList(Objects.toString(current.get("image_urls_json"), "[]"));
            UUID creator = current.get("created_by") instanceof UUID uid ? uid : adminId;
            syncApprovedPlaceMedia(placeId, creator, storedImages);
        }

        var fullCanonical = catalogRepository.place(placeId, false);
        db.update("""
            INSERT INTO catalog.place_versions(place_version_id, place_id, version_no, snapshot, reason, created_by)
            VALUES (?, ?, ?, ?::jsonb, ?, ?)
            """, UUID.randomUUID(), placeId, nextVersion, encodeJson(fullCanonical), "ADMIN_MODERATE_" + targetStatus, adminId);
        db.update("""
            INSERT INTO catalog.audit_logs(audit_id, actor_id, actor_type, entity_type, entity_id, action, new_value)
            VALUES (?, ?, 'USER', 'place', ?, ?, ?::jsonb)
            """, UUID.randomUUID(), adminId, placeId.toString(), "MODERATE_" + targetStatus, encodeJson(fullCanonical));

        if ("PUBLISHED".equals(targetStatus)) {
            catalogRepository.emit("catalog.place.upserted.v1", placeId, nextVersion, fullCanonical);
            catalogRepository.emit("catalog.place.visibility-changed.v1", placeId, nextVersion,
                    Map.of("place_id", placeId, "status", "PUBLISHED", "version", nextVersion));
        } else if ("PUBLISHED".equals(previousStatus) && ("REJECTED".equals(targetStatus) || "HIDDEN".equals(targetStatus) || "ARCHIVED".equals(targetStatus))) {
            String visibilityEventStatus = "ARCHIVED".equals(targetStatus) ? "ARCHIVED" : "HIDDEN";
            catalogRepository.emit("catalog.place.visibility-changed.v1", placeId, nextVersion,
                    Map.of("place_id", placeId, "status", visibilityEventStatus, "version", nextVersion));
        }

        return findContributionById(placeId);
    }

    @Transactional
    public Map<String, Object> quickEditAndApprove(
            UUID placeId,
            UUID adminId,
            Long expectedVersion,
            String name,
            String description,
            String category,
            List<String> services,
            UUID requestedGeoUnitId,
            Double latitude,
            Double longitude,
            List<String> retainedImageUrls) {
        UserMutationFence.acquire(db, adminId);
        var locked = db.queryForList("""
            SELECT place_id, name_vi, address, description, status, version,
                   geographic_unit_id, business_category,
                   services::text AS services_json, image_urls::text AS image_urls_json,
                   created_by,
                   ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lon
            FROM catalog.places
            WHERE place_id = ?
            FOR UPDATE
            """, placeId);
        if (locked.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place unavailable");
        }
        var current = locked.getFirst();
        long currentVersion = ((Number) current.get("version")).longValue();
        if (expectedVersion != null && expectedVersion != currentVersion) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Version conflict");
        }

        UUID effectiveGeoId = requestedGeoUnitId != null
                ? requestedGeoUnitId
                : (UUID) current.get("geographic_unit_id");
        if (effectiveGeoId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Đơn vị hành chính (geographicUnitId) không được để trống trước khi xuất bản.");
        }
        Integer activeGeoCount = db.queryForObject("""
            SELECT count(*) FROM catalog.geographic_units
            WHERE geographic_unit_id = ? AND status = 'ACTIVE'
              AND valid_from <= current_date AND (valid_to IS NULL OR valid_to >= current_date)
            """, Integer.class, effectiveGeoId);
        if (activeGeoCount == null || activeGeoCount != 1) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Đơn vị hành chính (geographicUnitId) không hợp lệ hoặc ngừng hoạt động.");
        }

        String finalName = (name != null && !name.isBlank()) ? name.trim() : Objects.toString(current.get("name_vi"), "");
        if (finalName.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tên địa điểm không được để trống.");
        }
        String finalAddress = Objects.toString(current.get("address"), finalName);
        String finalDescription = description != null ? description.trim() : (String) current.get("description");
        String finalCategory = (category != null && !category.isBlank())
                ? category.trim()
                : (String) current.get("business_category");

        List<String> finalServices = services != null
                ? services
                : decodeStringList(Objects.toString(current.get("services_json"), "[]"));
        List<String> finalImages = retainedImageUrls != null
                ? retainedImageUrls
                : decodeStringList(Objects.toString(current.get("image_urls_json"), "[]"));

        double finalLat = latitude != null ? latitude : ((Number) current.get("lat")).doubleValue();
        double finalLon = longitude != null ? longitude : ((Number) current.get("lon")).doubleValue();

        long nextVersion = currentVersion + 1;
        db.update("""
            UPDATE catalog.places
            SET name_vi = ?,
                description = ?,
                business_category = ?,
                services = ?::jsonb,
                geographic_unit_id = ?,
                location = ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography,
                image_urls = ?::jsonb,
                status = 'PUBLISHED',
                rejection_reason = NULL,
                moderated_by = ?,
                moderated_at = now(),
                archived_at = NULL,
                search_document = catalog.place_search_document(?, ?),
                version = ?,
                updated_at = now()
            WHERE place_id = ?
            """,
                finalName,
                finalDescription,
                finalCategory,
                encodeJson(finalServices),
                effectiveGeoId,
                finalLon,
                finalLat,
                encodeJson(finalImages),
                adminId,
                finalName,
                finalAddress,
                nextVersion,
                placeId);

        if (category != null && !category.isBlank()) {
            List<UUID> resolvedCatIds = resolveCategoryIds(null, category.trim());
            if (!resolvedCatIds.isEmpty()) {
                db.update("DELETE FROM catalog.place_categories WHERE place_id = ?", placeId);
                for (UUID cid : resolvedCatIds) {
                    db.update("INSERT INTO catalog.place_categories(place_id, category_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                            placeId, cid);
                }
            }
        }

        UUID creator = current.get("created_by") instanceof UUID uid ? uid : adminId;
        db.update("""
            DELETE FROM catalog.place_media
            WHERE place_id = ?
              AND media_id NOT IN (SELECT media_id FROM catalog.place_media_submissions WHERE place_id = ?)
            """, placeId, placeId);
        syncApprovedPlaceMedia(placeId, creator, finalImages);

        var fullCanonical = catalogRepository.place(placeId, false);
        db.update("""
            INSERT INTO catalog.place_versions(place_version_id, place_id, version_no, snapshot, reason, created_by)
            VALUES (?, ?, ?, ?::jsonb, 'ADMIN_QUICK_EDIT_APPROVE', ?)
            """, UUID.randomUUID(), placeId, nextVersion, encodeJson(fullCanonical), adminId);
        db.update("""
            INSERT INTO catalog.audit_logs(audit_id, actor_id, actor_type, entity_type, entity_id, action, new_value)
            VALUES (?, ?, 'USER', 'place', ?, 'QUICK_EDIT_APPROVE', ?::jsonb)
            """, UUID.randomUUID(), adminId, placeId.toString(), encodeJson(fullCanonical));

        catalogRepository.emit("catalog.place.upserted.v1", placeId, nextVersion, fullCanonical);
        catalogRepository.emit("catalog.place.visibility-changed.v1", placeId, nextVersion,
                Map.of("place_id", placeId, "status", "PUBLISHED", "version", nextVersion));

        return findContributionById(placeId);
    }

    public List<Map<String, Object>> listByAuthor(UUID authorId, int limit) {
        var rows = db.queryForList("""
            SELECT p.place_id, p.name_vi, p.address, p.description, p.status, p.version,
                   p.author_type, p.google_maps_url, p.branch_license_url, p.business_category,
                   p.services::text AS services_json, p.image_urls::text AS image_urls_json,
                   p.rejection_reason, p.geographic_unit_id, p.price_min, p.currency,
                   p.created_by, p.moderated_by, p.moderated_at, p.created_at, p.updated_at,
                   ST_Y(p.location::geometry) AS lat, ST_X(p.location::geometry) AS lon
            FROM catalog.places p
            WHERE p.created_by = ?
            ORDER BY p.created_at DESC, p.place_id DESC
            LIMIT ?
            """, authorId, limit);
        return rows.stream().map(this::formatContributionRow).toList();
    }

    public List<Map<String, Object>> listForAdminModeration(
            String statusFilter,
            String authorTypeFilter,
            Boolean hasBranchLicense,
            int limit) {
        var sql = new StringBuilder("""
            SELECT p.place_id, p.name_vi, p.address, p.description, p.status, p.version,
                   p.author_type, p.google_maps_url, p.branch_license_url, p.business_category,
                   p.services::text AS services_json, p.image_urls::text AS image_urls_json,
                   p.rejection_reason, p.geographic_unit_id, p.price_min, p.currency,
                   p.created_by, p.moderated_by, p.moderated_at, p.created_at, p.updated_at,
                   ST_Y(p.location::geometry) AS lat, ST_X(p.location::geometry) AS lon
            FROM catalog.places p
            WHERE 1 = 1
            """);
        var args = new ArrayList<Object>();
        if (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter)) {
            sql.append(" AND p.status = ?");
            args.add(statusFilter.trim().toUpperCase(Locale.ROOT));
        } else {
            sql.append(" AND (p.status IN ('PENDING_APPROVAL','REJECTED') OR p.google_maps_url IS NOT NULL OR p.author_type = 'BUSINESS')");
        }
        if (authorTypeFilter != null && !authorTypeFilter.isBlank() && !"ALL".equalsIgnoreCase(authorTypeFilter)) {
            sql.append(" AND p.author_type = ?");
            args.add(authorTypeFilter.trim().toUpperCase(Locale.ROOT));
        }
        if (hasBranchLicense != null) {
            if (hasBranchLicense) {
                sql.append(" AND p.branch_license_url IS NOT NULL AND btrim(p.branch_license_url) <> ''");
            } else {
                sql.append(" AND (p.branch_license_url IS NULL OR btrim(p.branch_license_url) = '')");
            }
        }
        sql.append(" ORDER BY p.created_at DESC, p.place_id DESC LIMIT ?");
        args.add(limit);
        return db.queryForList(sql.toString(), args.toArray()).stream().map(this::formatContributionRow).toList();
    }

    public Map<String, Object> findContributionById(UUID placeId) {
        var rows = db.queryForList("""
            SELECT p.place_id, p.name_vi, p.address, p.description, p.status, p.version,
                   p.author_type, p.google_maps_url, p.branch_license_url, p.business_category,
                   p.services::text AS services_json, p.image_urls::text AS image_urls_json,
                   p.rejection_reason, p.geographic_unit_id, p.price_min, p.currency,
                   p.created_by, p.moderated_by, p.moderated_at, p.created_at, p.updated_at,
                   ST_Y(p.location::geometry) AS lat, ST_X(p.location::geometry) AS lon
            FROM catalog.places p
            WHERE p.place_id = ?
            """, placeId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place unavailable");
        }
        return formatContributionRow(rows.getFirst());
    }

    private static final java.util.regex.Pattern CONTRIBUTE_FILE_URL_PATTERN =
            java.util.regex.Pattern.compile("^/api/catalog/api/v1/contribute-files/([0-9a-fA-F-]{36})$");

    private void syncApprovedPlaceMedia(UUID placeId, UUID actorId, List<String> imageUrls) {
        if (imageUrls == null || imageUrls.isEmpty()) {
            return;
        }
        // Preserve user-submitted photos in catalog.place_media_submissions (UC04-1).
        db.update("""
            DELETE FROM catalog.place_media
            WHERE place_id = ?
              AND media_id NOT IN (SELECT media_id FROM catalog.place_media_submissions WHERE place_id = ?)
            """, placeId, placeId);
        Integer nextOrderRow = db.queryForObject(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM catalog.place_media WHERE place_id = ?",
                Integer.class, placeId);
        int sortOrder = nextOrderRow == null ? 0 : nextOrderRow;
        for (String rawUrl : imageUrls) {
            if (rawUrl == null || rawUrl.isBlank()) continue;
            String key = rawUrl.trim();
            if (key.startsWith("private/")) continue;

            var matcher = CONTRIBUTE_FILE_URL_PATTERN.matcher(key);
            if (!matcher.matches()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid contribute image reference");
            }
            UUID fileId = UUID.fromString(matcher.group(1));
            var fileRows = db.queryForList("""
                SELECT mime_type, byte_size, sha256, sanitizer_version, sanitized_at
                FROM catalog.contribute_files
                WHERE file_id = ? AND file_kind = 'IMAGE'
                """, fileId);
            if (fileRows.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Contribute image file not found");
            }
            var fileMeta = fileRows.getFirst();
            String mimeType = Objects.toString(fileMeta.get("mime_type"), "image/jpeg");
            long byteSize = ((Number) fileMeta.get("byte_size")).longValue();
            String checksum = Objects.toString(fileMeta.get("sha256"), "");
            String sanitizerVersion = (String) fileMeta.get("sanitizer_version");
            Timestamp sanitizedAt = (Timestamp) fileMeta.get("sanitized_at");

            var existing = db.queryForList("SELECT media_id FROM catalog.media_assets WHERE object_key = ?", key);
            UUID mediaId;
            if (existing.isEmpty()) {
                mediaId = UUID.randomUUID();
                db.update("""
                    INSERT INTO catalog.media_assets(
                      media_id, object_key, checksum, mime_type, byte_size, created_by, moderation_status,
                      sanitizer_version, sanitized_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?)
                    """, mediaId, key, checksum, mimeType, byteSize, actorId, sanitizerVersion, sanitizedAt);
            } else {
                mediaId = (UUID) existing.getFirst().get("media_id");
                db.update("""
                    UPDATE catalog.media_assets
                    SET moderation_status = 'APPROVED',
                        checksum = ?,
                        mime_type = ?,
                        byte_size = ?,
                        sanitizer_version = COALESCE(?, sanitizer_version),
                        sanitized_at = COALESCE(?, sanitized_at)
                    WHERE media_id = ?
                    """, checksum, mimeType, byteSize, sanitizerVersion, sanitizedAt, mediaId);
            }
            db.update("INSERT INTO catalog.place_media(place_id, media_id, sort_order) VALUES (?, ?, ?) ON CONFLICT (place_id, media_id) DO NOTHING",
                    placeId, mediaId, sortOrder++);
        }
    }

    private Map<String, Object> formatContributionRow(Map<String, Object> row) {
        UUID placeId = (UUID) row.get("place_id");
        var categoryIds = db.queryForList(
                "SELECT category_id FROM catalog.place_categories WHERE place_id = ? ORDER BY category_id",
                UUID.class, placeId);
        List<String> imageUrls = decodeStringList(Objects.toString(row.get("image_urls_json"), "[]"));
        List<String> services = decodeStringList(Objects.toString(row.get("services_json"), "[]"));

        var out = new LinkedHashMap<String, Object>();
        out.put("id", placeId);
        out.put("place_id", placeId);
        out.put("name", row.get("name_vi"));
        out.put("address", row.get("address"));
        out.put("description", row.get("description"));
        out.put("status", row.get("status"));
        out.put("author_type", row.get("author_type"));
        out.put("google_maps_url", row.get("google_maps_url"));
        out.put("branch_license_url", row.get("branch_license_url"));
        out.put("business_category", row.get("business_category"));
        out.put("services", services);
        out.put("image_urls", imageUrls);
        out.put("media_keys", "PUBLISHED".equals(row.get("status")) ? imageUrls : List.of());
        out.put("rejection_reason", row.get("rejection_reason"));
        out.put("latitude", row.get("lat"));
        out.put("longitude", row.get("lon"));
        out.put("geographic_unit_id", row.get("geographic_unit_id"));
        out.put("category_ids", categoryIds);
        out.put("price", row.get("price_min"));
        out.put("currency", row.get("currency"));
        out.put("created_by", row.get("created_by"));
        out.put("moderated_by", row.get("moderated_by"));
        out.put("moderated_at", isoOrNull(row.get("moderated_at")));
        out.put("version", row.get("version"));
        out.put("created_at", isoOrNull(row.get("created_at")));
        out.put("updated_at", isoOrNull(row.get("updated_at")));
        return out;
    }

    private String encodeJson(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid JSON", e);
        }
    }

    private List<String> decodeStringList(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            return json.readValue(raw, new TypeReference<List<String>>() {});
        } catch (Exception ignored) {
            return List.of();
        }
    }

    private static String isoOrNull(Object ts) {
        if (ts instanceof Timestamp t) return t.toInstant().toString();
        if (ts instanceof Instant i) return i.toString();
        return ts == null ? null : ts.toString();
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
