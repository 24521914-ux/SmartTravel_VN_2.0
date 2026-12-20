package vn.smarttravel.identity.notifications.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import vn.smarttravel.identity.security.service.IssuerKeys;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CommunityContributionClientTests {
    private final ObjectMapper json = new ObjectMapper();
    private HttpServer server;
    private IssuerKeys issuerKeys;
    private final AtomicInteger statusToReturn = new AtomicInteger(200);
    private final AtomicReference<String> bodyToReturn = new AtomicReference<>("{}");
    private final AtomicReference<String> lastAuthHeader = new AtomicReference<>();
    private final AtomicReference<String> lastQuery = new AtomicReference<>();

    @BeforeEach
    void setUp() throws Exception {
        var env = new MockEnvironment();
        env.setActiveProfiles("test");
        var ctor = IssuerKeys.class.getDeclaredConstructor(
                org.springframework.core.env.Environment.class, String.class, String.class, String.class, String.class);
        ctor.setAccessible(true);
        issuerKeys = ctor.newInstance(env, "", "", "http://identity-test", "identity,catalog,community");

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/v1/contributions/", exchange -> {
            lastAuthHeader.set(exchange.getRequestHeaders().getFirst("Authorization"));
            lastQuery.set(exchange.getRequestURI().getQuery());
            byte[] bytes = bodyToReturn.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(statusToReturn.get(), bytes.length);
            try (var os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
    }

    @AfterEach
    void tearDown() {
        if (server != null) server.stop(0);
    }

    private CommunityContributionClient client() {
        return new CommunityContributionClient(
                "http://127.0.0.1:" + server.getAddress().getPort(), json, issuerKeys, Duration.ofSeconds(2));
    }

    @Test
    void sendsIssuerKeysWorkloadJwtWithExpectedClaimsAndParsesValidResponse() throws Exception {
        UUID contribId = UUID.randomUUID();
        UUID commandId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID reviewerId = UUID.randomUUID();
        bodyToReturn.set(json.writeValueAsString(Map.of(
                "contribution_id", contribId,
                "command_id", commandId,
                "user_id", userId,
                "approved_by", reviewerId,
                "status", "APPLYING",
                "command_matched", true)));

        var owner = client().lookup(contribId, commandId);
        assertThat(owner).isPresent();
        assertThat(owner.get().userId()).isEqualTo(userId);
        assertThat(owner.get().approvedBy()).isEqualTo(reviewerId);
        assertThat(lastQuery.get()).isEqualTo("command_id=" + commandId);

        assertThat(lastAuthHeader.get()).startsWith("Bearer ");
        var jwt = SignedJWT.parse(lastAuthHeader.get().substring("Bearer ".length()));
        var claims = jwt.getJWTClaimsSet();
        assertThat(claims.getAudience()).containsExactly("community");
        assertThat(claims.getStringClaim("client_id")).isEqualTo("identity");
        assertThat(claims.getStringListClaim("roles")).containsExactly("SERVICE");
        assertThat(claims.getStringClaim("scope")).isEqualTo("community:contributions:read");
        assertThat(claims.getClaim("sid")).isNull();
        long ttlSeconds = (claims.getExpirationTime().getTime() - claims.getIssueTime().getTime()) / 1000L;
        assertThat(ttlSeconds).isEqualTo(IssuerKeys.ACCESS_TTL_SECONDS);
    }

    @Test
    void treatsBare404And409And503AndMismatchedIdsAsErrorsNotSilentSuccess() throws Exception {
        UUID contribId = UUID.randomUUID();
        UUID commandId = UUID.randomUUID();

        statusToReturn.set(404);
        bodyToReturn.set("{\"code\":\"NOT_FOUND\"}");
        assertThatThrownBy(() -> client().lookup(contribId, commandId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("404");

        statusToReturn.set(409);
        bodyToReturn.set("{\"code\":\"CONTRIBUTION_COMMAND_MISMATCH\"}");
        assertThatThrownBy(() -> client().lookup(contribId, commandId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("409");

        statusToReturn.set(503);
        bodyToReturn.set("{\"code\":\"UNAVAILABLE\"}");
        assertThatThrownBy(() -> client().lookup(contribId, commandId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("503");

        statusToReturn.set(200);
        bodyToReturn.set(json.writeValueAsString(Map.of(
                "contribution_id", contribId,
                "command_id", UUID.randomUUID(),
                "user_id", UUID.randomUUID())));
        assertThatThrownBy(() -> client().lookup(contribId, commandId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("mismatch");
    }

    @Test
    void returnsEmptyOnlyOnVerified410ErasedForDeletion() {
        UUID contribId = UUID.randomUUID();
        UUID commandId = UUID.randomUUID();
        statusToReturn.set(410);
        bodyToReturn.set("{\"code\":\"CONTRIBUTION_ERASED_FOR_DELETION\"}");
        assertThat(client().lookup(contribId, commandId)).isEmpty();
    }
}
