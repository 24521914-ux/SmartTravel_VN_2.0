package vn.smarttravel.identity.notifications.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import vn.smarttravel.identity.security.service.IssuerKeys;
import vn.smarttravel.identity.shared.http.LimitedBodyHandler;

/**
 * Bounded internal lookup to Community for contribution notification recipients,
 * bound strictly to (contribution_id, command_id) and authenticated via IssuerKeys.workload().
 * Never called while holding a database transaction or row lock.
 */
@Component
public class CommunityContributionClient {
    public record ContributionOwner(UUID contributionId, UUID commandId, UUID userId, UUID approvedBy, String status) {}

    private static final int MAX_BODY_BYTES = 65_536;
    private static final long REFRESH_SKEW_SECONDS = 60;
    private static final long REQ_TIMEOUT_SECS = Long.parseLong(System.getenv().getOrDefault("INTERNAL_HTTP_TIMEOUT_SECONDS", "2"));

    private final String baseUrl;
    private final ObjectMapper json;
    private final IssuerKeys issuerKeys;
    private final HttpClient http;
    private final Duration requestTimeout;
    private volatile CachedToken cachedToken;

    private record CachedToken(String token, Instant expiresAt) {}

    public CommunityContributionClient(String baseUrl, ObjectMapper json, IssuerKeys issuerKeys, Duration requestTimeout) {
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim().replaceAll("/$", "");
        this.json = json;
        this.issuerKeys = issuerKeys;
        this.requestTimeout = requestTimeout;
        Duration connectTimeout = requestTimeout.compareTo(Duration.ofSeconds(5)) > 0
                ? Duration.ofSeconds(5) : requestTimeout;
        this.http = HttpClient.newBuilder()
                .connectTimeout(connectTimeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Autowired
    public CommunityContributionClient(
            @Value("${identity.community.base-url:}") String baseUrl,
            ObjectMapper json,
            IssuerKeys issuerKeys,
            Environment env) {
        this(baseUrl, json, issuerKeys, Duration.ofSeconds(Math.max(1L, REQ_TIMEOUT_SECS)));
        if (!this.baseUrl.isBlank()) {
            var uri = URI.create(this.baseUrl);
            if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
                    || (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme()))) {
                throw new IllegalStateException("Community origin must be a plain HTTP(S) endpoint");
            }
            if (!IssuerKeys.local(env)
                    && (!"https".equals(uri.getScheme())
                            || Set.of("localhost", "127.0.0.1", "::1", "0.0.0.0").contains(uri.getHost()))) {
                throw new IllegalStateException("Local Community configuration is forbidden outside test/local profiles");
            }
        }
    }

    private String workloadBearer() {
        CachedToken current = cachedToken;
        Instant now = Instant.now();
        if (current != null && now.plusSeconds(REFRESH_SKEW_SECONDS).isBefore(current.expiresAt())) {
            return current.token();
        }
        synchronized (this) {
            current = cachedToken;
            now = Instant.now();
            if (current != null && now.plusSeconds(REFRESH_SKEW_SECONDS).isBefore(current.expiresAt())) {
                return current.token();
            }
            String token = issuerKeys.workload("identity", "community", List.of("community:contributions:read"));
            cachedToken = new CachedToken(token, now.plusSeconds(IssuerKeys.ACCESS_TTL_SECONDS));
            return token;
        }
    }

    /**
     * Resolves contribution owner & reviewer for the exact (contributionId, commandId) pair.
     * - Returns Optional.of(owner) on 200 OK with valid matching IDs.
     * - Returns Optional.empty() ONLY on 410 GONE with code=CONTRIBUTION_ERASED_FOR_DELETION.
     * - Throws IllegalStateException on 404 (unverified/endpoint not rolled out), 409 (command mismatch),
     *   401/403, 5xx, timeout, or malformed/oversized response so the message retries -> DLQ without claiming inbox.
     */
    public Optional<ContributionOwner> lookup(UUID contributionId, UUID commandId) {
        if (baseUrl.isBlank()) {
            throw new IllegalStateException("Community lookup URL is not configured");
        }
        String url = baseUrl + "/internal/v1/contributions/" + contributionId
                + "/owner?command_id=" + URLEncoder.encode(commandId.toString(), StandardCharsets.UTF_8);
        var request = HttpRequest.newBuilder(URI.create(url))
                .header("Authorization", "Bearer " + workloadBearer())
                .header("Accept", "application/json")
                .timeout(requestTimeout)
                .GET()
                .build();
        HttpResponse<byte[]> response;
        try {
            response = http.send(request, new LimitedBodyHandler(MAX_BODY_BYTES, requestTimeout));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Community contribution lookup interrupted");
        } catch (Exception e) {
            throw new IllegalStateException("Community contribution lookup failed");
        }

        int status = response.statusCode();
        if (status == 410) {
            try {
                JsonNode err = json.readTree(response.body());
                if ("CONTRIBUTION_ERASED_FOR_DELETION".equals(err.path("code").asText(""))) {
                    return Optional.empty();
                }
            } catch (Exception ignored) {
                // fall through to reconciliation error
            }
            throw new IllegalStateException("Unverified 410 response from Community contribution lookup");
        }
        if (status != 200) {
            throw new IllegalStateException("Community contribution lookup returned HTTP " + status);
        }
        JsonNode body;
        try {
            body = json.readTree(response.body());
        } catch (Exception e) {
            throw new IllegalStateException("Malformed JSON from Community contribution lookup");
        }
        if (!body.isObject()) {
            throw new IllegalStateException("Unexpected Community contribution lookup payload");
        }
        UUID respContribution = parseRequiredUuid(body, "contribution_id");
        UUID respCommand = parseRequiredUuid(body, "command_id");
        UUID userId = parseRequiredUuid(body, "user_id");
        UUID approvedBy = parseOptionalUuid(body, "approved_by");
        if (!contributionId.equals(respContribution) || !commandId.equals(respCommand)) {
            throw new IllegalStateException("Community contribution lookup ID/command mismatch");
        }
        String contributionStatus = body.path("status").asText("");
        return Optional.of(new ContributionOwner(respContribution, respCommand, userId, approvedBy, contributionStatus));
    }

    private static UUID parseRequiredUuid(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || !value.isTextual() || value.asText().isBlank()) {
            throw new IllegalStateException("Missing required UUID field: " + field);
        }
        try {
            return UUID.fromString(value.asText().trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("Invalid UUID field: " + field);
        }
    }

    private static UUID parseOptionalUuid(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull() || value.asText().isBlank()) {
            return null;
        }
        if (!value.isTextual()) {
            throw new IllegalStateException("Invalid optional UUID field: " + field);
        }
        try {
            return UUID.fromString(value.asText().trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("Invalid UUID field: " + field);
        }
    }
}
