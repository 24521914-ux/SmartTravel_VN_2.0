package vn.smarttravel.identity.infrastructure.mail.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SmtpPolicyGuardTests {

    @Test
    void azureB1P02LocalProfileWithStrictFlagRejectsMissingOrLoopbackSmtpWithoutLeakingSecrets() {
        var env = new MockEnvironment().withProperty("spring.profiles.active", "p02-local");
        env.setActiveProfiles("p02-local");
        String secretMarker = "super-secret-app-password-9999";

        assertThatThrownBy(() -> new SmtpPolicyGuard(
                env, true, true,
                "127.0.0.1", 1025, "", secretMarker,
                false, false, false, "no-reply@smarttravel.invalid"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_HOST")
                .hasMessageContaining("MAIL_PORT")
                .hasMessageContaining("MAIL_AUTH")
                .hasMessageContaining("MAIL_TLS_REQUIRED")
                .hasMessageContaining("IDENTITY_MAIL_FROM")
                .hasMessageContaining("MAIL_USERNAME")
                .hasMessageNotContaining(secretMarker);

        assertThatThrownBy(() -> new SmtpPolicyGuard(
                env, true, true,
                "smtp.gmail.com", 587, "sender@gmail.com", "",
                true, true, true, "sender@gmail.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_PASSWORD");
    }

    @Test
    void azureB1P02LocalProfileWithStrictFlagAllowsCompleteGmailSmtpOrDisabledVerification() {
        var env = new MockEnvironment();
        env.setActiveProfiles("p02-local");

        assertThatCode(() -> new SmtpPolicyGuard(
                env, true, true,
                "smtp.gmail.com", 587, "sender@gmail.com", "abcdefghijklmnop",
                true, true, true, "sender@gmail.com"))
                .doesNotThrowAnyException();

        assertThatCode(() -> new SmtpPolicyGuard(
                env, false, true,
                "", 1025, "", "",
                false, false, false, "no-reply@smarttravel.invalid"))
                .doesNotThrowAnyException();
    }

    @Test
    void localMailpitProfileWithoutStrictFlagAllowsSandboxSmtp() {
        var env = new MockEnvironment();
        env.setActiveProfiles("p02-local");

        assertThatCode(() -> new SmtpPolicyGuard(
                env, true, false,
                "127.0.0.1", 1025, "", "",
                false, false, false, "no-reply@smarttravel.invalid"))
                .doesNotThrowAnyException();
    }

    @Test
    void productionProfileEnforcesStrictCheckEvenWithoutExplicitFlag() {
        var env = new MockEnvironment();
        env.setActiveProfiles("production");

        assertThatThrownBy(() -> new SmtpPolicyGuard(
                env, true, false,
                "127.0.0.1", 1025, "", "",
                false, false, false, "no-reply@smarttravel.invalid"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_HOST");
    }
}
