package vn.smarttravel.identity.notifications.service;

import java.time.Instant;
import java.util.*;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.smarttravel.identity.notifications.repository.NotificationRepository;
import vn.smarttravel.identity.security.service.CurrentUser;
import vn.smarttravel.identity.infrastructure.persistence.service.IdentityMutations;
import vn.smarttravel.identity.infrastructure.mail.service.AccountMail;
import vn.smarttravel.identity.shared.exception.IdentityException;
import vn.smarttravel.identity.shared.web.CursorPages;

@Service
public class NotificationService {
    private final NotificationRepository repository;
    private final CurrentUser current;
    private final IdentityMutations mutations;
    private final AccountMail secrets;
    private final CursorPages pages;
    private final TransactionTemplate tx;
    public NotificationService(NotificationRepository repository, CurrentUser current, IdentityMutations mutations,
                               AccountMail secrets, CursorPages pages, TransactionTemplate tx) {
        this.repository=repository; this.current=current; this.mutations=mutations;
        this.secrets=secrets; this.pages=pages; this.tx=tx;
    }
    public Map<String,Object> list(Jwt jwt, String cursor, int limit) {
        return tx.execute(status -> {
            UUID user=current.requireUser(jwt); String scope="notifications:"+user;
            var position=pages.decode(cursor,scope,limit);
            return pages.page(repository.list(user,(UUID)position.get("id"),(Instant)position.get("as_of"),limit),
                    "notification_id",scope,limit,position);
        });
    }

    public Map<String,Object> listRich(Jwt jwt, int limit) {
        return tx.execute(status -> {
            UUID user = current.requireUser(jwt);
            var items = repository.listRich(user, limit).stream().map(row -> {
                var out = new LinkedHashMap<String, Object>(row);
                Object createdAt = out.get("created_at");
                if (createdAt instanceof java.sql.Timestamp ts) {
                    out.put("created_at", ts.toInstant().toString());
                } else if (createdAt != null) {
                    out.put("created_at", createdAt.toString());
                }
                return out;
            }).toList();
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

    public Map<String,Object> createInternal(UUID userId, String notificationType, Map<String,Object> payload) {
        return tx.execute(status -> {
            String type = (notificationType == null || notificationType.isBlank()) ? "SYSTEM_NOTIFICATION" : notificationType.trim();
            var safePayload = new LinkedHashMap<String, Object>();
            if (payload != null) {
                safePayload.putAll(payload);
            }
            if (!safePayload.containsKey("title") || String.valueOf(safePayload.get("title")).isBlank()) {
                safePayload.put("title", "Thông báo hệ thống");
            }
            var created = repository.createDirect(userId, type, mutations.encode(safePayload));
            return created == null ? Map.of("status", "SKIPPED_MISSING_USER") : created;
        });
    }
    public Map<String,Object> read(Jwt jwt, UUID id, String key) {
        return tx.execute(status -> {
            UUID user=current.requireUser(jwt);
            String hash=secrets.digest("notification-read:"+id);
            var replay=mutations.idempotent("notification-read",user.toString(),key,hash);
            if(replay!=null) return replay;
            if(repository.lock(user,id)==null) throw new IdentityException(404,"NOT_FOUND");
            var result=repository.read(user,id);
            mutations.audit(user,user,"NOTIFICATION_READ");
            mutations.remember("notification-read",user.toString(),key,hash,result,200);
            return result;
        });
    }
}
