package vn.smarttravel.catalog.media.repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.places.repository.CatalogRepository;

@Repository
public class MediaRepository {
    private final JdbcTemplate db;

    public MediaRepository(JdbcTemplate db) {
        this.db = db;
    }

    @Transactional
    public Map<String, Object> create(UUID id, String key, String checksum, String mime, long size, UUID actor) {
        return create(id, key, checksum, mime, size, actor, null, null);
    }

    @Transactional
    public Map<String, Object> create(
            UUID id,
            String key,
            String checksum,
            String mime,
            long size,
            UUID actor,
            String sanitizerVersion,
            Instant sanitizedAt) {
        vn.smarttravel.catalog.infrastructure.persistence.repository.UserMutationFence.acquire(db, actor);
        db.update("""
                INSERT INTO catalog.media_assets(
                  media_id, object_key, checksum, mime_type, byte_size, created_by, sanitizer_version, sanitized_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                id, key, checksum, mime, size, actor,
                sanitizerVersion, sanitizedAt == null ? null : Timestamp.from(sanitizedAt));
        return get(id, false);
    }

    public boolean placeExists(UUID placeId) {
        Integer count = db.queryForObject("SELECT count(*) FROM catalog.places WHERE place_id = ?", Integer.class, placeId);
        return count != null && count == 1;
    }

    @Transactional
    public void attachPlaceSubmission(UUID mediaId, UUID placeId, UUID submittedBy) {
        if (!placeExists(placeId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place not found");
        }
        db.update("""
                INSERT INTO catalog.place_media_submissions(media_id, place_id, submitted_by)
                VALUES (?, ?, ?)
                ON CONFLICT (media_id) DO NOTHING
                """, mediaId, placeId, submittedBy);
    }

    public Optional<UUID> findPlaceSubmission(UUID mediaId) {
        var rows = db.queryForList(
                "SELECT place_id FROM catalog.place_media_submissions WHERE media_id = ?", UUID.class, mediaId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.getFirst());
    }

    public Map<String, Object> get(UUID id, boolean publicOnly) {
        var rows = db.queryForList(
                "SELECT * FROM catalog.media_assets WHERE media_id=?"
                        + (publicOnly ? " AND moderation_status='APPROVED' AND object_key NOT LIKE 'private/%'" : ""),
                id);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return rows.getFirst();
    }

    @Transactional
    public void updateSanitized(UUID id, String checksum, String mime, long byteSize, String sanitizerVersion, Instant sanitizedAt) {
        db.update("""
                UPDATE catalog.media_assets
                SET checksum = ?, mime_type = ?, byte_size = ?, sanitizer_version = ?, sanitized_at = ?
                WHERE media_id = ?
                """, checksum, mime, byteSize, sanitizerVersion, Timestamp.from(sanitizedAt), id);
    }

    public List<Map<String, Object>> listLegacyApprovedUnsanitized() {
        return db.queryForList("""
                SELECT * FROM catalog.media_assets
                WHERE moderation_status = 'APPROVED'
                  AND sanitizer_version IS NULL
                  AND object_key NOT LIKE 'private/%'
                ORDER BY media_id
                """);
    }

    @Transactional
    public void markRejectedSystem(UUID id, String reason) {
        db.update("UPDATE catalog.media_assets SET moderation_status = 'REJECTED' WHERE media_id = ?", id);
        db.update("""
                INSERT INTO catalog.audit_logs(audit_id, actor_id, actor_type, entity_type, entity_id, action, new_value)
                VALUES (?, NULL, 'SYSTEM', 'media', ?, 'MEDIA_SANITIZE_REJECTED',
                        jsonb_build_object('status', 'REJECTED', 'reason', ?::text))
                """, UUID.randomUUID(), id.toString(), reason);
    }

    @Transactional
    public Map<String, Object> review(UUID id, UUID reviewer, String status, String reason) {
        vn.smarttravel.catalog.infrastructure.persistence.repository.UserMutationFence.acquire(db, reviewer);
        if (!Set.of("APPROVED", "REJECTED").contains(status) || reason == null || reason.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Decision and reason required");
        }
        get(id, false);
        db.update("UPDATE catalog.media_assets SET moderation_status=? WHERE media_id=?", status, id);
        db.update("""
                INSERT INTO catalog.audit_logs(audit_id, actor_id, actor_type, entity_type, entity_id, action, new_value)
                VALUES (?, ?, 'USER', 'media', ?, ?, jsonb_build_object('status', ?::text, 'reason', ?::text))
                """, UUID.randomUUID(), reviewer, id.toString(), "MEDIA_REVIEWED", status, reason);
        return get(id, false);
    }

    @Transactional
    public Map<String, Object> approveAndAttach(
            UUID id, UUID reviewer, String reason, CatalogRepository catalogRepository) {
        Map<String, Object> reviewed = review(id, reviewer, "APPROVED", reason);
        Optional<UUID> submittedPlace = findPlaceSubmission(id);
        if (submittedPlace.isPresent()) {
            UUID placeId = submittedPlace.get();
            var locked = db.queryForList(
                    "SELECT version FROM catalog.places WHERE place_id = ? FOR UPDATE", Long.class, placeId);
            if (locked.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place not found");
            }
            Integer nextOrder = db.queryForObject(
                    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM catalog.place_media WHERE place_id = ?",
                    Integer.class, placeId);
            int inserted = db.update("""
                    INSERT INTO catalog.place_media(place_id, media_id, sort_order)
                    VALUES (?, ?, ?)
                    ON CONFLICT (place_id, media_id) DO NOTHING
                    """, placeId, id, nextOrder == null ? 0 : nextOrder);
            if (inserted > 0) {
                long nextVersion = locked.getFirst() + 1;
                db.update("UPDATE catalog.places SET version = ?, updated_at = now() WHERE place_id = ?", nextVersion, placeId);
                var full = catalogRepository.place(placeId, false);
                catalogRepository.recordSnapshotAndEmit(placeId, reviewer, "MEDIA_APPROVED", full);
            }
        }
        return reviewed;
    }
}
