package vn.smarttravel.community.contributions;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.community.infrastructure.events.service.EventService;
import vn.smarttravel.community.shared.web.ScopeInterceptor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

class ContributionOwnerScopeTests {

    private boolean invoke(Jwt jwt, String path) {
        var interceptor = new ScopeInterceptor(mock(EventService.class));
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
        try {
            var req = new MockHttpServletRequest("GET", path);
            return interceptor.preHandle(req, new MockHttpServletResponse(), new Object());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private Jwt token(Map<String, Object> claims) {
        var b = Jwt.withTokenValue("synthetic-jwt").header("alg", "RS256")
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(600))
                .subject(UUID.randomUUID().toString());
        claims.forEach(b::claim);
        return b.build();
    }

    @Test
    void allowsOnlyIdentityWorkloadTokenWithContributionReadScope() {
        String path = "/internal/v1/contributions/" + UUID.randomUUID() + "/owner";
        var valid = token(Map.of("roles", List.of("SERVICE"), "client_id", "identity", "scope", "community:contributions:read"));
        assertThat(invoke(valid, path)).isTrue();

        var userToken = token(Map.of("roles", List.of("USER"), "sid", UUID.randomUUID().toString(), "scope", "community:contributions:read"));
        assertThatThrownBy(() -> invoke(userToken, path))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(e -> ((ResponseStatusException) e).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);

        var wrongClient = token(Map.of("roles", List.of("SERVICE"), "client_id", "trip", "scope", "community:contributions:read"));
        assertThatThrownBy(() -> invoke(wrongClient, path))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(e -> ((ResponseStatusException) e).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);

        var wrongScope = token(Map.of("roles", List.of("SERVICE"), "client_id", "identity", "scope", "community:ratings:read"));
        assertThatThrownBy(() -> invoke(wrongScope, path))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(e -> ((ResponseStatusException) e).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
    }
}
