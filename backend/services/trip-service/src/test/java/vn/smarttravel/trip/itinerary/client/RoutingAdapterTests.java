package vn.smarttravel.trip.itinerary.client;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import vn.smarttravel.trip.itinerary.repository.TripStore;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static vn.smarttravel.trip.shared.web.ApiValues.map;

class RoutingAdapterTests {
    private static final String SECRET_KEY = "SUPER-SECRET-GEOAPIFY-KEY-DO-NOT-LEAK";
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final AtomicInteger CALLS = new AtomicInteger();
    private static final AtomicReference<String> LAST_QUERY = new AtomicReference<>("");
    private static volatile int STATUS = 200;
    private static volatile String BODY = "{}";
    private static volatile long DELAY_MS = 0;
    private static final HttpServer SERVER = startServer();

    private static HttpServer startServer() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/v1/routing", exchange -> {
                try {
                    CALLS.incrementAndGet();
                    LAST_QUERY.set(exchange.getRequestURI().getRawQuery());
                    if (DELAY_MS > 0) {
                        try {
                            Thread.sleep(DELAY_MS);
                        } catch (InterruptedException interrupted) {
                            Thread.currentThread().interrupt();
                        }
                    }
                    byte[] bytes = BODY.getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().set("Content-Type", "application/json");
                    exchange.sendResponseHeaders(STATUS, bytes.length);
                    exchange.getResponseBody().write(bytes);
                } finally {
                    exchange.close();
                }
            });
            server.start();
            return server;
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @AfterAll
    static void stopServer() {
        SERVER.stop(0);
    }

    @BeforeEach
    void reset() {
        CALLS.set(0);
        LAST_QUERY.set("");
        STATUS = 200;
        BODY = "{}";
        DELAY_MS = 0;
    }

    private static final class InMemoryTripStore extends TripStore {
        final Map<String, String> cache = new HashMap<>();
        int usedQuota = 0;
        int lastConsumedAmount = 0;
        String lastCachedProvider = null;
        int lastCachedTtl = 0;

        InMemoryTripStore() {
            super(null, JSON);
        }

        @Override
        public List<Map<String, Object>> queryForList(String sql, Object... args) {
            String key = args[0].toString();
            return cache.containsKey(key) ? List.of(map("route_payload", cache.get(key))) : List.of();
        }

        @Override
        public int update(String sql, Object... args) {
            String key = args[0].toString();
            lastCachedProvider = args[1].toString();
            cache.put(key, args[5].toString());
            lastCachedTtl = ((Number) args[6]).intValue();
            return 1;
        }

        @Override
        public Optional<Integer> consumeDailyQuota(String scope, String actorKey, int amount, int limit) {
            if (amount <= 0 || usedQuota + amount > limit) return Optional.empty();
            usedQuota += amount;
            lastConsumedAmount = amount;
            return Optional.of(usedQuota);
        }

        @Override
        public int currentDailyQuota(String scope, String actorKey) {
            return usedQuota;
        }
    }

    private RoutingAdapter adapter(InMemoryTripStore store, int limit) {
        String url = "http://127.0.0.1:" + SERVER.getAddress().getPort() + "/v1/routing";
        return new RoutingAdapter(store, "http://127.0.0.1:1/unused", "geoapify", SECRET_KEY, url, 15, limit, 1000);
    }

    @Test
    void parsesGeoapifyLineStringMapsMotorbikeAndCachesWithTtl() throws Exception {
        var store = new InMemoryTripStore();
        BODY = JSON.writeValueAsString(map(
            "type", "FeatureCollection",
            "features", List.of(map(
                "type", "Feature",
                "properties", map("distance", 1523.6, "time", 214.4),
                "geometry", map("type", "LineString", "coordinates", List.of(List.of(106.66, 10.76), List.of(106.68, 10.77)))
            ))
        ));
        var result = adapter(store, 2800).estimate(
            map("latitude", 10.76, "longitude", 106.66),
            map("latitude", 10.77, "longitude", 106.68),
            "MOTORBIKE"
        );
        assertThat(LAST_QUERY.get()).contains("mode=motorcycle").contains("waypoints=").contains("apiKey=");
        assertThat(result).containsEntry("distance_m", 1524L).containsEntry("duration_seconds", 214L)
            .containsEntry("fallback", false).containsEntry("provider", "GEOAPIFY");
        assertThat(RoutingAdapter.validGeometry(result.get("geometry"))).isTrue();
        assertThat(store.lastCachedProvider).isEqualTo("GEOAPIFY");
        assertThat(store.lastCachedTtl).isEqualTo(15);
        assertThat(store.lastConsumedAmount).isEqualTo(1);
    }

    @Test
    @SuppressWarnings("unchecked")
    void flattensMultiLineStringAndDecimatesOver10000PointsKeepingEndpoints() {
        var multi = map(
            "type", "MultiLineString",
            "coordinates", List.of(
                List.of(List.of(106.60, 10.70), List.of(106.65, 10.75)),
                List.of(List.of(106.65, 10.75), List.of(106.70, 10.80))
            )
        );
        var flattened = RoutingAdapter.flattenGeoapifyGeometry(multi);
        assertThat(flattened).isNotNull();
        assertThat(flattened.get("type")).isEqualTo("LineString");
        assertThat((List<List<Double>>) flattened.get("coordinates"))
            .containsExactly(List.of(106.60, 10.70), List.of(106.65, 10.75), List.of(106.70, 10.80));

        List<List<Double>> huge = new ArrayList<>();
        for (int i = 0; i < 12_500; i++) {
            huge.add(List.of(106.0 + i * 0.0001, 10.0 + i * 0.0001));
        }
        var decimated = RoutingAdapter.flattenGeoapifyGeometry(map("type", "LineString", "coordinates", huge));
        assertThat(decimated).isNotNull();
        var pts = (List<List<Double>>) decimated.get("coordinates");
        assertThat(pts).hasSize(10_000);
        assertThat(pts.getFirst()).isEqualTo(huge.getFirst());
        assertThat(pts.getLast()).isEqualTo(huge.getLast());
        assertThat(RoutingAdapter.validGeometry(decimated)).isTrue();
    }

    @Test
    void computesCreditsForLongDistanceAndSkipsHttpWhenQuotaExhausted() {
        assertThat(RoutingAdapter.geoapifyCredits(500.0)).isEqualTo(1);
        assertThat(RoutingAdapter.geoapifyCredits(501.0)).isEqualTo(2);
        assertThat(RoutingAdapter.geoapifyCredits(1000.0)).isEqualTo(3);

        var store = new InMemoryTripStore();
        store.usedQuota = 2800;
        var fallback = adapter(store, 2800).estimate(
            map("latitude", 10.76, "longitude", 106.66),
            map("latitude", 21.02, "longitude", 105.85),
            "DRIVE"
        );
        assertThat(CALLS.get()).isZero();
        assertThat(fallback).containsEntry("fallback", true).containsEntry("duration_seconds", null)
            .containsEntry("provider", "STRAIGHT_LINE");
        assertThat(store.cache).isEmpty();
    }

    @Test
    void handlesTimeout429MalformedJsonWithoutCachingOrLeakingApiKey() {
        Logger logger = (Logger) LoggerFactory.getLogger(RoutingAdapter.class);
        var appender = new ListAppender<ILoggingEvent>();
        appender.start();
        logger.addAppender(appender);
        try {
            var store = new InMemoryTripStore();
            var client = adapter(store, 2800);

            DELAY_MS = 2800;
            long started = System.nanoTime();
            var timedOut = client.estimate(map("latitude", 10.7, "longitude", 106.6), map("latitude", 10.8, "longitude", 106.7), "DRIVE");
            assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(3));
            assertThat(timedOut).containsEntry("fallback", true).containsEntry("duration_seconds", null);

            DELAY_MS = 0;
            STATUS = 429;
            BODY = "{\"message\":\"rate limited\"}";
            assertThat(client.estimate(map("latitude", 10.7, "longitude", 106.6), map("latitude", 10.8, "longitude", 106.7), "WALK"))
                .containsEntry("fallback", true);

            STATUS = 200;
            BODY = "{not-valid-json";
            assertThat(client.estimate(map("latitude", 10.7, "longitude", 106.6), map("latitude", 10.8, "longitude", 106.7), "BICYCLE"))
                .containsEntry("fallback", true);

            assertThat(store.cache).isEmpty();
            for (ILoggingEvent event : appender.list) {
                assertThat(event.getFormattedMessage()).doesNotContain(SECRET_KEY);
            }
        } finally {
            logger.detachAppender(appender);
        }
    }
}
