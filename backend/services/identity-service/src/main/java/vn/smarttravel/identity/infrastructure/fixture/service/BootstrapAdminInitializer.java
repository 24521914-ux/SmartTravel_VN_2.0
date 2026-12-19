package vn.smarttravel.identity.infrastructure.fixture.service;

import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.smarttravel.identity.infrastructure.fixture.repository.LocalIdentityFixtureRepository;

/**
 * Cloud-safe idempotent Bootstrap Admin initializer.
 * Promotes configured BOOTSTRAP_ADMIN_EMAIL account(s) to ADMIN on startup, or creates them if
 * BOOTSTRAP_ADMIN_PASSWORD (>= 12 chars) is also supplied and the email does not yet exist.
 */
@Component
public class BootstrapAdminInitializer implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(BootstrapAdminInitializer.class);

    private final LocalIdentityFixtureRepository repository;
    private final PasswordEncoder passwordEncoder;
    private final TransactionTemplate tx;
    private final String bootstrapEmails;
    private final String bootstrapPassword;

    public BootstrapAdminInitializer(
            LocalIdentityFixtureRepository repository,
            PasswordEncoder passwordEncoder,
            TransactionTemplate tx,
            @Value("${identity.bootstrap.admin-email:}") String bootstrapEmails,
            @Value("${identity.bootstrap.admin-password:}") String bootstrapPassword) {
        this.repository = repository;
        this.passwordEncoder = passwordEncoder;
        this.tx = tx;
        this.bootstrapEmails = bootstrapEmails == null ? "" : bootstrapEmails.trim();
        this.bootstrapPassword = bootstrapPassword == null ? "" : bootstrapPassword;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (bootstrapEmails.isBlank()) {
            return;
        }
        for (String raw : bootstrapEmails.split("[,;]")) {
            String email = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
            if (email.isBlank() || !email.contains("@")) {
                continue;
            }
            ensureBootstrapAdmin(email);
        }
    }

    public void ensureBootstrapAdmin(String canonicalEmail) {
        tx.executeWithoutResult(status -> {
            repository.lockBootstrapAdmin(canonicalEmail);
            var existing = repository.findBootstrapTarget(canonicalEmail);
            if (existing.isEmpty()) {
                if (bootstrapPassword.length() < 12 || bootstrapPassword.length() > 128) {
                    log.info("Bootstrap admin email '{}' not registered yet (waiting for user registration or BOOTSTRAP_ADMIN_PASSWORD >= 12 chars)", canonicalEmail);
                    return;
                }
                repository.createBootstrapAdmin(canonicalEmail, passwordEncoder.encode(bootstrapPassword));
                log.info("Created bootstrap ADMIN account for '{}'", canonicalEmail);
            } else {
                UUID userId = (UUID) existing.getFirst().get("user_id");
                String currentStatus = String.valueOf(existing.getFirst().get("status"));
                if (repository.promoteBootstrapAdmin(userId, currentStatus)) {
                    log.info("Granted ADMIN role to bootstrap account '{}'", canonicalEmail);
                }
            }
        });
    }
}
