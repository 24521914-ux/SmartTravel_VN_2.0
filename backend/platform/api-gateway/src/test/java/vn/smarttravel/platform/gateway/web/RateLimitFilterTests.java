package vn.smarttravel.platform.gateway.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import vn.smarttravel.platform.gateway.config.GatewayRouteProperties;
import static org.assertj.core.api.Assertions.assertThat;

class RateLimitFilterTests {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static final class MutableClock extends Clock {
        private final AtomicLong epochMillis;
        MutableClock(long startMillis) { this.epochMillis = new AtomicLong(startMillis); }
        void advanceMillis(long delta) { epochMillis.addAndGet(delta); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(epochMillis.get()); }
    }

    @Test
    void disabledFlagAllowsRequestsPastThreshold() {
        var cfg = new GatewayRouteProperties.RateLimit(false, false, 100, 2, 2, 2, 2, 2);
        var filter = new RateLimitFilter(cfg, new MutableClock(1_000_000L));
        for (int i = 0; i < 6; i++) {
            var exchange = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login"));
            exchange.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.1");
            AtomicBoolean passed = new AtomicBoolean(false);
            filter.filter(exchange, ex -> { passed.set(true); return ex.getResponse().setComplete(); }).block();
            assertThat(passed.get()).isTrue();
            assertThat(exchange.getResponse().getStatusCode()).isNull();
        }
    }

    @Test
    void enforcesPerIpBucketWithRetryAfterAndBoundedKeys() throws Exception {
        var clock = new MutableClock(1_000_000L);
        var cfg = new GatewayRouteProperties.RateLimit(true, false, 2, 2, 2, 2, 2, 2);
        var filter = new RateLimitFilter(cfg, clock);

        for (int i = 0; i < 2; i++) {
            var ok = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login"));
            ok.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.10");
            AtomicBoolean passed = new AtomicBoolean(false);
            filter.filter(ok, ex -> { passed.set(true); return ex.getResponse().setComplete(); }).block();
            assertThat(passed.get()).isTrue();
        }

        // 3rd request from IP A -> 429 RATE_LIMITED + Retry-After
        var limited = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login")
                .header("X-Correlation-Id", "rl-trace-1"));
        limited.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.10");
        filter.filter(limited, ex -> { throw new AssertionError("Should be rate limited"); }).block();
        assertThat(limited.getResponse().getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(limited.getResponse().getHeaders().getFirst("Retry-After")).isNotBlank();
        var body = JSON.readTree(limited.getResponse().getBodyAsString().block());
        assertThat(body.path("code").asText()).isEqualTo("RATE_LIMITED");
        assertThat(body.path("traceId").asText()).isEqualTo("rl-trace-1");
        assertThat(body.path("fieldErrors").isArray()).isTrue();

        // IP B still succeeds independently
        var ipB = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login"));
        ipB.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.20");
        AtomicBoolean bPassed = new AtomicBoolean(false);
        filter.filter(ipB, ex -> { bPassed.set(true); return ex.getResponse().setComplete(); }).block();
        assertThat(bPassed.get()).isTrue();

        // Max keys = 2 -> IP C rejected until idle eviction
        var ipC = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login"));
        ipC.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.30");
        filter.filter(ipC, ex -> { throw new AssertionError("Should respect maxKeys"); }).block();
        assertThat(ipC.getResponse().getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(filter.bucketCount()).isLessThanOrEqualTo(2);

        // After full window passes, IP A can call again
        clock.advanceMillis(61_000L);
        var recovered = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/login"));
        recovered.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.10");
        AtomicBoolean recPassed = new AtomicBoolean(false);
        filter.filter(recovered, ex -> { recPassed.set(true); return ex.getResponse().setComplete(); }).block();
        assertThat(recPassed.get()).isTrue();
    }

    @Test
    void shadowModeAndUploadClassificationWork() {
        var shadowCfg = new GatewayRouteProperties.RateLimit(true, true, 10, 1, 1, 1, 1, 1);
        var filter = new RateLimitFilter(shadowCfg, new MutableClock(1_000_000L));
        for (int i = 0; i < 3; i++) {
            var ex = MockServerWebExchange.from(MockServerHttpRequest.post("/api/identity/api/v1/auth/kyc-documents")
                    .contentType(MediaType.MULTIPART_FORM_DATA));
            ex.getAttributes().put(ClientIpWebFilter.CLIENT_IP_ATTR, "203.0.113.5");
            AtomicBoolean passed = new AtomicBoolean(false);
            filter.filter(ex, e -> { passed.set(true); return e.getResponse().setComplete(); }).block();
            assertThat(passed.get()).isTrue();
        }
        assertThat(RateLimitFilter.classify(
                org.springframework.http.HttpMethod.POST,
                "/api/identity/api/v1/auth/kyc-documents",
                MediaType.MULTIPART_FORM_DATA)).isEqualTo(RateLimitFilter.Group.UPLOAD);
    }
}
