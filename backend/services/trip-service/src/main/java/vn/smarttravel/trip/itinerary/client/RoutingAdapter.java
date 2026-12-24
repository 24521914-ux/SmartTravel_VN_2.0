package vn.smarttravel.trip.itinerary.client;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import vn.smarttravel.trip.itinerary.repository.TripStore;
import vn.smarttravel.trip.itinerary.service.TripService;
import vn.smarttravel.trip.shared.http.LimitedBodyHandler;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static vn.smarttravel.trip.itinerary.repository.SqlStatements.INSERT_ROUTE_ESTIMATES_2;
import static vn.smarttravel.trip.itinerary.repository.SqlStatements.SELECT_ROUTE_ESTIMATES_1;
import static vn.smarttravel.trip.shared.web.ApiValues.map;
import static vn.smarttravel.trip.shared.web.ApiValues.require;

@Component
public class RoutingAdapter {
    private static final Logger log = LoggerFactory.getLogger(RoutingAdapter.class);
    public static final String GLOBAL_QUOTA_SCOPE = "geoapify_global_credits";
    public static final String GLOBAL_QUOTA_ACTOR = "ALL";
    private static final int MAX_HTTP_BYTES = 262_144;
    private static final int MAX_GEOAPIFY_BYTES = 1_048_576;
    private static final int MAX_GEOMETRY_POINTS = 10_000;
    private static final Map<String, String> GEOAPIFY_MODES = Map.of(
        "DRIVE", "drive",
        "MOTORBIKE", "motorcycle",
        "BICYCLE", "bicycle",
        "WALK", "walk"
    );
    private static final Set<String> SUPPORTED_MODES = GEOAPIFY_MODES.keySet();

    private final TripStore s;
    private final String url;
    private final String provider;
    private final String geoapifyApiKey;
    private final String geoapifyUrl;
    private final int cacheTtlMinutes;
    private final int dailyCreditLimit;
    private final int reservedRoutingCredits;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build();

    public RoutingAdapter(TripStore s, String url) {
        this(s, url, "http", "", "https://api.geoapify.com/v1/routing", 15, 2800, 1000);
    }

    @Autowired
    public RoutingAdapter(
        TripStore s,
        @Value("${trip.routing.url:http://127.0.0.1:8304/route}") String url,
        @Value("${trip.routing.provider:http}") String provider,
        @Value("${trip.routing.geoapify-api-key:}") String geoapifyApiKey,
        @Value("${trip.routing.geoapify-url:https://api.geoapify.com/v1/routing}") String geoapifyUrl,
        @Value("${trip.routing.cache-ttl-minutes:15}") int cacheTtlMinutes,
        @Value("${trip.routing.daily-credit-limit:2800}") int dailyCreditLimit,
        @Value("${trip.routing.reserved-routing-credits:1000}") int reservedRoutingCredits
    ) {
        this.s = s;
        this.url = url;
        this.provider = provider == null ? "http" : provider.trim().toLowerCase(Locale.ROOT);
        this.geoapifyApiKey = geoapifyApiKey == null ? "" : geoapifyApiKey.trim();
        this.geoapifyUrl = geoapifyUrl == null ? "https://api.geoapify.com/v1/routing" : geoapifyUrl.trim();
        this.cacheTtlMinutes = Math.max(1, cacheTtlMinutes);
        this.dailyCreditLimit = Math.max(0, dailyCreditLimit);
        this.reservedRoutingCredits = Math.max(0, reservedRoutingCredits);
    }

    public boolean isGeoapifyActive() {
        return "geoapify".equals(provider) && !geoapifyApiKey.isBlank();
    }

    public int getReservedRoutingCredits() {
        return reservedRoutingCredits;
    }

    public int remainingGlobalCredits() {
        int used = s.currentDailyQuota(GLOBAL_QUOTA_SCOPE, GLOBAL_QUOTA_ACTOR);
        return Math.max(0, dailyCreditLimit - used);
    }

    @Transactional(propagation = Propagation.NEVER)
    public Map<String, Object> estimate(Map<String, Object> from, Map<String, Object> to, String mode) {
        String normalizedMode = mode == null ? "" : mode.trim().toUpperCase(Locale.ROOT);
        if (!SUPPORTED_MODES.contains(normalizedMode)) {
            return straightLineFallback(from, to);
        }
        String cacheProvider = "geoapify".equals(provider) ? "GEOAPIFY" : "HTTP";
        var cacheInput = map(
            "from_latitude", from.get("latitude"),
            "from_longitude", from.get("longitude"),
            "to_latitude", to.get("latitude"),
            "to_longitude", to.get("longitude"),
            "mode", normalizedMode,
            "provider", cacheProvider
        );
        String key = TripService.hash(s.encode(cacheInput));
        var rows = s.queryForList(SELECT_ROUTE_ESTIMATES_1, key);
        if (!rows.isEmpty()) {
            var cached = s.decode(rows.getFirst().get("route_payload"));
            if (!validGeometry(cached.get("geometry"))) cached.remove("geometry");
            return cached;
        }
        if ("geoapify".equals(provider)) {
            return estimateViaGeoapify(from, to, normalizedMode, key);
        }
        return estimateViaHttpStub(from, to, normalizedMode, key);
    }

