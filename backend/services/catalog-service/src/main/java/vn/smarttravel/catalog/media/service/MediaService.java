package vn.smarttravel.catalog.media.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.media.repository.MediaRepository;
import vn.smarttravel.catalog.places.repository.CatalogRepository;
import vn.smarttravel.catalog.shared.http.BoundedJsonClient;
import vn.smarttravel.catalog.shared.http.LimitedBodyHandler;

/** Manages quarantine upload, QD-1 image sanitization, scanner modes, and filesystem or authenticated Cloudinary delivery. */
@Service
public class MediaService {
    public static final String CLOUDINARY_AUTH_PREFIX = "cloudinary:authenticated:";
    private static final int MAX_REMOTE_IMAGE_BYTES = 12 * 1024 * 1024;
    private static final int MAX_API_JSON_BYTES = 1_000_000;

    private final MediaRepository repo;
    private final Path root;
    private final BoundedJsonClient scanner;
    private final String scannerUrl;
    private final String scannerMode;
    private final CatalogRepository catalogRepository;
    private final boolean useCloudinary;
    private final String cloudName;
    private final String apiKey;
    private final String apiSecret;
    private final String cloudinaryFolder;
    private final String cloudinaryApiBase;
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient cloudinaryHttp = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private final HttpClient cdnHttp = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    public MediaService(MediaRepository repo, String directory, String scannerUrl) {
        this(repo, directory, scannerUrl, "filesystem", "", "", "", "smarttravel", "https://api.cloudinary.com", "http", null);
    }

    public MediaService(
            MediaRepository repo,
            String directory,
            String scannerUrl,
            String provider,
            String cloudName,
            String apiKey,
            String apiSecret,
            String cloudinaryFolder,
            String cloudinaryApiBase) {
        this(repo, directory, scannerUrl, provider, cloudName, apiKey, apiSecret, cloudinaryFolder, cloudinaryApiBase, "sanitize", null);
    }

    @Autowired
    public MediaService(
            MediaRepository repo,
            @Value("${catalog.media.root:.local/catalog-media}") String directory,
            @Value("${catalog.media.scanner-url:http://127.0.0.1:8199}") String scannerUrl,
            @Value("${catalog.media.provider:filesystem}") String provider,
            @Value("${catalog.media.cloudinary.cloud-name:}") String cloudName,
            @Value("${catalog.media.cloudinary.api-key:}") String apiKey,
            @Value("${catalog.media.cloudinary.api-secret:}") String apiSecret,
            @Value("${catalog.media.cloudinary.folder:smarttravel}") String cloudinaryFolder,
            @Value("${catalog.media.cloudinary.api-base-url:https://api.cloudinary.com}") String cloudinaryApiBase,
            @Value("${catalog.media.scanner-mode:sanitize}") String scannerMode,
            @Autowired(required = false) CatalogRepository catalogRepository) {
        this.repo = repo;
        this.root = Path.of(directory).toAbsolutePath().normalize();
        this.scannerUrl = scannerUrl == null ? "" : scannerUrl.trim().replaceAll("/+$", "");
        this.scanner = new BoundedJsonClient(this.scannerUrl, "");
        this.scannerMode = (scannerMode == null || scannerMode.isBlank() ? "sanitize" : scannerMode.trim()).toLowerCase(Locale.ROOT);
        this.catalogRepository = catalogRepository;
        this.useCloudinary = "cloudinary".equalsIgnoreCase(provider == null ? "" : provider.trim());
        this.cloudName = cloudName == null ? "" : cloudName.trim();
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.apiSecret = apiSecret == null ? "" : apiSecret.trim();
        String normalizedFolder = cloudinaryFolder == null ? "" : cloudinaryFolder.trim().replaceAll("^/+|/+$", "");
        this.cloudinaryFolder = normalizedFolder.isEmpty() ? "smarttravel" : normalizedFolder;
        this.cloudinaryApiBase = (cloudinaryApiBase == null || cloudinaryApiBase.isBlank()
                ? "https://api.cloudinary.com" : cloudinaryApiBase.trim()).replaceAll("/+$", "");
    }

    public Object upload(byte[] bytes, String mime, UUID actor, boolean evidence) {
        return upload(bytes, mime, actor, evidence, null);
    }

