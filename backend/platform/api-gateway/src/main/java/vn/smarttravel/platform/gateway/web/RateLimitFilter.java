package vn.smarttravel.platform.gateway.web;

import java.time.Clock;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;
import vn.smarttravel.platform.gateway.config.GatewayRouteProperties;
import vn.smarttravel.platform.gateway.security.GatewayErrors;

/** Bounded in-memory IP token bucket placed after CORS so 429 exposes Retry-After. */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 15)
public class RateLimitFilter implements WebFilter {
    private static final Logger log = LoggerFactory.getLogger(RateLimitFilter.class);
    private static final long WINDOW_MILLIS = 60_000L;
    private static final long IDLE_EVICT_MILLIS = 120_000L;

    private final GatewayRouteProperties.RateLimit config;
    private final Clock clock;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public RateLimitFilter(GatewayRouteProperties properties) {
        this(properties.rateLimit(), Clock.systemUTC());
    }

    public RateLimitFilter(GatewayRouteProperties.RateLimit config, Clock clock) {
        this.config = config == null ? GatewayRouteProperties.RateLimit.defaults() : config;
        this.clock = clock == null ? Clock.systemUTC() : clock;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        if (!config.enabled()) return chain.filter(exchange);
        HttpMethod method = exchange.getRequest().getMethod();
        String path = exchange.getRequest().getPath().value();
        if (method == HttpMethod.OPTIONS || path.startsWith("/actuator")) {
            return chain.filter(exchange);
        }

        Group group = classify(method, path, exchange.getRequest().getHeaders().getContentType());
        String clientIp = String.valueOf(exchange.getAttributes().getOrDefault(ClientIpWebFilter.CLIENT_IP_ATTR, "unknown"));
        String key = group.name() + ":" + clientIp;
        long now = clock.millis();

        if (buckets.size() >= config.maxKeys() && !buckets.containsKey(key)) {
            evictIdle(now);
            if (buckets.size() >= config.maxKeys()) {
                return handleLimited(exchange, chain, group, clientIp, 60);
            }
        }

        int capacity = limitFor(group);
        Bucket bucket = buckets.computeIfAbsent(key, ignored -> new Bucket(capacity, now));
        long retryAfterSeconds = bucket.tryConsume(capacity, now);
        if (retryAfterSeconds > 0) {
            return handleLimited(exchange, chain, group, clientIp, retryAfterSeconds);
        }
        return chain.filter(exchange);
    }

    int bucketCount() {
        return buckets.size();
    }

    private Mono<Void> handleLimited(ServerWebExchange exchange, WebFilterChain chain, Group group, String clientIp, long retryAfterSeconds) {
        if (config.shadow()) {
            log.warn("rate_limit_shadow group={} retry_after_s={}", group.name(), retryAfterSeconds);
            return chain.filter(exchange);
        }
        exchange.getResponse().getHeaders().set("Retry-After", Long.toString(Math.max(1L, retryAfterSeconds)));
        return GatewayErrors.write(exchange, 429, "RATE_LIMITED", "Too many requests. Please try again later.");
    }

    private void evictIdle(long now) {
        Iterator<Map.Entry<String, Bucket>> it = buckets.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Bucket> entry = it.next();
            if (now - entry.getValue().lastAccessMillis >= IDLE_EVICT_MILLIS) {
                it.remove();
            }
        }
    }

    private int limitFor(Group group) {
        return switch (group) {
            case AUTH -> config.authPerMinute();
            case UPLOAD -> config.uploadPerMinute();
            case WRITE -> config.writePerMinute();
            case READ -> config.readPerMinute();
            case RECOMMENDATIONS -> config.recommendationsPerMinute();
        };
    }

    static Group classify(HttpMethod method, String path, MediaType contentType) {
        if (method == HttpMethod.POST
                && contentType != null
                && MediaType.MULTIPART_FORM_DATA.isCompatibleWith(contentType)
                && (path.equals("/api/catalog/api/v1/media")
                || path.equals("/api/catalog/api/v1/admin/media")
                || path.equals("/api/catalog/api/v1/places/contribute/upload")
                || path.equals("/api/identity/api/v1/auth/kyc-documents")
                || path.equals("/api/community/api/v1/review-media")
                || (path.startsWith("/api/community/api/v1/reviews/") && path.endsWith("/media")))) {
            return Group.UPLOAD;
        }
        if (path.startsWith("/api/identity/api/v1/auth/") && !path.equals("/api/identity/api/v1/auth/policy")) {
            return Group.AUTH;
        }
        if (path.startsWith("/api/intelligence/api/v1/recommendations")) {
            return Group.RECOMMENDATIONS;
        }
        if (method == HttpMethod.POST || method == HttpMethod.PUT || method == HttpMethod.PATCH || method == HttpMethod.DELETE) {
            return Group.WRITE;
        }
        return Group.READ;
    }

    enum Group { AUTH, UPLOAD, WRITE, READ, RECOMMENDATIONS }

    private static final class Bucket {
        private double tokens;
        private long lastRefillMillis;
        private volatile long lastAccessMillis;

        Bucket(int capacity, long nowMillis) {
            this.tokens = capacity;
            this.lastRefillMillis = nowMillis;
            this.lastAccessMillis = nowMillis;
        }

        synchronized long tryConsume(int capacity, long nowMillis) {
            long elapsed = Math.max(0L, nowMillis - lastRefillMillis);
            double refillRatePerMs = (double) capacity / WINDOW_MILLIS;
            tokens = Math.min(capacity, tokens + elapsed * refillRatePerMs);
            lastRefillMillis = nowMillis;
            lastAccessMillis = nowMillis;
            if (tokens >= 1.0) {
                tokens -= 1.0;
                return 0L;
            }
            double needed = 1.0 - tokens;
            return Math.max(1L, (long) Math.ceil(needed / (refillRatePerMs * 1000.0)));
        }
    }
}
