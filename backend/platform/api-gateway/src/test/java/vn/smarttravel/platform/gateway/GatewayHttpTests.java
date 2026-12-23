package vn.smarttravel.platform.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@org.springframework.test.context.ActiveProfiles("test")
@TestPropertySource(properties = {
        "security.jwt.jwk-set-uri=http://127.0.0.1:1/jwks",
        "smarttravel.gateway.limits.max-body-bytes=8",
        "smarttravel.gateway.services.catalog.uri=http://127.0.0.1:1",
        "smarttravel.gateway.cors.allowed-origins=http://localhost:5173"
})
class GatewayHttpTests {
    @Autowired WebTestClient client;

    @Test
    void deferredAiIsRejectedBeforeAuthenticationOrUpstreamAccess() {
        client.post().uri("/api/intelligence/api/v1/recommendations")
                .header("X-Correlation-Id", "ai-deferred-test")
                .bodyValue("{}")
                .exchange().expectStatus().isEqualTo(503)
                .expectBody().jsonPath("$.code").isEqualTo("FEATURE_DEFERRED")
                .jsonPath("$.traceId").isEqualTo("ai-deferred-test");
        client.get().uri("/api/intelligence/api/v1/admin/models")
                .header("Authorization", "Bearer malformed")
                .exchange().expectStatus().isEqualTo(503)
                .expectBody().jsonPath("$.code").isEqualTo("FEATURE_DEFERRED");
    }

    @Test
    void healthIsPublic() {
        client.get().uri("/actuator/health").exchange().expectStatus().isOk();
    }

    @Test
    void apiRequiresJwtAndUsesContractErrorShape() {
        client.get().uri("/api/catalog/places")
                .header("X-Correlation-Id", "trace-test")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals("X-Correlation-Id", "trace-test")
                .expectBody().jsonPath("$.code").isEqualTo("UNAUTHORIZED")
                .jsonPath("$.traceId").isEqualTo("trace-test")
                .jsonPath("$.fieldErrors").isArray();
    }

    @Test
    void rejectsOversizedRequestsBeforeUpstream() {
        client.post().uri("/api/catalog/places")
                .header("Content-Length", "9")
                .bodyValue("123456789")
                .exchange()
                .expectStatus().isEqualTo(413)
                .expectBody().jsonPath("$.code").isEqualTo("REQUEST_TOO_LARGE");
    }

    @Test
    void corsIsAllowlisted() {
        client.options().uri("/api/catalog/places")
                .header("Origin", "http://localhost:5173")
                .header("Access-Control-Request-Method", "GET")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("Access-Control-Allow-Origin", "http://localhost:5173");
    }

    @Test
    void authPolicyEndpointIsPublicAndCorsExposesVerificationHeader() {
        client.get().uri("/api/identity/api/v1/auth/policy")
                .exchange()
                .expectStatus().value(status -> org.assertj.core.api.Assertions.assertThat(status)
                        .isNotIn(401, 403));
        client.options().uri("/api/identity/api/v1/auth/register")
                .header("Origin", "http://localhost:5173")
                .header("Access-Control-Request-Method", "POST")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("Access-Control-Allow-Origin", "http://localhost:5173");
        client.get().uri("/api/identity/api/v1/auth/policy")
                .header("Origin", "http://localhost:5173")
                .exchange()
                .expectHeader().value("Access-Control-Expose-Headers",
                        val -> org.assertj.core.api.Assertions.assertThat(val).contains("Retry-After"));
    }

    @Test
    void socialAuthEndpointsArePublicAtGateway() {
        for (String path : java.util.List.of(
                "/api/identity/api/v1/auth/social",
                "/api/identity/api/v1/auth/social/google",
                "/api/identity/api/v1/auth/social/facebook")) {
            client.post().uri(path)
                    .bodyValue("{}")
                    .exchange()
                    .expectStatus().value(status -> org.assertj.core.api.Assertions.assertThat(status)
                            .isNotIn(401, 403));
        }
    }
}
