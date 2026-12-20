package vn.smarttravel.identity.notifications.repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class NotificationRepository {
    private final JdbcTemplate db;
    public NotificationRepository(JdbcTemplate db) { this.db=db; }

    public boolean isProcessed(UUID event) {
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM identity.inbox_events WHERE consumer_name='identity.notifications' AND event_id=?)",
                Boolean.class, event));
    }

    public boolean claim(UUID event) {
        return db.update("INSERT INTO identity.inbox_events(consumer_name,event_id) VALUES ('identity.notifications',?) ON CONFLICT DO NOTHING",event)==1;
    }

    public List<UUID> findActiveAdminIds() {
        return db.queryForList("""
            SELECT u.user_id
            FROM identity.users u
            JOIN identity.user_roles r ON r.user_id = u.user_id
            WHERE r.role_code = 'ADMIN' AND u.status = 'ACTIVE'
            ORDER BY u.user_id
            """, UUID.class);
    }

    /** Locks all target users in deterministic ascending UUID order using FOR UPDATE, matching AuthRepository/AdminUserRepository. */
    public Map<UUID, String> lockUsersForUpdate(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Map.of();
        }
        var sorted = new TreeSet<>(userIds);
        String placeholders = String.join(",", Collections.nCopies(sorted.size(), "?"));
        var rows = db.queryForList(
                "SELECT user_id, status FROM identity.users WHERE user_id IN (" + placeholders + ") ORDER BY user_id FOR UPDATE",
                sorted.toArray());
        var result = new LinkedHashMap<UUID, String>();
        for (var row : rows) {
            result.put((UUID) row.get("user_id"), (String) row.get("status"));
        }
        return result;
    }

    public boolean advance(String type, UUID aggregate, long version) {
        return db.update("""
            INSERT INTO identity.notification_streams(event_type,aggregate_id,version) VALUES (?,?,?)
            ON CONFLICT(event_type,aggregate_id) DO UPDATE SET version=excluded.version
            WHERE identity.notification_streams.version<excluded.version
            """,type,aggregate,version)==1;
    }
    public void create(UUID user, UUID event, String type, String payload) {
        create(user, event, type, payload, true);
    }
    public void create(UUID user, UUID event, String type, String payload, boolean enqueueEmail) {
        UUID id=UUID.randomUUID();
        int inserted=db.update("""
            INSERT INTO identity.notifications(notification_id,user_id,source_event_id,notification_type,payload)
            VALUES (?,?,?,?,?::jsonb) ON CONFLICT(user_id,source_event_id,notification_type) DO NOTHING
            """,id,user,event,type,payload);
        if(inserted==1) {
            db.update("""
                INSERT INTO identity.notification_deliveries(delivery_id,notification_id,channel,status,sent_at)
                VALUES (?,?,'IN_APP','SENT',now())
                """,UUID.randomUUID(),id);
            if (enqueueEmail) {
                db.update("INSERT INTO identity.notification_deliveries(delivery_id,notification_id,channel) VALUES (?,?,'EMAIL')",UUID.randomUUID(),id);
            }
        }
    }
    public List<UUID> pendingRecipients() {
        return db.queryForList("""
            SELECT DISTINCT n.user_id FROM identity.notification_deliveries d JOIN identity.notifications n USING(notification_id)
            WHERE d.channel='EMAIL' AND d.status='PENDING' AND d.next_attempt_at<=now() ORDER BY n.user_id LIMIT 20
            """,UUID.class);
    }
    public List<Map<String,Object>> pendingEmail(UUID user) {
        return db.queryForList("""
            SELECT d.delivery_id,n.payload->>'title' AS title FROM identity.notification_deliveries d
            JOIN identity.notifications n USING(notification_id) WHERE n.user_id=? AND d.channel='EMAIL'
            AND d.status='PENDING' AND d.next_attempt_at<=now() ORDER BY d.next_attempt_at,d.delivery_id
            LIMIT 10 FOR UPDATE OF d SKIP LOCKED
            """,user);
    }
    public void emailSent(UUID id) {
        db.update("UPDATE identity.notification_deliveries SET status='SENT',attempts=attempts+1,sent_at=now(),provider_message_id=? WHERE delivery_id=?",id.toString(),id);
    }
    public void emailFailed(UUID id) {
        db.update("UPDATE identity.notification_deliveries SET status='FAILED' WHERE delivery_id=?",id);
    }
    public void emailRetry(UUID id) {
        db.update("""
            UPDATE identity.notification_deliveries SET attempts=attempts+1,
            status=CASE WHEN attempts>=4 THEN 'FAILED' ELSE 'PENDING' END,
            next_attempt_at=now()+interval '1 minute'*power(2,least(attempts,6)) WHERE delivery_id=?
            """,id);
    }
    public List<Map<String,Object>> list(UUID user, UUID after, Instant cutoff, int limit) {
        return db.queryForList("""
            SELECT notification_id,user_id,coalesce(payload->>'title', notification_type) AS title,(read_at IS NOT NULL) AS read,version
            FROM identity.notifications WHERE user_id=? AND notification_id>? AND created_at<=?
            ORDER BY notification_id LIMIT ?
            """,user,after,Timestamp.from(cutoff),limit+1);
    }

    public List<Map<String,Object>> listRich(UUID user, int limit) {
        return db.queryForList("""
            SELECT notification_id,
                   user_id,
                   notification_type,
                   coalesce(payload->>'category', CASE
                     WHEN UPPER(notification_type) LIKE '%KYC%' THEN 'KYC'
                     WHEN UPPER(notification_type) LIKE '%PLACE%' OR UPPER(notification_type) LIKE '%CONTRIBUTE%' OR UPPER(notification_type) LIKE '%CONTRIBUTION%' THEN 'CONTRIBUTE'
                     WHEN UPPER(notification_type) LIKE '%REVIEW%' THEN 'REVIEW'
                     WHEN UPPER(notification_type) LIKE '%TRIP%' THEN 'TRIP'
                     ELSE 'SYSTEM'
                   END) AS category,
                   payload->>'status_badge' AS status_badge,
                   coalesce(payload->>'title', notification_type) AS title,
                   payload->>'body' AS body,
                   coalesce(payload->>'reason', payload->>'rejection_reason') AS reason,
                   payload->>'object_id' AS object_id,
                   created_at,
                   (read_at IS NOT NULL) AS read,
                   version
            FROM identity.notifications
            WHERE user_id = ?
            ORDER BY created_at DESC, notification_id DESC
            LIMIT ?
            """, user, Math.max(1, Math.min(100, limit)));
    }

    public Map<String,Object> createDirect(UUID user, String type, String payloadJson) {
        Integer exists = db.queryForObject(
                "SELECT count(*) FROM identity.users WHERE user_id = ? AND status <> 'DELETED'",
                Integer.class, user);
        if (exists == null || exists == 0) {
            return null;
        }
        UUID id = UUID.randomUUID();
        UUID event = UUID.randomUUID();
        db.update("""
            INSERT INTO identity.notifications(notification_id,user_id,source_event_id,notification_type,payload)
            VALUES (?,?,?,?,?::jsonb)
            """, id, user, event, type, payloadJson);
        db.update("""
            INSERT INTO identity.notification_deliveries(delivery_id,notification_id,channel,status,attempts,sent_at)
            VALUES (?,?,'IN_APP','SENT',1,now())
            """, UUID.randomUUID(), id);
        return Map.of("notification_id", id, "user_id", user, "notification_type", type);
    }

    public Map<String,Object> lock(UUID user, UUID id) {
        var rows=db.queryForList("SELECT notification_id FROM identity.notifications WHERE user_id=? AND notification_id=? FOR UPDATE",user,id);
        return rows.isEmpty()?null:rows.getFirst();
    }
    public Map<String,Object> read(UUID user, UUID id) {
        db.update("UPDATE identity.notifications SET read_at=now(),version=version+1 WHERE user_id=? AND notification_id=? AND read_at IS NULL",user,id);
        return db.queryForMap("""
            SELECT notification_id,user_id,coalesce(payload->>'title', notification_type) AS title,(read_at IS NOT NULL) AS read,version
            FROM identity.notifications WHERE user_id=? AND notification_id=?
            """,user,id);
    }
}
