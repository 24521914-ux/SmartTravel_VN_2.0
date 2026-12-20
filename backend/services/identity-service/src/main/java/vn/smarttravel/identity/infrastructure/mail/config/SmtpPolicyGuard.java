package vn.smarttravel.identity.infrastructure.mail.config;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import vn.smarttravel.identity.security.service.IssuerKeys;

/**
 * Fail-fast startup guard for SMTP configuration when email verification is enabled.
 * Uses an explicit flag (identity.mail.strict-smtp-check) in addition to non-local profile detection
 * because cloud deployments like Azure Plan B1 run with SPRING_PROFILES_ACTIVE=p02-local.
 * Never logs or exposes credential values.
 */
@Component
public class SmtpPolicyGuard {
    private static final Set<String> LOOPBACK_HOSTS = Set.of("localhost", "127.0.0.1", "::1", "0.0.0.0");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$");

    public SmtpPolicyGuard(
            Environment environment,
            @Value("${identity.email-verification.required:false}") boolean emailVerificationRequired,
            @Value("${identity.mail.strict-smtp-check:false}") boolean strictSmtpCheck,
            @Value("${spring.mail.host:}") String mailHost,
            @Value("${spring.mail.port:0}") int mailPort,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${spring.mail.password:}") String mailPassword,
            @Value("${spring.mail.properties.mail.smtp.auth:false}") boolean mailAuth,
            @Value("${spring.mail.properties.mail.smtp.starttls.required:false}") boolean starttlsRequired,
            @Value("${spring.mail.properties.mail.smtp.starttls.enable:false}") boolean starttlsEnable,
            @Value("${identity.mail.from:}") String mailFrom) {
        boolean enforce = strictSmtpCheck || !IssuerKeys.local(environment);
        if (!enforce || !emailVerificationRequired) {
            return;
        }
        List<String> violations = validate(
                mailHost, mailPort, mailUsername, mailPassword,
                mailAuth, starttlsRequired, starttlsEnable, mailFrom);
        if (!violations.isEmpty()) {
            throw new IllegalStateException(
                    "Strict SMTP configuration check failed while email verification is required: "
                            + String.join(", ", violations));
        }
    }

    public static List<String> validate(
            String mailHost,
            int mailPort,
            String mailUsername,
            String mailPassword,
            boolean mailAuth,
            boolean starttlsRequired,
            boolean starttlsEnable,
            String mailFrom) {
        List<String> violations = new ArrayList<>();
        String host = mailHost == null ? "" : mailHost.trim().toLowerCase(Locale.ROOT);
        if (host.isEmpty() || LOOPBACK_HOSTS.contains(host)) {
            violations.add("MAIL_HOST must be a non-loopback SMTP host");
        }
        if (mailPort < 1 || mailPort > 65535 || mailPort == 1025) {
            violations.add("MAIL_PORT must be a valid non-sandbox SMTP port (1..65535, not 1025)");
        }
        if (!mailAuth) {
            violations.add("MAIL_AUTH must be true");
        }
        if (!starttlsRequired || !starttlsEnable) {
            violations.add("MAIL_TLS_REQUIRED (starttls.required and starttls.enable) must be true");
        }
        String from = mailFrom == null ? "" : mailFrom.trim().toLowerCase(Locale.ROOT);
        if (!EMAIL_PATTERN.matcher(from).matches() || from.endsWith(".invalid")) {
            violations.add("IDENTITY_MAIL_FROM must be a valid non-.invalid email address");
        }
        if (mailUsername == null || mailUsername.trim().isEmpty()) {
            violations.add("MAIL_USERNAME must not be blank");
        }
        if (mailPassword == null || mailPassword.trim().isEmpty()) {
            violations.add("MAIL_PASSWORD must not be blank");
        }
        return violations;
    }
}