    public Object upload(byte[] bytes, String mime, UUID actor, boolean evidence, UUID placeId) {
        ImageSanitizer.SanitizedImage clean = ImageSanitizer.sanitize(bytes, mime, false);
        if (placeId != null && !repo.placeExists(placeId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Place not found");
        }

        UUID id = UUID.randomUUID();
        byte[] cleanBytes = clean.bytes();

        if (useCloudinary) {
            ensureCloudinaryConfigured();
            String folder = cloudinaryFolder + (evidence ? "/private/" : "/quarantine/") + actor;
            String publicId = id.toString();
            // Always upload as authenticated so unapproved images are never readable on a public CDN URL (L28).
            String type = "authenticated";
            String ext = "image/png".equals(clean.mimeType()) ? "png" : "jpg";
            uploadToCloudinary(cleanBytes, clean.mimeType(), ext, folder, publicId, type);
            // Omit file extension so trailing segment is the exact UUID expected by frontend mediaUrl() UUID_RE.
            String key = evidence
                    ? "private/" + actor + "/" + id
                    : CLOUDINARY_AUTH_PREFIX + folder + "/" + id;
            try {
                Object created = repo.create(
                        id, key, clean.checksum(), clean.mimeType(), clean.byteSize(), actor,
                        clean.sanitizerVersion(), clean.sanitizedAt());
                if (placeId != null) {
                    repo.attachPlaceSubmission(id, placeId, actor);
                }
                return created;
            } catch (RuntimeException failure) {
                destroyCloudinaryQuietly(folder + "/" + publicId, type);
                throw failure;
            }
        }

        String key = (evidence ? "private/" : "quarantine/") + actor + "/" + id;
        Path file = resolve(key);
        try {
            Files.createDirectories(file.getParent());
            Files.write(file, cleanBytes, StandardOpenOption.CREATE_NEW);
            try {
                Object created = repo.create(
                        id, key, clean.checksum(), clean.mimeType(), clean.byteSize(), actor,
                        clean.sanitizerVersion(), clean.sanitizedAt());
                if (placeId != null) {
                    repo.attachPlaceSubmission(id, placeId, actor);
                }
                return created;
            } catch (RuntimeException failure) {
                Files.deleteIfExists(file);
                throw failure;
            }
        } catch (IOException failure) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        }
    }

    private void ensureCloudinaryConfigured() {
        if (cloudName.isBlank() || apiKey.isBlank() || apiSecret.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Cloudinary configuration incomplete");
        }
    }

    private String uploadToCloudinary(
            byte[] bytes, String mime, String ext, String folder, String publicId, String type) {
        try {
            long timestamp = Instant.now().getEpochSecond();
            var signedParams = new TreeMap<String, String>();
            signedParams.put("folder", folder);
            signedParams.put("public_id", publicId);
            signedParams.put("timestamp", String.valueOf(timestamp));
            signedParams.put("type", type);
            String signature = signCloudinaryParams(signedParams);

            var fields = new TreeMap<String, String>(signedParams);
            fields.put("api_key", apiKey);
            fields.put("signature", signature);

            String boundary = "----SmartTravelCloudinary" + UUID.randomUUID().toString().replace("-", "");
            byte[] multipart = buildMultipartBody(boundary, fields, "upload." + ext, mime, bytes);

            HttpRequest req = HttpRequest.newBuilder(URI.create(cloudinaryApiBase + "/v1_1/" + cloudName + "/image/upload"))
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(multipart))
                    .build();
            HttpResponse<byte[]> resp = cloudinaryHttp.send(req, new LimitedBodyHandler(MAX_API_JSON_BYTES, Duration.ofSeconds(15)));
            if (resp.statusCode() != 200) {
                throw new IllegalStateException("Unexpected Cloudinary status " + resp.statusCode());
            }
            Map<String, Object> parsed = json.readValue(resp.body(), new TypeReference<>() {});
            Object rawUrl = parsed.get("secure_url");
            if (!(rawUrl instanceof String url) || !(url.startsWith("https://") || url.startsWith("http://"))) {
                throw new IllegalStateException("Missing Cloudinary secure_url");
            }
            return url;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        } catch (Exception error) {
            LoggerFactory.getLogger(MediaService.class)
                    .warn("Cloudinary upload failed ({})", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        }
    }

