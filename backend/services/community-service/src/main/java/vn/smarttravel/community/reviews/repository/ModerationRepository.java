package vn.smarttravel.community.reviews.repository;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
@Repository
public class ModerationRepository {
    private final MongoTemplate mongo;
    private final CommunityRepository communityRepository;

    public ModerationRepository(MongoTemplate mongo) {
        this(mongo, null);
    }

    @Autowired
    public ModerationRepository(MongoTemplate mongo, CommunityRepository communityRepository){
        this.mongo = mongo;
        this.communityRepository = communityRepository;
    }

    @Transactional
    public Document report(String review, String user, String reason) {
        vn.smarttravel.community.infrastructure.persistence.repository.UserMutationFence.acquire(mongo, user);
        if (reason == null || reason.isBlank() || reason.length() > 1024) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Reason required");
        }
        var row = mongo.findOne(
                Query.query(Criteria.where("_id").is(review).and("status").is("APPROVED")),
                Document.class,
                "reviews");
        if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);

        var query = Query.query(Criteria.where("review_id").is(review).and("reporter_id").is(user));
        var previous = mongo.findOne(query, Document.class, "review_reports");
        if (previous != null) return previous;

        var report = new Document("_id", UUID.randomUUID().toString())
                .append("review_id", review)
                .append("reporter_id", user)
                .append("reason", reason)
                .append("status", "OPEN")
                .append("version", 1L)
                .append("created_at", new Date());
        mongo.insert(report, "review_reports");
        if (communityRepository != null) {
            communityRepository.emit(
                    "community.review.reported.v1",
                    report.getString("_id"),
                    1L,
                    Map.of(
                            "report_id", report.getString("_id"),
                            "review_id", review,
                            "place_id", row.getString("place_id"),
                            "version", 1L,
                            "status", "OPEN"));
        }
        return report;
    }

    public List<Document> queue(String collection){
        return queue(collection, null);
    }

    public List<Document> queue(String collection, String statusFilter){
        String targetStatus;
        if (collection.equals("reviews")) {
            targetStatus = (statusFilter == null || statusFilter.isBlank()) ? "PENDING" : statusFilter.trim().toUpperCase(Locale.ROOT);
            if (!Set.of("PENDING", "APPROVED", "HIDDEN", "REJECTED").contains(targetStatus)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid review status filter");
            }
        } else {
            targetStatus = (statusFilter == null || statusFilter.isBlank()) ? "OPEN" : statusFilter.trim().toUpperCase(Locale.ROOT);
            if (!Set.of("OPEN", "RESOLVED", "DISMISSED").contains(targetStatus)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid report status filter");
            }
        }
        var sort = "PENDING".equals(targetStatus) || "OPEN".equals(targetStatus)
                ? org.springframework.data.domain.Sort.by("_id")
                : org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Direction.DESC, "updated_at", "_id");
        var rows=mongo.find(Query.query(Criteria.where("status").is(targetStatus)).with(sort),Document.class,collection);
        if(collection.equals("review_reports"))for(var row:rows){
            var query=Query.query(Criteria.where("_id").is(row.getString("review_id")));
            query.fields().include("content").include("place_id").include("status").include("version").include("user_id");
            var review=mongo.findOne(query,Document.class,"reviews");
            if(review!=null){
                row.put("review_content",review.getString("content"));
                row.put("place_id",review.getString("place_id"));
                row.put("review_status",review.getString("status"));
                row.put("review_version",review.get("version"));
                row.put("review_author_id",review.getString("user_id"));
            }
        }
        return rows;
    }

    @Transactional public Document moderate(String report,String actor,long version,String action,String reason){
        if(reason==null||reason.isBlank()||!Set.of("APPROVE","REJECT","HIDE","RESTORE").contains(action))throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var query=Query.query(Criteria.where("_id").is(report).and("version").is(version).and("status").is("OPEN"));
        var row=mongo.findOne(query,Document.class,"review_reports");
        if(row==null)throw new ResponseStatusException(HttpStatus.CONFLICT);
        // Keep strictly RESOLVED or DISMISSED on review_reports; when action is HIDE, also hide the reported review!
        String nextReportStatus = action.equals("REJECT") ? "DISMISSED" : "RESOLVED";
        mongo.updateFirst(query,new Update().set("status",nextReportStatus).inc("version",1L),"review_reports");
        mongo.insert(new Document("_id",UUID.randomUUID().toString()).append("aggregate_id",report).append("actor_id",actor).append("reason",reason).append("action",action).append("occurred_at",new Date()),"moderation_actions");
        if ("HIDE".equals(action)) {
            String reviewId = row.getString("review_id");
            var targetReview = mongo.findOne(Query.query(Criteria.where("_id").is(reviewId)), Document.class, "reviews");
            if (targetReview != null && !"DELETED".equals(targetReview.getString("status")) && !"HIDDEN".equals(targetReview.getString("status"))) {
                String reviewOwner = targetReview.getString("user_id");
                vn.smarttravel.community.infrastructure.persistence.repository.UserMutationFence.acquire(mongo, reviewOwner);
                long revVersion = ((Number) targetReview.get("version")).longValue();
                String prevRevStatus = targetReview.getString("status");
                var revQuery = Query.query(Criteria.where("_id").is(reviewId).and("version").is(revVersion));
                targetReview.put("status", "HIDDEN");
                targetReview.put("version", revVersion + 1L);
                targetReview.put("updated_at", new Date());
                if (mongo.findAndReplace(revQuery, targetReview, "reviews") == null) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Review version conflict");
                }
                mongo.insert(new Document("_id", UUID.randomUUID().toString())
                        .append("aggregate_id", reviewId)
                        .append("actor_id", actor)
                        .append("reason", reason)
                        .append("action", "HIDE")
                        .append("occurred_at", new Date()), "moderation_actions");
                if (communityRepository != null) {
                    String placeId = targetReview.getString("place_id");
                    communityRepository.reconcile(placeId);
                    communityRepository.emit("community.review.changed.v1", reviewId, revVersion + 1L, Map.of(
                            "review_id", reviewId,
                            "user_id", reviewOwner,
                            "place_id", placeId,
                            "status", "HIDDEN",
                            "previous_status", prevRevStatus,
                            "version", revVersion + 1L,
                            "change_kind", "MODERATED"));
                }
                row.put("hidden_review_author_id", reviewOwner);
            }
        }
        row.put("status", nextReportStatus);
        row.put("version",version+1);
        return row;
    }
    public List<Document> ratings(List<String> ids){for(String id:ids)UUID.fromString(id);if(ids.size()>100)throw new ResponseStatusException(HttpStatus.BAD_REQUEST);return mongo.find(Query.query(Criteria.where("_id").in(ids)),Document.class,"rating_summaries");}
    public List<Document> snapshot(){return mongo.find(new Query().with(org.springframework.data.domain.Sort.by("_id")),Document.class,"rating_summaries");}
}
