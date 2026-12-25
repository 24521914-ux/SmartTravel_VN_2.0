package vn.smarttravel.community.reviews.controller;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import org.bson.Document;
import static vn.smarttravel.community.shared.web.Representations.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.community.reviews.service.CommunityService;
import vn.smarttravel.community.reviews.service.UgcMediaService;

@RestController
public class CommunityController {
    private final vn.smarttravel.community.reviews.service.ModerationService moderation;
    private final CommunityService service;
    private final vn.smarttravel.community.infrastructure.persistence.service.IdempotencyService idempotency;
    private final UgcMediaService ugcMedia;
    private final String identityBaseUrl;
    private final String internalSecret;
    private final HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final ObjectMapper json = new ObjectMapper();

    public CommunityController(
            CommunityService service,
            vn.smarttravel.community.infrastructure.persistence.service.IdempotencyService idempotency,
            vn.smarttravel.community.reviews.service.ModerationService moderation) {
        this(service, idempotency, moderation, null, "", "");
    }

    @Autowired
    public CommunityController(
            CommunityService service,
            vn.smarttravel.community.infrastructure.persistence.service.IdempotencyService idempotency,
            vn.smarttravel.community.reviews.service.ModerationService moderation,
            UgcMediaService ugcMedia,
            @Value("${community.identity-url:}") String identityBaseUrl,
            @Value("${community.internal-secret:}") String internalSecret) {
        this.service = service;
        this.idempotency = idempotency;
        this.moderation = moderation;
        this.ugcMedia = ugcMedia;
        this.identityBaseUrl = identityBaseUrl == null ? "" : identityBaseUrl.trim().replaceAll("/+$", "");
        this.internalSecret = internalSecret == null ? "" : internalSecret.trim();
    }

