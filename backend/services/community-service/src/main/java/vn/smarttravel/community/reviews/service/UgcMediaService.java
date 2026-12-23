package vn.smarttravel.community.reviews.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.community.reviews.repository.ReviewMediaRepository;
import vn.smarttravel.community.shared.http.BoundedJsonClient;

@Service
public class UgcMediaService {
    public record MediaContent(String mimeType, byte[] bytes) {}

    private final ReviewMediaRepository repository;
    private final Path root;
    private final BoundedJsonClient scanner;
    private final String scannerUrl;
    private final String scannerMode;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final ObjectMapper json = new ObjectMapper();

    // Preserved 3-arg constructor keeps P01 ScannerBoundaryTests and CommunityDatabaseTests on "http" mode.
    public UgcMediaService(ReviewMediaRepository repository, String directory, String scannerUrl) {
        this(repository, directory, scannerUrl, "http");
    }

    @Autowired
    public UgcMediaService(
            ReviewMediaRepository repository,
            @Value("${community.media.root:.local/community-media}") String directory,
            @Value("${community.media.scanner-url:http://127.0.0.1:8199}") String scannerUrl,
            @Value("${community.media.scanner-mode:sanitize}") String scannerMode) {
        this.repository = repository;
        this.root = Path.of(directory).toAbsolutePath().normalize();
        this.scannerUrl = scannerUrl == null ? "" : scannerUrl.trim().replaceAll("/+$", "");
        this.scanner = new BoundedJsonClient(this.scannerUrl, "");
        this.scannerMode = (scannerMode == null || scannerMode.isBlank() ? "sanitize" : scannerMode.trim()).toLowerCase(Locale.ROOT);
    }

    public String stage(String review, String owner, byte[] bytes, String mime) {
        ImageSanitizer.SanitizedImage clean = ImageSanitizer.sanitize(bytes, mime, false);
        String mediaId = UUID.randomUUID().toString();
        String key = "quarantine/" + UUID.fromString(owner) + "/" + mediaId;
        Path file = resolve(key);
        try {
            Files.createDirectories(file.getParent());
            Files.write(file, clean.bytes(), StandardOpenOption.CREATE_NEW);
            try {
                repository.stage(
                        review, owner, key, clean.checksum(), clean.mimeType(), clean.byteSize(),
                        clean.sanitizerVersion(), Date.from(clean.sanitizedAt()));
            } catch (RuntimeException e) {
                Files.deleteIfExists(file);
                throw e;
            }
            return key;
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        }
    }

    public void scan(String owner, String key) {
        var row = repository.get(owner, key);
        try {
            var result = scanner.request("POST", "/scan", Map.of("object_key", key, "checksum", row.get("checksum")));
            boolean approved = result != null && Boolean.TRUE.equals(result.get("clean"));
            repository.decision(owner, key, approved);
            if (!approved) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Media scan rejected");
        } catch (org.springframework.web.client.RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
        }
    }

    public byte[] approved(String owner, String key) {
        var row = repository.get(owner, key);
        if (!"APPROVED".equals(row.get("status"))) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return readRowBytes(row).bytes();
    }

    public MediaContent readPublicById(String mediaId) {
        var row = repository.getById(mediaId);
        String sanitizerVersion = row.getString("sanitizer_version");
        if (!"APPROVED".equals(row.getString("status")) || sanitizerVersion == null || sanitizerVersion.isBlank()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return readRowBytes(row);
    }

    public MediaContent readAdminById(String mediaId) {
        return readRowBytes(repository.getById(mediaId));
    }

    public Document moderateMedia(String mediaId, String actor, String action, String reason) {
        if ("APPROVE".equals(action)) {
            var row = repository.getById(mediaId);
            if ("clamav".equals(scannerMode)) {
                streamScanOrThrow(readRowBytes(row).bytes());
            }
            ensureSanitized(row);
        }
        return repository.adminDecision(mediaId, actor, action, reason);
    }

    public Map<String, Object> sanitizeLegacyApprovedMedia() {
        int sanitized = 0;
        int rejected = 0;
        for (Document row : repository.listLegacyApprovedUnsanitized()) {
            try {
                ensureSanitized(row);
                sanitized++;
            } catch (ResponseStatusException rse) {
                if (rse.getStatusCode().value() == 503) {
                    throw rse;
                }
                repository.rejectLegacy(row.getString("_id"), "Failed QD-1 legacy image sanitization");
                rejected++;
            }
        }
        var summary = new LinkedHashMap<String, Object>();
        summary.put("sanitized", sanitized);
        summary.put("rejected", rejected);
        return summary;
    }

    public List<Document> listByReviewIds(Collection<String> reviewIds) {
        return repository.listByReviewIds(reviewIds);
    }

    private void ensureSanitized(Document row) {
        String existing = row.getString("sanitizer_version");
        if (existing != null && !existing.isBlank()) {
            return;
        }
        MediaContent raw = readRowBytes(row);
        ImageSanitizer.SanitizedImage clean;
        try {
            clean = ImageSanitizer.sanitize(raw.bytes(), raw.mimeType(), true);
        } catch (ResponseStatusException rse) {
            if (rse.getStatusCode().value() == 503) {
                throw rse;
            }
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Media failed sanitization");
        }
        Path file = resolve(row.getString("object_key"));
        try {
            Files.createDirectories(file.getParent());
            Files.write(file, clean.bytes(), StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Media storage unavailable");
        }
        repository.updateSanitized(
                row.getString("_id"), clean.checksum(), clean.mimeType(), clean.byteSize(),
                clean.sanitizerVersion(), Date.from(clean.sanitizedAt()));
    }

    private void streamScanOrThrow(byte[] bytes) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(scannerUrl + "/scan"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/octet-stream")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(bytes))
                    .build();
            HttpResponse<byte[]> resp = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (resp.statusCode() != 200 || resp.body().length > 65536) {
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
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Scanner unavailable");
        }
    }

    private Path resolve(String key) {
        Path file = root.resolve(key).normalize();
        if (!file.startsWith(root)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return file;
    }

    private MediaContent readRowBytes(Document row) {
        Path file = resolve(row.getString("object_key"));
        try {
            String mime = Objects.toString(row.get("mime"), "image/jpeg");
            return new MediaContent(mime, Files.readAllBytes(file));
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
