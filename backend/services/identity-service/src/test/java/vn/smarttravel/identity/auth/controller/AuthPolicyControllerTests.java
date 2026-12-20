package vn.smarttravel.identity.auth.controller;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.smarttravel.identity.auth.service.AuthRateLimit;
import vn.smarttravel.identity.auth.service.AuthService;
import vn.smarttravel.identity.auth.service.SocialAuthService;
import vn.smarttravel.identity.shared.web.IdentityErrorAdvice;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AuthPolicyControllerTests {

    @Test
    void policyEndpointReturnsRuntimeFlagsAndPublicProvidersWithoutSecrets() throws Exception {
        var authService = mock(AuthService.class);
        when(authService.isEmailVerificationRequired()).thenReturn(true);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new AuthController(
                authService,
                mock(SocialAuthService.class),
                mock(AuthRateLimit.class),
                "12345.apps.googleusercontent.com",
                ""))
                .setControllerAdvice(new IdentityErrorAdvice())
                .build();

        mvc.perform(get("/api/v1/auth/policy"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.email_verification_required").value(true))
                .andExpect(jsonPath("$.verification_mode").value("EMAIL_CODE"))
                .andExpect(jsonPath("$.resend_cooldown_seconds").value(60))
                .andExpect(jsonPath("$.mfa_supported").value(false))
                .andExpect(jsonPath("$.social_providers.google.enabled").value(true))
                .andExpect(jsonPath("$.social_providers.google.client_id").value("12345.apps.googleusercontent.com"))
                .andExpect(jsonPath("$.social_providers.facebook.enabled").value(false))
                .andExpect(jsonPath("$.social_providers.facebook.app_id").value(nullValue()))
                .andExpect(content().string(not(containsString("password"))))
                .andExpect(content().string(not(containsString("secret"))));
    }

    @Test
    void registerExposesVerificationHeaderAndPreservesFrozen202Body() throws Exception {
        var authService = mock(AuthService.class);
        UUID reqId = UUID.randomUUID();
        when(authService.register(any(), eq("idem-1"))).thenReturn(Map.of(
                "request_id", reqId.toString(),
                "status", "ACCEPTED",
                "version", 1));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new AuthController(
                authService, mock(SocialAuthService.class), mock(AuthRateLimit.class), "", ""))
                .setControllerAdvice(new IdentityErrorAdvice())
                .build();

        String payload = """
                {"email":"user@example.invalid","password":"synthetic-password-123","display_name":"Test User"}
                """;

        when(authService.isEmailVerificationRequired()).thenReturn(true);
        mvc.perform(post("/api/v1/auth/register")
                        .header("Idempotency-Key", "idem-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isAccepted())
                .andExpect(header().string("X-Email-Verification-Required", "true"))
                .andExpect(jsonPath("$.request_id").value(reqId.toString()))
                .andExpect(jsonPath("$.status").value("ACCEPTED"))
                .andExpect(jsonPath("$.version").value(1));

        when(authService.isEmailVerificationRequired()).thenReturn(false);
        mvc.perform(post("/api/v1/auth/register")
                        .header("Idempotency-Key", "idem-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isAccepted())
                .andExpect(header().string("X-Email-Verification-Required", "false"))
                .andExpect(jsonPath("$.status").value("ACCEPTED"));
    }
}
