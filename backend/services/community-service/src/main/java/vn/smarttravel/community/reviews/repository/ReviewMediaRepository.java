package vn.smarttravel.community.reviews.repository;

import java.util.*;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class ReviewMediaRepository {
    private static final String SYSTEM_ACTOR = "00000000-0000-0000-0000-000000000000";
    private final MongoTemplate mongo;

    public ReviewMediaRepository(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    @Transactional
    public void stage(String review, String owner, String key, String checksum, String mime, long size) {
        stage(review, owner, key, checksum, mime, size, null, null);
    }

    @Transactional
    public void stage(
            String review,
            String owner,
            String key,
            String checksum,
            String mime,
            long size,
            String sanitizerVersion,
            Date sanitizedAt) {
        String suffix = key != null && key.contains("/") ? key.substring(key.lastIndexOf('/') + 1) : UUID.randomUUID().toString();
        String mediaId;
        try {
            mediaId = UUID.fromString(suffix).toString();
        } catch (IllegalArgumentException e) {
            mediaId = UUID.randomUUID().toString();
        }
        stageWithId(mediaId, review, owner, key, checksum, mime, size, sanitizerVersion, sanitizedAt);
    }

    @Transactional
    public Document stageWithId(String mediaId, String review, String owner, String key, String checksum, String mime, long size) {
        return stageWithId(mediaId, review, owner, key, checksum, mime, size, null, null);
    }

    @Transactional
    public Document stageWithId(
            String mediaId,
            String review,
            String owner,
            String key,
            String checksum,
            String mime,
            long size,
            String sanitizerVersion,
            Date sanitizedAt) {
        vn.smarttravel.community.infrastructure.persistence.repository.UserMutationFence.acquire(mongo, owner);
        var parent = mongo.findOne(Query.query(Criteria.where("_id").is(review).and("user_id").is(owner)), Document.class, "reviews");
        if (parent == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var doc = new Document("_id", mediaId)
                .append("review_id", review)
                .append("owner_id", owner)
                .append("object_key", key)
                .append("checksum", checksum)
                .append("mime", mime)
                .append("size", size)
                .append("status", "PENDING");
        if (sanitizerVersion != null) doc.append("sanitizer_version", sanitizerVersion);
        if (sanitizedAt != null) doc.append("sanitized_at", sanitizedAt);
        mongo.insert(doc, "review_media");
        @SuppressWarnings("unchecked")
        List<String> currentKeys = new ArrayList<>((List<String>) parent.getOrDefault("media_keys", List.of()));
        if (!currentKeys.contains(key)) {
            currentKeys.add(key);
            mongo.updateFirst(Query.query(Criteria.where("_id").is(review)), new Update().set("media_keys", currentKeys), "reviews");
        }
        return doc;
    }

    @Transactional
    public void updateSanitized(
            String mediaId, String checksum, String mime, long size, String sanitizerVersion, Date sanitizedAt) {
        mongo.updateFirst(
                Query.query(Criteria.where("_id").is(mediaId)),
                new Update()
                        .set("checksum", checksum)
                        .set("mime", mime)
                        .set("size", size)
                        .set("sanitizer_version", sanitizerVersion)
                        .set("sanitized_at", sanitizedAt),
                "review_media");
    }

    public List<Document> listLegacyApprovedUnsanitized() {
        Criteria missingOrNull = new Criteria().orOperator(
                Criteria.where("sanitizer_version").exists(false),
                Criteria.where("sanitizer_version").is(null),
                Criteria.where("sanitizer_version").is(""));
        return mongo.find(
                Query.query(Criteria.where("status").is("APPROVED").andOperator(missingOrNull))
                        .with(org.springframework.data.domain.Sort.by("_id")),
                Document.class,
                "review_media");
    }

    @Transactional
    public void rejectLegacy(String mediaId, String reason) {
        mongo.updateFirst(
                Query.query(Criteria.where("_id").is(mediaId)),
                new Update().set("status", "REJECTED"),
                "review_media");
        mongo.insert(new Document("_id", UUID.randomUUID().toString())
                .append("aggregate_id", mediaId)
                .append("actor_id", SYSTEM_ACTOR)
                .append("reason", reason)
                .append("action", "REJECT")
                .append("occurred_at", new Date()), "moderation_actions");
    }

    @Transactional
    public void decision(String owner, String key, boolean approved) {
        vn.smarttravel.community.infrastructure.persistence.repository.UserMutationFence.acquire(mongo, owner);
        if (mongo.updateFirst(
                Query.query(Criteria.where("owner_id").is(owner).and("object_key").is(key)),
                new Update().set("status", approved ? "APPROVED" : "REJECTED"),
                "review_media").getMatchedCount() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @Transactional
    public Document adminDecision(String mediaId, String actor, String action, String reason) {
        if (reason == null || reason.isBlank() || !Set.of("APPROVE", "REJECT").contains(action)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid media decision");
        }
        UUID.fromString(mediaId);
        var row = mongo.findOne(Query.query(Criteria.where("_id").is(mediaId)), Document.class, "review_media");
        if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        vn.smarttravel.community.infrastructure.persistence.repository.UserMutationFence.acquire(mongo, row.getString("owner_id"));
        String nextStatus = "APPROVE".equals(action) ? "APPROVED" : "REJECTED";
        mongo.updateFirst(Query.query(Criteria.where("_id").is(mediaId)), new Update().set("status", nextStatus), "review_media");
        mongo.insert(new Document("_id", UUID.randomUUID().toString())
                .append("aggregate_id", mediaId)
                .append("actor_id", actor)
                .append("reason", reason)
                .append("action", action)
                .append("occurred_at", new Date()), "moderation_actions");
        row.put("status", nextStatus);
        return row;
    }

    public Document get(String owner, String key) {
        var row = mongo.findOne(Query.query(Criteria.where("owner_id").is(owner).and("object_key").is(key)), Document.class, "review_media");
        if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return row;
    }

    public Document getById(String mediaId) {
        UUID.fromString(mediaId);
        var row = mongo.findOne(Query.query(Criteria.where("_id").is(mediaId)), Document.class, "review_media");
        if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return row;
    }

    public List<Document> listByReviewIds(Collection<String> reviewIds) {
        if (reviewIds == null || reviewIds.isEmpty()) return List.of();
        return mongo.find(
                Query.query(Criteria.where("review_id").in(reviewIds)).with(org.springframework.data.domain.Sort.by("_id")),
                Document.class,
                "review_media");
    }
}
