package vn.smarttravel.catalog.media.service;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.media.repository.MediaRepository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class CloudinaryMediaTests {
    private static final byte[] VALID_PNG = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    @TempDir
    Path tempDir;

    @Test
    void uploadsAuthenticatedImageWithoutExtensionAndDownloadsViaSignedPrivateApi() throws Exception {
        var repo = mock(MediaRepository.class);
        UUID actor = UUID.randomUUID();
        var capturedMultipart = new AtomicReference<String>();
        var capturedDownloadQuery = new AtomicReference<String>();
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            server.setExecutor(executor);
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            String cdnUrl = baseUrl + "/cdn/smarttravel/places/legacy.png";

            server.createContext("/v1_1/demo-cloud/image/upload", exchange -> {
                try {
                    String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.ISO_8859_1);
                    capturedMultipart.set(body);
                    byte[] json = ("{\"secure_url\":\"" + cdnUrl + "\",\"public_id\":\"smarttravel/quarantine/"
                            + actor + "/id\"}").getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().add("Content-Type", "application/json");
                    exchange.sendResponseHeaders(200, json.length);
                    exchange.getResponseBody().write(json);
                } catch (IOException ignored) {
                } finally {
                    exchange.close();
                }
            });

            server.createContext("/v1_1/demo-cloud/image/download", exchange -> {
                try {
                    capturedDownloadQuery.set(exchange.getRequestURI().getRawQuery());
                    exchange.getResponseHeaders().add("Content-Type", "image/png");
                    exchange.sendResponseHeaders(200, VALID_PNG.length);
                    exchange.getResponseBody().write(VALID_PNG);
                } catch (IOException ignored) {
                } finally {
                    exchange.close();
                }
            });

            server.createContext("/cdn/smarttravel/places/legacy.png", exchange -> {
                try {
                    exchange.getResponseHeaders().add("Content-Type", "image/png");
                    exchange.sendResponseHeaders(200, VALID_PNG.length);
                    exchange.getResponseBody().write(VALID_PNG);
                } catch (IOException ignored) {
                } finally {
                    exchange.close();
                }
            });

            server.start();
            var service = new MediaService(
                    repo, tempDir.toString(), "http://127.0.0.1:1",
                    "cloudinary", "demo-cloud", "demo-key", "super-secret-value",
                    "smarttravel", baseUrl);

            when(repo.create(any(), any(), any(), eq("image/png"), anyLong(), eq(actor), eq(ImageSanitizer.VERSION), any()))
                    .thenAnswer(inv -> Map.<String, Object>of(
                            "media_id", inv.getArgument(0),
                            "object_key", inv.getArgument(1),
                            "mime_type", "image/png",
                            "moderation_status", "PENDING",
                            "sanitizer_version", ImageSanitizer.VERSION));

            @SuppressWarnings("unchecked")
            Map<String, Object> created = (Map<String, Object>) service.upload(VALID_PNG, "image/png", actor, false);
            UUID mediaId = (UUID) created.get("media_id");
            String expectedKey = "cloudinary:authenticated:smarttravel/quarantine/" + actor + "/" + mediaId;
            assertThat(created.get("object_key")).isEqualTo(expectedKey);
            assertThat(expectedKey).doesNotEndWith(".png").doesNotEndWith(".jpg");

            String sent = capturedMultipart.get();
            assertThat(sent).contains("name=\"api_key\"\r\n\r\ndemo-key");
            assertThat(sent).contains("name=\"folder\"\r\n\r\nsmarttravel/quarantine/" + actor);
            assertThat(sent).contains("name=\"type\"\r\n\r\nauthenticated");
            assertThat(sent).doesNotContain("super-secret-value");

            String folderVal = extractField(sent, "folder");
            String publicIdVal = extractField(sent, "public_id");
            String timestampVal = extractField(sent, "timestamp");
            String typeVal = extractField(sent, "type");
            String signatureVal = extractField(sent, "signature");
            String payload = "folder=" + folderVal + "&public_id=" + publicIdVal + "&timestamp=" + timestampVal
                    + "&type=" + typeVal + "super-secret-value";
            String expectedSig = HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-1").digest(payload.getBytes(StandardCharsets.UTF_8)));
            assertThat(signatureVal).isEqualTo(expectedSig);

            // Download approved authenticated media via signed private download API.
            when(repo.get(mediaId, true)).thenReturn(Map.of("object_key", expectedKey, "mime_type", "image/png"));
            var fetched = service.publicContent(mediaId);
            assertThat(fetched.mimeType()).isEqualTo("image/png");
            assertThat(fetched.bytes()).isEqualTo(VALID_PNG);
            String query = URLDecoder.decode(capturedDownloadQuery.get(), StandardCharsets.UTF_8);
            assertThat(query).contains("type=authenticated").contains("format=png")
                    .contains("public_id=smarttravel/quarantine/" + actor + "/" + mediaId)
                    .contains("api_key=demo-key").contains("signature=")
                    .doesNotContain("super-secret-value");
            verify(repo, never()).get(mediaId, false);

            // Legacy https:// Cloudinary rows remain readable.
            UUID legacyId = UUID.randomUUID();
            when(repo.get(legacyId, true)).thenReturn(Map.of("object_key", cdnUrl, "mime_type", "image/png"));
            var legacyFetched = service.publicContent(legacyId);
            assertThat(legacyFetched.mimeType()).isEqualTo("image/png");
            assertThat(legacyFetched.bytes()).isEqualTo(VALID_PNG);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void missingCloudinaryCredentialsFailsClosedWithoutTouchingRepository() {
        var repo = mock(MediaRepository.class);
        var service = new MediaService(
                repo, tempDir.toString(), "http://127.0.0.1:1",
                "cloudinary", "demo-cloud", "", "", "smarttravel", "http://127.0.0.1:1");
        assertThatThrownBy(() -> service.upload(VALID_PNG, "image/png", UUID.randomUUID(), false))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Cloudinary configuration incomplete");
        verifyNoInteractions(repo);
    }

    private static String extractField(String multipart, String name) {
        String marker = "name=\"" + name + "\"\r\n\r\n";
        int start = multipart.indexOf(marker);
        assertThat(start).isGreaterThanOrEqualTo(0);
        int valStart = start + marker.length();
        int valEnd = multipart.indexOf("\r\n", valStart);
        return multipart.substring(valStart, valEnd);
    }
}