    private Map<String, Object> estimateViaGeoapify(Map<String, Object> from, Map<String, Object> to, String mode, String key) {
        if (geoapifyApiKey.isBlank()) {
            return straightLineFallback(from, to);
        }
        String geoMode = GEOAPIFY_MODES.get(mode);
        double haversineKm = haversineMeters(from, to) / 1000.0;
        int credits = geoapifyCredits(haversineKm);
        if (s.consumeDailyQuota(GLOBAL_QUOTA_SCOPE, GLOBAL_QUOTA_ACTOR, credits, dailyCreditLimit).isEmpty()) {
            return straightLineFallback(from, to);
        }
        try {
            String waypoints = URLEncoder.encode(
                from.get("latitude") + "," + from.get("longitude") + "|" + to.get("latitude") + "," + to.get("longitude"),
                StandardCharsets.UTF_8
            );
            String encodedKey = URLEncoder.encode(geoapifyApiKey, StandardCharsets.UTF_8);
            String separator = geoapifyUrl.contains("?") ? "&" : "?";
            URI uri = URI.create(geoapifyUrl + separator + "waypoints=" + waypoints + "&mode=" + geoMode + "&apiKey=" + encodedKey);
            var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(2)).GET().build();
            var response = http.send(request, new LimitedBodyHandler(MAX_GEOAPIFY_BYTES));
            if (response.statusCode() != 200 || response.body().length >= MAX_GEOAPIFY_BYTES) {
                return straightLineFallback(from, to);
            }
            var parsed = s.decode(new String(response.body(), StandardCharsets.UTF_8));
            if (!(parsed.get("features") instanceof List<?> features) || features.isEmpty() || !(features.getFirst() instanceof Map<?, ?> feature)) {
                return straightLineFallback(from, to);
            }
            if (!(feature.get("properties") instanceof Map<?, ?> props)) {
                return straightLineFallback(from, to);
            }
            Long distanceM = nonNegativeRoundedLong(props.get("distance"));
            Long durationSec = nonNegativeRoundedLong(props.get("time"));
            if (distanceM == null || durationSec == null) {
                return straightLineFallback(from, to);
            }
            Map<String, Object> result = map(
                "distance_m", distanceM,
                "duration_seconds", durationSec,
                "fallback", false,
                "provider", "GEOAPIFY"
            );
            Map<String, Object> geometry = flattenGeoapifyGeometry(feature.get("geometry"));
            if (geometry != null && validGeometry(geometry)) {
                result.put("geometry", geometry);
            }
            s.update(INSERT_ROUTE_ESTIMATES_2, key, "GEOAPIFY", mode, distanceM, durationSec, s.encode(result), cacheTtlMinutes);
            return result;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            log.warn("Geoapify routing interrupted");
            return straightLineFallback(from, to);
        } catch (Exception failure) {
            // Never log URI, message or cause that could carry the API key.
            log.warn("Geoapify routing failed ({})", failure.getClass().getSimpleName());
            return straightLineFallback(from, to);
        }
    }

    private Map<String, Object> estimateViaHttpStub(Map<String, Object> from, Map<String, Object> to, String mode, String key) {
        var input = map(
            "from_latitude", from.get("latitude"),
            "from_longitude", from.get("longitude"),
            "to_latitude", to.get("latitude"),
            "to_longitude", to.get("longitude"),
            "mode", mode
        );
        try {
            var request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(2))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(s.encode(input)))
                .build();
            var response = http.send(request, new LimitedBodyHandler(MAX_HTTP_BYTES));
            require(response.statusCode() == 200 && response.body().length < MAX_HTTP_BYTES, 503, "ROUTING_UNAVAILABLE");
            var result = s.decode(new String(response.body(), StandardCharsets.UTF_8));
            Long distanceM = nonNegativeRoundedLong(result.get("distance_m"));
            Long durationSec = nonNegativeRoundedLong(result.get("duration_seconds"));
            require(distanceM != null && durationSec != null, 503, "ROUTING_INVALID_RESPONSE");
            if (!validGeometry(result.get("geometry"))) result.remove("geometry");
            result.put("fallback", false);
            result.put("provider", "HTTP");
            s.update(INSERT_ROUTE_ESTIMATES_2, key, "HTTP", mode, distanceM, durationSec, s.encode(result), cacheTtlMinutes);
            return result;
        } catch (Exception failure) {
            if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
            return straightLineFallback(from, to);
        }
    }

    static int geoapifyCredits(double haversineKm) {
        return 1 + (haversineKm > 500.0 ? (int) Math.floor(haversineKm / 500.0) : 0);
    }

    static double haversineMeters(Map<String, Object> from, Map<String, Object> to) {
        double a = Math.toRadians(Double.parseDouble(from.get("latitude").toString()));
        double b = Math.toRadians(Double.parseDouble(to.get("latitude").toString()));
        double lat = b - a;
        double lon = Math.toRadians(Double.parseDouble(to.get("longitude").toString()) - Double.parseDouble(from.get("longitude").toString()));
        double h = Math.pow(Math.sin(lat / 2), 2) + Math.cos(a) * Math.cos(b) * Math.pow(Math.sin(lon / 2), 2);
        return 6_371_000.0 * 2.0 * Math.asin(Math.sqrt(Math.min(1.0, h)));
    }

    private Map<String, Object> straightLineFallback(Map<String, Object> from, Map<String, Object> to) {
        return map(
            "distance_m", Math.round(haversineMeters(from, to)),
            "duration_seconds", null,
            "fallback", true,
            "provider", "STRAIGHT_LINE",
            "warning", "ROUTING_UNAVAILABLE"
        );
    }

    private static Long nonNegativeRoundedLong(Object value) {
        if (!(value instanceof Number n)) return null;
        double d = n.doubleValue();
        if (!Double.isFinite(d) || d < 0) return null;
        return Math.round(d);
    }

    static Map<String, Object> flattenGeoapifyGeometry(Object value) {
        if (!(value instanceof Map<?, ?> geometry)) return null;
        Object rawType = geometry.get("type");
        Object rawCoords = geometry.get("coordinates");
        if (!(rawCoords instanceof List<?> coords)) return null;
        List<List<Double>> flattened = new ArrayList<>();
        if ("LineString".equals(rawType)) {
            if (!appendCoordinateList(coords, flattened)) return null;
        } else if ("MultiLineString".equals(rawType)) {
            for (Object segment : coords) {
                if (!(segment instanceof List<?> segList)) return null;
                if (!appendCoordinateList(segList, flattened)) return null;
            }
        } else {
            return null;
        }
        if (flattened.size() < 2) return null;
        if (flattened.size() > MAX_GEOMETRY_POINTS) {
            List<List<Double>> decimated = new ArrayList<>(MAX_GEOMETRY_POINTS);
            int last = flattened.size() - 1;
            for (int i = 0; i < MAX_GEOMETRY_POINTS; i++) {
                int idx = (int) Math.round((i * (double) last) / (MAX_GEOMETRY_POINTS - 1));
                decimated.add(flattened.get(idx));
            }
            flattened = decimated;
        }
        return map("type", "LineString", "coordinates", flattened);
    }

    private static boolean appendCoordinateList(List<?> source, List<List<Double>> target) {
        for (Object point : source) {
            if (!(point instanceof List<?> pair) || pair.size() < 2) return false;
            if (!(pair.get(0) instanceof Number lonNum) || !(pair.get(1) instanceof Number latNum)) return false;
            double lon = lonNum.doubleValue();
            double lat = latNum.doubleValue();
            if (!Double.isFinite(lon) || !Double.isFinite(lat) || Math.abs(lon) > 180.0 || Math.abs(lat) > 90.0) {
                return false;
            }
            if (!target.isEmpty()) {
                List<Double> prev = target.getLast();
                if (Double.compare(prev.get(0), lon) == 0 && Double.compare(prev.get(1), lat) == 0) {
                    continue;
                }
            }
            target.add(List.of(lon, lat));
        }
        return true;
    }

    /** Only actual provider GeoJSON LineStrings are exposed; never synthesize road lines. */
    static boolean validGeometry(Object value) {
        if (!(value instanceof Map<?, ?> geometry) || !"LineString".equals(geometry.get("type"))
            || !(geometry.get("coordinates") instanceof List<?> points)
            || points.size() < 2 || points.size() > MAX_GEOMETRY_POINTS) {
            return false;
        }
        for (Object point : points) {
            if (!(point instanceof List<?> pair) || pair.size() != 2
                || !(pair.get(0) instanceof Number longitude)
                || !(pair.get(1) instanceof Number latitude)) {
                return false;
            }
            if (!Double.isFinite(longitude.doubleValue()) || !Double.isFinite(latitude.doubleValue())
                || Math.abs(longitude.doubleValue()) > 180 || Math.abs(latitude.doubleValue()) > 90) {
                return false;
            }
        }
        return true;
    }
}
