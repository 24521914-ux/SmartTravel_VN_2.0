package vn.smarttravel.identity.infrastructure.fixture.repository;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class LocalIdentityFixtureRepository {
    private final JdbcTemplate db;
    public LocalIdentityFixtureRepository(JdbcTemplate db) { this.db = db; }

    public void lockFixtures() {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended('identity:local-fixtures',0))");
    }

    public List<Map<String, Object>> findUser(UUID id) {
        return db.queryForList("SELECT email FROM identity.users WHERE user_id=?", id);
    }

    public void create(UUID id, String email, String hash, String alias, String role, boolean consent) {
        db.update("""
            INSERT INTO identity.users(user_id,email,password_hash,display_name,status,email_verified_at)
            VALUES (?,?,?,?,'ACTIVE',now())
            """, id,email,hash,"Synthetic "+alias);
        db.update("INSERT INTO identity.user_roles(user_id,role_code) VALUES (?,?)",id,role);
        db.update("INSERT INTO identity.user_preferences(user_id,personalization_enabled) VALUES (?,?)",id,consent);
        db.update("INSERT INTO identity.audit_logs(audit_id,actor_type,entity_type,entity_id,action) VALUES (?,'SYSTEM','user',?,'LOCAL_FIXTURE_CREATED')",UUID.randomUUID(),id.toString());
    }

    public void lockBootstrapAdmin(String canonicalEmail) {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "bootstrap-admin:" + canonicalEmail);
    }

    public List<Map<String, Object>> findBootstrapTarget(String canonicalEmail) {
        return db.queryForList("SELECT user_id, status FROM identity.users WHERE email = ? FOR UPDATE", canonicalEmail);
    }

    public UUID createBootstrapAdmin(String canonicalEmail, String passwordHash) {
        UUID userId = UUID.randomUUID();
        db.update("""
            INSERT INTO identity.users(user_id, email, password_hash, display_name, status, email_verified_at, account_type, kyc_status)
            VALUES (?, ?, ?, 'System Administrator', 'ACTIVE', now(), 'USER', 'NONE')
            """, userId, canonicalEmail, passwordHash);
        db.update("INSERT INTO identity.user_preferences(user_id) VALUES (?) ON CONFLICT DO NOTHING", userId);
        db.update("INSERT INTO identity.user_roles(user_id, role_code) VALUES (?, 'USER') ON CONFLICT DO NOTHING", userId);
        db.update("INSERT INTO identity.user_roles(user_id, role_code) VALUES (?, 'ADMIN') ON CONFLICT DO NOTHING", userId);
        db.update("INSERT INTO identity.audit_logs(audit_id, actor_type, entity_type, entity_id, action) VALUES (?, 'SYSTEM', 'user', ?, 'BOOTSTRAP_ADMIN_CREATED')",
                UUID.randomUUID(), userId.toString());
        return userId;
    }

    public boolean promoteBootstrapAdmin(UUID userId, String currentStatus) {
        if ("PENDING".equals(currentStatus)) {
            db.update("UPDATE identity.users SET status = 'ACTIVE', version = version + 1, updated_at = now() WHERE user_id = ?", userId);
        }
        db.update("INSERT INTO identity.user_roles(user_id, role_code) VALUES (?, 'USER') ON CONFLICT DO NOTHING", userId);
        int added = db.update("INSERT INTO identity.user_roles(user_id, role_code) VALUES (?, 'ADMIN') ON CONFLICT DO NOTHING", userId);
        if (added > 0) {
            db.update("UPDATE identity.users SET version = version + 1, updated_at = now() WHERE user_id = ?", userId);
            db.update("INSERT INTO identity.audit_logs(audit_id, actor_type, entity_type, entity_id, action) VALUES (?, 'SYSTEM', 'user', ?, 'BOOTSTRAP_ADMIN_PROMOTED')",
                    UUID.randomUUID(), userId.toString());
            return true;
        }
        return false;
    }
}
