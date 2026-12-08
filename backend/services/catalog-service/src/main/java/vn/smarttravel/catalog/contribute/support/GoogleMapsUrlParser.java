package vn.smarttravel.catalog.contribute.support;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Validates Google Maps URLs and extracts WGS84 (lat, lng) coordinates when embedded. */
public final class GoogleMapsUrlParser {
    private static final Pattern PIN_3D_4D = Pattern.compile("!3d(-?\\d{1,2}(?:\\.\\d+)?)!4d(-?\\d{1,3}(?:\\.\\d+)?)");
    private static final Pattern AT_LAT_LNG = Pattern.compile("@(-?\\d{1,2}(?:\\.\\d+)?),\\s*(-?\\d{1,3}(?:\\.\\d+)?)");
    private static final Pattern QUERY_LAT_LNG = Pattern.compile("(?:[?&](?:q|query|ll|center|destination|saddr|daddr)=|/place/|/search/)(-?\\d{1,2}(?:\\.\\d+)?)[,+\\s]+(-?\\d{1,3}(?:\\.\\d+)?)");

    public record Coordinates(double latitude, double longitude) {}

    private GoogleMapsUrlParser() {}

    public static boolean isValidGoogleMapsUrl(String raw) {
        if (raw == null || raw.isBlank() || raw.length() > 2048) {
            return false;
        }
        try {
            URI uri = URI.create(raw.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) {
                return false;
            }
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
                return false;
            }
            String h = host.toLowerCase(Locale.ROOT);
            String path = uri.getRawPath() == null ? "" : uri.getRawPath().toLowerCase(Locale.ROOT);
            if (h.equals("maps.app.goo.gl")) {
                return path.length() > 1;
            }
            if (h.equals("goo.gl")) {
                return path.startsWith("/maps");
            }
            if (h.equals("maps.google.com") || h.startsWith("maps.google.")) {
                return true;
            }
            if (h.equals("google.com") || h.equals("www.google.com")
                    || h.startsWith("www.google.") || h.startsWith("google.")) {
                return path.startsWith("/maps");
            }
            return false;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    public static Optional<Coordinates> parseCoordinates(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return Optional.empty();
        }
        String decoded;
        try {
            decoded = URLDecoder.decode(rawUrl.trim(), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            decoded = rawUrl.trim();
        }
        for (Pattern pattern : new Pattern[]{PIN_3D_4D, AT_LAT_LNG, QUERY_LAT_LNG}) {
            Matcher matcher = pattern.matcher(decoded);
            if (matcher.find()) {
                Optional<Coordinates> coords = toValidCoordinates(matcher.group(1), matcher.group(2));
                if (coords.isPresent()) {
                    return coords;
                }
            }
        }
        return Optional.empty();
    }

    private static Optional<Coordinates> toValidCoordinates(String latRaw, String lngRaw) {
        try {
            double lat = Double.parseDouble(latRaw);
            double lng = Double.parseDouble(lngRaw);
            if (Double.isFinite(lat) && Double.isFinite(lng) && Math.abs(lat) <= 90.0 && Math.abs(lng) <= 180.0) {
                return Optional.of(new Coordinates(lat, lng));
            }
        } catch (NumberFormatException ignored) {
        }
        return Optional.empty();
    }
}
