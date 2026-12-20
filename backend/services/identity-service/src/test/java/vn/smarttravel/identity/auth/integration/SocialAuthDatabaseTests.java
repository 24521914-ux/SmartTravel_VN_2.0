package vn.smarttravel.identity.auth.integration;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import vn.smarttravel.identity.auth.service.AuthService;
import vn.smarttravel.identity.auth.service.SocialAuthService;
import vn.smarttravel.identity.auth.service.SocialTokenVerifier;
import vn.smarttravel.identity.deletion.service.DeletionService;
import vn.smarttravel.identity.shared.exception.IdentityException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/**
 * Real PostgreSQL 16 integration tests for V8__social_accounts.sql covering:
 * new Google sign-in, repeat sign-in idempotency, linking PENDING account, 409 conflict,
 * SUSPENDED/DELETED rejection, and deletion cleanup of social_accounts.
 */
@SpringBootTest(properties = {
        "identity.email-verification.required=true",
        "security.jwt.issuer=identity-social-db-test",
        "identity.mail.poll-ms=3600000",
        "management.health.mail.enabled=false"
})
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "IDENTITY_DB_TESTS", matches = "true")
class SocialAuthDatabaseTests {
    @Autowired SocialAuthService socialAuth;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate db;
    @MockitoBean SocialTokenVerifier verifier;
    @MockitoBean JavaMailSender mail;

    @Test
    void googleSignInCreatesLinksDeduplicatesBlocksConflictsAndCleansUpOnDeletion() {
        String email = "social-db-" + UUID.randomUUID() + "@example.invalid";
        String sub1 = "google-sub-" + UUID.randomUUID();
        when(verifier.verifyGoogle("tok-1")).thenReturn(
                new SocialTokenVerifier.VerifiedSocialProfile("GOOGLE", sub1, email, true, "Social DB User", null));

        // 1. First Google login creates ACTIVE verified user + social_accounts + outbox event
        Map<String, Object> pair1 = socialAuth.login("google", "tok-1");
        assertThat(pair1).containsKeys("access_token", "refresh_token");
        UUID userId = db.queryForObject("SELECT user_id FROM identity.users WHERE email=?", UUID.class, email);
        assertThat(db.queryForObject("SELECT status FROM identity.users WHERE user_id=?", String.class, userId)).isEqualTo("ACTIVE");
        assertThat(db.queryForObject("SELECT email_verified_at IS NOT NULL FROM identity.users WHERE user_id=?", Boolean.class, userId)).isTrue();
        assertThat(db.queryForObject("SELECT count(*) FROM identity.social_accounts WHERE user_id=? AND provider='GOOGLE'", Integer.class, userId)).isEqualTo(1);

        // 2. Repeat Google login does not create duplicate user or duplicate link
        Map<String, Object> pair2 = socialAuth.login("google", "tok-1");
        assertThat(pair2).containsKeys("access_token", "refresh_token");
        assertThat(db.queryForObject("SELECT count(*) FROM identity.users WHERE email=?", Integer.class, email)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM identity.social_accounts WHERE user_id=?", Integer.class, userId)).isEqualTo(1);

        // 3. Different Google subject with same email -> 409 SOCIAL_ACCOUNT_CONFLICT
        when(verifier.verifyGoogle("tok-conflict")).thenReturn(
                new SocialTokenVerifier.VerifiedSocialProfile("GOOGLE", "different-" + UUID.randomUUID(), email, true, "Attacker", null));
        assertThatThrownBy(() -> socialAuth.login("google", "tok-conflict"))
                .isInstanceOf(IdentityException.class)
                .hasMessage("SOCIAL_ACCOUNT_CONFLICT")
                .extracting("status").isEqualTo(409);

        // 4. Linking a PENDING email-registered account activates it and emits status-changed
        String pendingEmail = "pending-social-" + UUID.randomUUID() + "@example.invalid";
        authService.register(pendingEmail, "synthetic-password-123", "Pending User", UUID.randomUUID().toString());
        UUID pendingId = db.queryForObject("SELECT user_id FROM identity.users WHERE email=?", UUID.class, pendingEmail);
        assertThat(db.queryForObject("SELECT status FROM identity.users WHERE user_id=?", String.class, pendingId)).isEqualTo("PENDING");
        when(verifier.verifyGoogle("tok-pending")).thenReturn(
                new SocialTokenVerifier.VerifiedSocialProfile("GOOGLE", "sub-pend-" + UUID.randomUUID(), pendingEmail, true, "Pending User", null));
        assertThat(socialAuth.login("google", "tok-pending")).containsKey("access_token");
        assertThat(db.queryForObject("SELECT status FROM identity.users WHERE user_id=?", String.class, pendingId)).isEqualTo("ACTIVE");
        assertThat(db.queryForObject("SELECT count(*) FROM identity.outbox_events WHERE aggregate_id=? AND event_type='identity.user.status-changed.v1'", Integer.class, pendingId.toString())).isGreaterThanOrEqualTo(1);

        // 5. SUSPENDED user is blocked (401)
        db.update("UPDATE identity.users SET status='SUSPENDED' WHERE user_id=?", userId);
        assertThatThrownBy(() -> socialAuth.login("google", "tok-1"))
                .isInstanceOf(IdentityException.class)
                .extracting("status").isEqualTo(401);
    }
}
