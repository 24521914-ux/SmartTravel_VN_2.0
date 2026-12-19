package vn.smarttravel.catalog.contribute.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CATALOG_DB_TESTS", matches = "true")
class PlaceContributeDatabaseTests {
    static final ObjectMapper JSON = new ObjectMapper();
    static final HttpServer STUB = startStub();

    @Autowired MockMvc mvc;

    static HttpServer startStub() {
        try {
            var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            s.createContext("/", ex -> {
                byte[] bytes = "{\"clean\":true}".getBytes();
                ex.getResponseHeaders().set("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                ex.getResponseBody().write(bytes);
                ex.close();
            });
            s.start();
            return s;
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        String base = "http://127.0.0.1:" + STUB.getAddress().getPort();
        r.add("catalog.media.scanner-url", () -> base);
        r.add("ingestion.base-url", () -> base);
        r.add("security.jwt.jwk-set-uri", () -> base + "/jwks");
        r.add("security.jwt.issuer", () -> "fixture");
        r.add("catalog.transport.enabled", () -> "false");
    }

    @AfterAll
    static void closeStub() {
        STUB.stop(0);
    }

    @Test
    void postgisContributeFlowEnforcesUserModerationAndBusinessDirectPublish() throws Exception {
        String userId = UUID.randomUUID().toString();
        String bizId = UUID.randomUUID().toString();
        String adminId = UUID.randomUUID().toString();
        byte[] pngBytes = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0};
        byte[] pdfBytes = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n".getBytes();

        // 1. USER uploads 1 image and contributes a place -> PENDING_APPROVAL (hidden from public search)
        var userImgUpload = mvc.perform(MockMvcRequestBuilders.multipart("/api/v1/places/contribute/upload")
                        .file(new MockMultipartFile("file", "photo.png", "image/png", pngBytes))
                        .param("kind", "IMAGE")
                        .with(jwt().jwt(j -> j.subject(userId)
                                .claim("roles", List.of("USER"))
                                .claim("accountType", "USER")
                                .claim("kycStatus", "NONE")
                                .claim("scope", "catalog:read catalog:write"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String userImageUrl = JSON.readTree(userImgUpload).path("url").asText();

        String uniqueUserPlace = "Đồi Thông Săn Mây " + UUID.randomUUID().toString().substring(0, 8);
        var userContribResp = mvc.perform(MockMvcRequestBuilders.post("/api/v1/places/contribute")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsBytes(Map.of(
                                "name", uniqueUserPlace,
                                "googleMapsUrl", "https://www.google.com/maps/place/Da+Lat/@11.940419,108.458313,15z",
                                "businessCategory", "attraction",
                                "description", "Điểm săn mây bình minh tuyệt đẹp tại Đà Lạt",
                                "imageUrls", List.of(userImageUrl))))
                        .with(jwt().jwt(j -> j.subject(userId)
                                .claim("roles", List.of("USER"))
                                .claim("accountType", "USER")
                                .claim("kycStatus", "NONE")
                                .claim("scope", "catalog:read catalog:write"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        JsonNode createdUserPlace = JSON.readTree(userContribResp);
        String userPlaceId = createdUserPlace.path("place_id").asText();
        assertThat(createdUserPlace.path("status").asText()).isEqualTo("PENDING_APPROVAL");
        assertThat(createdUserPlace.path("latitude").asDouble()).isEqualTo(11.940419);
        assertThat(createdUserPlace.path("longitude").asDouble()).isEqualTo(108.458313);

        // Must NOT appear in public GET /api/v1/places while PENDING_APPROVAL
        var beforeApproveSearch = mvc.perform(MockMvcRequestBuilders.get("/api/v1/places").param("q", uniqueUserPlace))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(JSON.readTree(beforeApproveSearch).path("items")).isEmpty();

        // 2. Admin uses Quick-Edit & Approve (PATCH /api/v1/admin/places/{id}/approve) -> updates name, coords & PUBLISHED in 1 tx!
        String activeGeoId = createdUserPlace.path("geographic_unit_id").asText();
        String editedUserPlace = uniqueUserPlace + " (Chuẩn hóa)";
        var quickApproveResp = mvc.perform(MockMvcRequestBuilders.patch("/api/v1/admin/places/" + userPlaceId + "/approve")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsBytes(Map.of(
                                "name", editedUserPlace,
                                "description", "Mô tả đã biên tập sạch sẽ trước khi xuất bản.",
                                "geographicUnitId", activeGeoId,
                                "latitude", 11.945500,
                                "longitude", 108.460100,
                                "retainedImageUrls", List.of(userImageUrl))))
                        .with(jwt().jwt(j -> j.subject(adminId)
                                .claim("roles", List.of("ADMIN"))
                                .claim("scope", "catalog:read catalog:write catalog:admin"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode quickApprovedNode = JSON.readTree(quickApproveResp);
        assertThat(quickApprovedNode.path("status").asText()).isEqualTo("PUBLISHED");
        assertThat(quickApprovedNode.path("name").asText()).isEqualTo(editedUserPlace);
        assertThat(quickApprovedNode.path("latitude").asDouble()).isEqualTo(11.945500);
        assertThat(quickApprovedNode.path("longitude").asDouble()).isEqualTo(108.460100);

        // Now appears in public search with approved media_keys!
        var afterApproveSearch = mvc.perform(MockMvcRequestBuilders.get("/api/v1/places").param("q", editedUserPlace))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode foundItems = JSON.readTree(afterApproveSearch).path("items");
        assertThat(foundItems).hasSize(1);
        assertThat(foundItems.get(0).path("media_keys").get(0).asText()).isEqualTo(userImageUrl);

        // 3. BUSINESS with kycStatus=PENDING gets 403 Forbidden
        mvc.perform(MockMvcRequestBuilders.post("/api/v1/places/contribute")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsBytes(Map.of(
                                "name", "Chi nhánh chưa duyệt KYC",
                                "googleMapsUrl", "https://www.google.com/maps/@16.0544,108.2442,16z",
                                "businessCategory", "hotel",
                                "description", "Mô tả cơ sở",
                                "branchLicenseUrl", "/api/catalog/api/v1/contribute-licenses/" + UUID.randomUUID(),
                                "imageUrls", List.of(userImageUrl))))
                        .with(jwt().jwt(j -> j.subject(bizId)
                                .claim("roles", List.of("BUSINESS"))
                                .claim("accountType", "BUSINESS")
                                .claim("kycStatus", "PENDING")
                                .claim("scope", "catalog:read catalog:write"))))
                .andExpect(status().isForbidden());

        // 4. BUSINESS with kycStatus=APPROVED uploads branch license PDF + image and publishes directly (PUBLISHED)!
        var licUpload = mvc.perform(MockMvcRequestBuilders.multipart("/api/v1/places/contribute/upload")
                        .file(new MockMultipartFile("file", "branch-license.pdf", "application/pdf", pdfBytes))
                        .param("kind", "LICENSE")
                        .with(jwt().jwt(j -> j.subject(bizId)
                                .claim("roles", List.of("BUSINESS"))
                                .claim("accountType", "BUSINESS")
                                .claim("kycStatus", "APPROVED")
                                .claim("scope", "catalog:read catalog:write"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String branchLicenseUrl = JSON.readTree(licUpload).path("url").asText();

        String uniqueBizBranch = "Resort Vịnh Xanh Chi Nhánh " + UUID.randomUUID().toString().substring(0, 8);
        var bizContribResp = mvc.perform(MockMvcRequestBuilders.post("/api/v1/places/contribute")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsBytes(Map.of(
                                "branchName", uniqueBizBranch,
                                "googleMapsUrl", "https://www.google.com/maps/place/Nha+Trang/@12.238791,109.196749,15z",
                                "businessCategory", "hotel",
                                "services", List.of("Wi-Fi miễn phí", "Đưa đón sân bay"),
                                "description", "Khu nghỉ dưỡng ven vịnh xuất bản trực tiếp",
                                "branchLicenseUrl", branchLicenseUrl,
                                "imageUrls", List.of(userImageUrl))))
                        .with(jwt().jwt(j -> j.subject(bizId)
                                .claim("roles", List.of("BUSINESS"))
                                .claim("accountType", "BUSINESS")
                                .claim("kycStatus", "APPROVED")
                                .claim("scope", "catalog:read catalog:write"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        assertThat(JSON.readTree(bizContribResp).path("status").asText()).isEqualTo("PUBLISHED");

        // Immediately searchable on public GET /api/v1/places without Admin moderation!
        var bizSearch = mvc.perform(MockMvcRequestBuilders.get("/api/v1/places").param("q", uniqueBizBranch))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(JSON.readTree(bizSearch).path("items")).hasSize(1);
    }
}