    private void destroyCloudinaryQuietly(String fullPublicId, String type) {
        try {
            long timestamp = Instant.now().getEpochSecond();
            var signedParams = new TreeMap<String, String>();
            signedParams.put("public_id", fullPublicId);
            signedParams.put("timestamp", String.valueOf(timestamp));
            signedParams.put("type", type);
            String signature = signCloudinaryParams(signedParams);

            var fields = new TreeMap<String, String>(signedParams);
            fields.put("api_key", apiKey);
            fields.put("signature", signature);

            String boundary = "----SmartTravelCloudinaryCleanup" + UUID.randomUUID().toString().replace("-", "");
            byte[] multipart = buildMultipartBody(boundary, fields, null, null, null);
            HttpRequest req = HttpRequest.newBuilder(URI.create(cloudinaryApiBase + "/v1_1/" + cloudName + "/image/destroy"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(multipart))
                    .build();
            cloudinaryHttp.send(req, new LimitedBodyHandler(MAX_API_JSON_BYTES, Duration.ofSeconds(5)));
        } catch (Exception ignored) {
            // Best-effort orphan cleanup; never mask the originating database failure.
        }
    }

    private String signCloudinaryParams(Map<String, String> sortedParams) {
        String joined = sortedParams.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + entry.getValue())
                .collect(Collectors.joining("&"));
        return digestHex("SHA-1", (joined + apiSecret).getBytes(StandardCharsets.UTF_8));
    }

    private String buildSignedCloudinaryDownloadUrl(String fullPublicId, String mimeType) {
        ensureCloudinaryConfigured();
        String format = "image/png".equalsIgnoreCase(mimeType) ? "png" : "jpg";
        long timestamp = Instant.now().getEpochSecond();
        var signedParams = new TreeMap<String, String>();
        signedParams.put("format", format);
        signedParams.put("public_id", fullPublicId);
        signedParams.put("timestamp", String.valueOf(timestamp));
        signedParams.put("type", "authenticated");
        String signature = signCloudinaryParams(signedParams);

        return cloudinaryApiBase + "/v1_1/" + cloudName + "/image/download"
                + "?api_key=" + urlEncode(apiKey)
                + "&format=" + urlEncode(format)
                + "&public_id=" + urlEncode(fullPublicId)
                + "&timestamp=" + timestamp
                + "&type=authenticated"
                + "&signature=" + urlEncode(signature);
    }

    private static String urlEncode(String raw) {
        return URLEncoder.encode(raw, StandardCharsets.UTF_8);
    }

    private static byte[] buildMultipartBody(
            String boundary, Map<String, String> fields, String filename, String mime, byte[] fileBytes)
            throws IOException {
        var out = new ByteArrayOutputStream();
        for (var entry : fields.entrySet()) {
            out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Disposition: form-data; name=\"" + entry.getKey() + "\"\r\n\r\n")
                    .getBytes(StandardCharsets.UTF_8));
            out.write(entry.getValue().getBytes(StandardCharsets.UTF_8));
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        if (fileBytes != null && filename != null && mime != null) {
            out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n")
                    .getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Type: " + mime + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(fileBytes);
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return out.toByteArray();
    }