    private String user(Jwt jwt){String status=jwt.getClaimAsString("status");if(status!=null&&!status.equals("ACTIVE"))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Account inactive");return UUID.fromString(jwt.getSubject()).toString();}
    private String admin(Jwt jwt){var roles=jwt.getClaimAsStringList("roles");if(roles==null||!roles.contains("ADMIN"))throw new ResponseStatusException(HttpStatus.FORBIDDEN);return user(jwt);}
    private long version(String header){return vn.smarttravel.community.shared.web.VersionHeaders.parse(header);}

    @GetMapping("/api/v1/places/{id}/reviews")
    Object reviews(@PathVariable String id) {
        @SuppressWarnings("unchecked")
        List<Document> rows = (List<Document>) service.reviews(id);
        Map<String, List<Map<String, Object>>> publicMediaByReview = new HashMap<>();
        if (ugcMedia != null && !rows.isEmpty()) {
            List<String> reviewIds = rows.stream().map(r -> r.getString("_id")).toList();
            for (Document m : ugcMedia.listByReviewIds(reviewIds)) {
                String sanitizerVersion = m.getString("sanitizer_version");
                if ("APPROVED".equals(m.getString("status"))
                        && sanitizerVersion != null && !sanitizerVersion.isBlank()) {
                    String rid = m.getString("review_id");
                    String mid = m.getString("_id");
                    publicMediaByReview.computeIfAbsent(rid, k -> new ArrayList<>())
                            .add(Map.of(
                                    "media_id", mid,
                                    "url", "/api/community/api/v1/review-media/" + mid));
                }
            }
        }
        return page(rows.stream().map(row -> {
            var out = new LinkedHashMap<String, Object>(vn.smarttravel.community.shared.web.Representations.review(row));
            out.put("media", publicMediaByReview.getOrDefault(row.getString("_id"), List.of()));
            return (Map<String, Object>) out;
        }).toList());
    }

    @PostMapping("/api/v1/places/{id}/reviews") @ResponseStatus(HttpStatus.CREATED)
    Object create(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestHeader(value="Idempotency-Key",required=false) String key,@RequestBody Map<String,Object> body){
        if(!(body.get("rating") instanceof Number))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Rating required");
        String userId = user(jwt);
        @SuppressWarnings("unchecked")
        List<String> mediaKeys = (List<String>) body.get("media_keys");
        return idempotency.execute(userId,"create-review:"+id,key,body,()->{
            var created = (Document) service.createWithMedia(userId,id,((Number)body.get("rating")).intValue(),Objects.toString(body.get("content"),""),mediaKeys);
            notifyUser(userId, "REVIEW_PUBLISHED", "Đánh giá địa điểm đã được đăng",
                    "Bài đánh giá của bạn đã hiển thị công khai. Ảnh đính kèm sẽ hiển thị sau khi được quản trị viên duyệt.",
                    null, "APPROVED", created.getString("_id"));
            return review(created);
        });
    }

    @PostMapping(value = "/api/v1/reviews/{id}/media", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,Object> uploadReviewMedia(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") String reviewId,
            @RequestParam("file") MultipartFile file) throws IOException {
        if (ugcMedia == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media service unavailable");
        String ownerId = user(jwt);
        String key = ugcMedia.stage(reviewId, ownerId, file.getBytes(), file.getContentType());
        String mediaId = key.substring(key.lastIndexOf('/') + 1);
        return Map.of(
                "media_id", mediaId,
                "review_id", reviewId,
                "object_key", key,
                "status", "PENDING",
                "admin_preview_url", "/api/community/api/v1/admin/review-media/" + mediaId,
                "public_url", "/api/community/api/v1/review-media/" + mediaId);
    }

    @GetMapping("/api/v1/review-media/{mediaId}")
    ResponseEntity<byte[]> readPublicReviewMedia(@PathVariable String mediaId) {
        if (ugcMedia == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var content = ugcMedia.readPublicById(mediaId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(content.mimeType()))
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .body(content.bytes());
    }

    @GetMapping("/api/v1/admin/review-media/{mediaId}")
    ResponseEntity<byte[]> readAdminReviewMedia(@AuthenticationPrincipal Jwt jwt, @PathVariable String mediaId) {
        admin(jwt);
        if (ugcMedia == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var content = ugcMedia.readAdminById(mediaId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(content.mimeType()))
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.noStore())
                .body(content.bytes());
    }

    @PostMapping("/api/v1/admin/review-media/{mediaId}/moderate")
    Map<String,Object> moderateReviewMedia(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String mediaId,
            @RequestBody Map<String,String> body) {
        String actor = admin(jwt);
        if (ugcMedia == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        String action = Objects.toString(body.get("action"), "").trim().toUpperCase(Locale.ROOT);
        String reason = Objects.toString(body.get("reason"), "Admin moderated review media").trim();
        var updated = ugcMedia.moderateMedia(mediaId, actor, action, reason);
        return Map.of(
                "media_id", updated.getString("_id"),
                "review_id", updated.getString("review_id"),
                "object_key", updated.getString("object_key"),
                "status", updated.getString("status"));
    }

    @PostMapping("/api/v1/admin/review-media/sanitize-legacy")
    Map<String, Object> sanitizeLegacyReviewMedia(@AuthenticationPrincipal Jwt jwt) {
        admin(jwt);
        if (ugcMedia == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        return ugcMedia.sanitizeLegacyApprovedMedia();
    }

    @PatchMapping("/api/v1/reviews/{id}") Object edit(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String expected,@RequestBody Map<String,Object> body){return review((Document)service.editWithMedia(user(jwt),id,version(expected),((Number)body.get("rating")).intValue(),Objects.toString(body.get("content"),""),(List<String>)body.get("media_keys")));}
    @DeleteMapping("/api/v1/reviews/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) void delete(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String expected){service.editReview(user(jwt),id,version(expected),null,null,true);}

    @PostMapping("/api/v1/admin/reviews/{id}/moderate") @ResponseStatus(HttpStatus.ACCEPTED)
    Object moderate(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String expected,@RequestBody Map<String,String> body){
        String action = body.get("action");
        String reason = body.get("reason");
        var row=(Document)service.moderate(admin(jwt),id,version(expected),action,reason);
        String targetOwner = row.getString("user_id");
        String nextStatus = row.getString("status");
        if (targetOwner != null) {
            String title = switch (nextStatus) {
                case "APPROVED" -> "Đánh giá địa điểm của bạn đã được duyệt";
                case "REJECTED" -> "Đánh giá địa điểm của bạn bị từ chối";
                case "HIDDEN" -> "Đánh giá địa điểm của bạn đã bị tạm ẩn";
                default -> "Cập nhật trạng thái đánh giá địa điểm";
            };
            String desc = "APPROVED".equals(nextStatus)
                    ? "Bài đánh giá của bạn đã được hiển thị công khai trên trang chi tiết địa điểm."
                    : "Quản trị viên đã cập nhật trạng thái bài đánh giá sang " + nextStatus + ".";
            notifyUser(targetOwner, "REVIEW_" + nextStatus, title, desc, reason, nextStatus, id);
        }
        return accepted(id,((Number)row.get("version")).longValue());
    }

    @GetMapping("/api/v1/me/favorites") Object favorites(@AuthenticationPrincipal Jwt jwt){return page(((List<Document>)service.favorites(user(jwt))).stream().map(vn.smarttravel.community.shared.web.Representations::favorite).toList());}
    @PutMapping("/api/v1/me/favorites/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) void favorite(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){service.favorite(user(jwt),id,true);}
    @DeleteMapping("/api/v1/me/favorites/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) void unfavorite(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){service.favorite(user(jwt),id,false);}
    @PostMapping("/api/v1/reviews/{id}/reports") @ResponseStatus(HttpStatus.ACCEPTED) Object report(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestBody Map<String,String> body){var row=moderation.report(id,user(jwt),body.get("reason"));return accepted(row.getString("_id"),((Number)row.get("version")).longValue());}

    @GetMapping("/api/v1/admin/reviews")
    Object pending(@AuthenticationPrincipal Jwt jwt, @RequestParam(value = "status", required = false) String status){
        admin(jwt);
        return page(moderation.queue("reviews", status).stream().map(vn.smarttravel.community.shared.web.Representations::review).toList());
    }

    @GetMapping("/api/v1/admin/reviews/queue")
    Object enrichedReviewQueue(@AuthenticationPrincipal Jwt jwt, @RequestParam(value = "status", required = false, defaultValue = "PENDING") String status) {
        admin(jwt);
        List<Document> rows = moderation.queue("reviews", status);
        List<String> reviewIds = rows.stream().map(r -> r.getString("_id")).toList();
        Map<String, List<Map<String, Object>>> mediaByReview = new HashMap<>();
        if (ugcMedia != null && !reviewIds.isEmpty()) {
            for (Document m : ugcMedia.listByReviewIds(reviewIds)) {
                String rid = m.getString("review_id");
                String mid = m.getString("_id");
                var item = new LinkedHashMap<String, Object>();
                item.put("media_id", mid);
                item.put("review_id", rid);
                item.put("object_key", m.getString("object_key"));
                item.put("mime", Objects.toString(m.get("mime"), "image/jpeg"));
                item.put("status", m.getString("status"));
                item.put("admin_preview_url", "/api/community/api/v1/admin/review-media/" + mid);
                item.put("public_url", "/api/community/api/v1/review-media/" + mid);
                mediaByReview.computeIfAbsent(rid, k -> new ArrayList<>()).add(item);
            }
        }
        var enriched = rows.stream().map(row -> {
            Map<String, Object> out = new LinkedHashMap<>(vn.smarttravel.community.shared.web.Representations.review(row));
            String rid = row.getString("_id");
            List<Map<String, Object>> mediaItems = new ArrayList<>(mediaByReview.getOrDefault(rid, List.of()));
            // Also expose any media_keys that came from catalog media (not stored in review_media) so UI can preview them too
            Set<String> coveredKeys = new HashSet<>();
            for (var m : mediaItems) coveredKeys.add(String.valueOf(m.get("object_key")));
            @SuppressWarnings("unchecked")
            List<String> rawKeys = (List<String>) row.getOrDefault("media_keys", List.of());
            for (String k : rawKeys) {
                if (k != null && !k.isBlank() && !coveredKeys.contains(k)) {
                    String suffix = k.contains("/") ? k.substring(k.lastIndexOf('/') + 1) : k;
                    var fallback = new LinkedHashMap<String, Object>();
                    fallback.put("media_id", suffix);
                    fallback.put("review_id", rid);
                    fallback.put("object_key", k);
                    fallback.put("mime", "image/jpeg");
                    fallback.put("status", row.getString("status"));
                    fallback.put("admin_preview_url", k.startsWith("/") || k.startsWith("http") ? k : "/api/catalog/api/v1/media/" + suffix);
                    fallback.put("public_url", k.startsWith("/") || k.startsWith("http") ? k : "/api/catalog/api/v1/media/" + suffix);
                    fallback.put("external_catalog", true);
                    mediaItems.add(fallback);
                }
            }
            out.put("review_media", mediaItems);
            if (row.getDate("created_at") != null) out.put("created_at", row.getDate("created_at").toInstant().toString());
            if (row.getDate("updated_at") != null) out.put("updated_at", row.getDate("updated_at").toInstant().toString());
            return out;
        }).toList();
        return page(enriched);
    }

    @GetMapping("/api/v1/admin/reports")
    Object reports(@AuthenticationPrincipal Jwt jwt,
                   @RequestParam(value = "status", required = false) String status,
                   @RequestParam(value = "rich", defaultValue = "false") boolean rich){
        admin(jwt);
        return page(moderation.queue("review_reports", status).stream().map(row -> {
            var out = new LinkedHashMap<String, Object>(vn.smarttravel.community.shared.web.Representations.report(row));
            if (status != null && !status.isBlank() && row.get("review_status") != null) {
                out.put("review_status", row.get("review_status"));
            }
            if (rich) {
                if (row.get("reporter_id") != null) out.put("reporter_id", row.getString("reporter_id"));
                if (row.get("review_author_id") != null) out.put("review_author_id", row.getString("review_author_id"));
                if (row.getDate("created_at") != null) out.put("created_at", row.getDate("created_at").toInstant().toString());
            }
            return out;
        }).toList());
    }

    @PostMapping("/api/v1/admin/reports/{id}/moderate") @ResponseStatus(HttpStatus.ACCEPTED)
    Object reportDecision(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@RequestHeader("If-Match") String expected,@RequestBody Map<String,String> body){
        String action = body.get("action");
        String reason = body.get("reason");
        var row=moderation.moderate(id,admin(jwt),version(expected),action,reason);
        if ("HIDE".equals(action) && row.get("hidden_review_author_id") instanceof String targetOwner) {
            notifyUser(targetOwner, "REVIEW_HIDDEN_BY_REPORT",
                    "Bài đánh giá của bạn đã bị ẩn sau khi xác minh báo cáo vi phạm",
                    "Quản trị viên đã thẩm định báo cáo cộng đồng và tạm ẩn bài đánh giá của bạn.",
                    reason, "HIDDEN", row.getString("review_id"));
        }
        return accepted(id,((Number)row.get("version")).longValue());
    }

    @PostMapping("/internal/v1/ratings/batch") Object ratings(@RequestBody Map<String,List<String>> body){var ids=body.get("ids");var rows=moderation.ratings(ids);var found=rows.stream().map(d->d.getString("_id")).collect(java.util.stream.Collectors.toSet());return Map.of("items",rows.stream().map(vn.smarttravel.community.shared.web.Representations::rating).toList(),"missing_ids",ids.stream().filter(id->!found.contains(id)).toList());}
    @GetMapping("/internal/v1/ratings/snapshot") Object ratings(){return page(moderation.snapshot().stream().map(vn.smarttravel.community.shared.web.Representations::rating).toList());}

    private void notifyUser(String userId, String type, String title, String bodyText, String reason, String badge, String objectId) {
        if (userId == null || userId.isBlank() || identityBaseUrl.isBlank() || internalSecret.isBlank()) return;
        try {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("title", title);
            payload.put("body", bodyText);
            payload.put("category", "REVIEW");
            payload.put("status_badge", badge);
            if (objectId != null) payload.put("object_id", objectId);
            if (reason != null && !reason.isBlank()) payload.put("reason", reason);
            byte[] bytes = json.writeValueAsBytes(Map.of("user_id", userId, "notification_type", type, "payload", payload));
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
            // Best-effort notification delivery.
        }
    }
}