    private static String digestHex(String algorithm, byte[] input) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance(algorithm).digest(input));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("Missing digest algorithm " + algorithm, error);
        }
    }

    private Path resolve(String key) {
        Path file = root.resolve(key).normalize();
        if (!file.startsWith(root)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid media key");
        }
        return file;
    }

    public Object review(UUID id, UUID reviewer, String status, String reason) {
        if (!Set.of("APPROVED", "REJECTED").contains(status) || reason == null || reason.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Decision and reason required");
        }
        var media = repo.get(id, false);
        String currentStatus = String.valueOf(media.get("moderation_status"));
        boolean allowed = ("PENDING".equals(currentStatus) && Set.of("APPROVED", "REJECTED").contains(status))
                || ("APPROVED".equals(currentStatus) && "REJECTED".equals(status));
        if (!allowed) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invalid media state transition");
        }
        if ("APPROVED".equals(status)) {
            if ("sanitize".equals(scannerMode)) {
                ensureSanitized(id, media);
            } else if ("clamav".equals(scannerMode)) {
                streamScanOrThrow(readMediaBytes(media).bytes());
            } else {
                try {
                    var response = scanner.request(
                            "POST", "/scan", Map.of("object_key", media.get("object_key"), "checksum", media.get("checksum")));
                    if (response == null || !Boolean.TRUE.equals(response.get("clean"))) {
                        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Media scan rejected");
                    }
                } catch (RestClientException failure) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
                }
            }
            if (catalogRepository != null) {
                return repo.approveAndAttach(id, reviewer, reason, catalogRepository);
            }
        }
        return repo.review(id, reviewer, status, reason);
    }

    private void ensureSanitized(UUID id, Map<String, Object> media) {
        String existingVersion = Objects.toString(media.get("sanitizer_version"), "");
        if (ImageSanitizer.VERSION.equals(existingVersion)) {
            return;
        }
        byte[] raw = readMediaBytes(media).bytes();
        String mime = Objects.toString(media.get("mime_type"), "");
        ImageSanitizer.SanitizedImage clean;
        try {
            clean = ImageSanitizer.sanitize(raw, mime, true);
        } catch (ResponseStatusException rse) {
            if (rse.getStatusCode().value() == 503) {
                throw rse;
            }
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Media failed sanitization");
        }
        overwriteStoredBytes(media, clean);
        repo.updateSanitized(id, clean.checksum(), clean.mimeType(), clean.byteSize(), clean.sanitizerVersion(), clean.sanitizedAt());
    }

    private void overwriteStoredBytes(Map<String, Object> media, ImageSanitizer.SanitizedImage clean) {
        String key = Objects.toString(media.get("object_key"), "");
        if (key.startsWith(CLOUDINARY_AUTH_PREFIX)) {
            String fullPublicId = key.substring(CLOUDINARY_AUTH_PREFIX.length());
            int slash = fullPublicId.lastIndexOf('/');
            String folder = slash >= 0 ? fullPublicId.substring(0, slash) : cloudinaryFolder;
            String publicId = slash >= 0 ? fullPublicId.substring(slash + 1) : fullPublicId;
            String ext = "image/png".equals(clean.mimeType()) ? "png" : "jpg";
            uploadToCloudinary(clean.bytes(), clean.mimeType(), ext, folder, publicId, "authenticated");
            return;
        }
        if (key.startsWith("https://") || key.startsWith("http://")) {
            return;
        }
        try {
            Path file = resolve(key);
            Files.createDirectories(file.getParent());
            Files.write(file, clean.bytes(), StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
        } catch (IOException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        }
    }

    private void streamScanOrThrow(byte[] bytes) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(scannerUrl + "/scan"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/octet-stream")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(bytes))
                    .build();
            HttpResponse<byte[]> resp = cdnHttp.send(req, new LimitedBodyHandler(65536, Duration.ofSeconds(5)));
            if (resp.statusCode() != 200) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
            }
            Map<String, Object> parsed = json.readValue(resp.body(), new TypeReference<>() {});
            if (!Boolean.TRUE.equals(parsed.get("clean"))) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Media scan rejected");
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
        } catch (Exception error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
        }
    }

    public Map<String, Object> sanitizeLegacyApprovedMedia() {
        int sanitizedCount = 0;
        int rejectedCount = 0;
        for (Map<String, Object> row : repo.listLegacyApprovedUnsanitized()) {
            UUID id = (UUID) row.get("media_id");
            try {
                ensureSanitized(id, row);
                sanitizedCount++;
            } catch (ResponseStatusException rse) {
                if (rse.getStatusCode().value() == 503) {
                    throw rse;
                }
                repo.markRejectedSystem(id, "Failed QD-1 legacy image sanitization");
                rejectedCount++;
            }
        }
        var summary = new LinkedHashMap<String, Object>();
        summary.put("sanitized", sanitizedCount);
        summary.put("rejected", rejectedCount);
        return summary;
    }

    public record PublicContent(byte[] bytes, String mimeType) {}

    public Map<String, Object> metadata(UUID id) {
        return repo.get(id, false);
    }

    /** Shared loader for publicContent and admin preview (UC07-1). */
    public PublicContent readMediaBytes(Map<String, Object> media) {
        String key = media.get("object_key").toString();
        String mime = media.get("mime_type").toString();
        if (key.startsWith(CLOUDINARY_AUTH_PREFIX)) {
            String fullPublicId = key.substring(CLOUDINARY_AUTH_PREFIX.length());
            return new PublicContent(fetchRemoteBytes(buildSignedCloudinaryDownloadUrl(fullPublicId, mime)), mime);
        }
        if (key.startsWith("https://") || key.startsWith("http://")) {
            return new PublicContent(fetchRemoteBytes(key), mime);
        }
        try {
            return new PublicContent(Files.readAllBytes(resolve(key)), mime);
        } catch (IOException error) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    public PublicContent publicContent(UUID id) {
        return readMediaBytes(repo.get(id, true));
    }

    private byte[] fetchRemoteBytes(String remoteUrl) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(remoteUrl))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
            HttpResponse<byte[]> resp = cdnHttp.send(
                    req, new LimitedBodyHandler(MAX_REMOTE_IMAGE_BYTES, Duration.ofSeconds(10)));
            if (resp.statusCode() != 200) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            return resp.body();
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media CDN unavailable");
        } catch (Exception error) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    public byte[] content(UUID id) {
        return publicContent(id).bytes();
    }
}
