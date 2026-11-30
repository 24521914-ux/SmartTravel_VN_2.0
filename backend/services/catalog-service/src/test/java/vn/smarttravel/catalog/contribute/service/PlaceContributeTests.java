package vn.smarttravel.catalog.contribute.service;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;
import vn.smarttravel.catalog.contribute.controller.PlaceContributeController;
import vn.smarttravel.catalog.contribute.dto.PlaceContributeRequest;
import vn.smarttravel.catalog.contribute.repository.PlaceContributeRepository;
import vn.smarttravel.catalog.contribute.support.GoogleMapsUrlParser;
import vn.smarttravel.catalog.infrastructure.persistence.service.IdempotencyService;
import vn.smarttravel.catalog.shared.web.ApiExceptionHandler;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class PlaceContributeTests {

    private static Jwt jwt(UUID sub, List<String> roles, String accountType, String kycStatus) {
        return Jwt.withTokenValue("test-jwt")
                .header("alg", "RS256")
                .subject(sub.toString())
                .claim("roles", roles)
                .claim("accountType", accountType)
                .claim("kycStatus", kycStatus)
                .build();
    }

    @Test
    void googleMapsUrlParserExtractsPinAndViewportCoordinatesAndRejectsNonGoogleUrls() {
        assertThat(GoogleMapsUrlParser.isValidGoogleMapsUrl("https://www.google.com/maps/place/Cau+Rong/@16.061102,108.227589,17z/data=!3d16.06115!4d108.22765")).isTrue();
        assertThat(GoogleMapsUrlParser.isValidGoogleMapsUrl("https://maps.app.goo.gl/abcDEF123")).isTrue();
        assertThat(GoogleMapsUrlParser.isValidGoogleMapsUrl("https://evil.example.com/maps/@10.77,106.70")).isFalse();

        var pin = GoogleMapsUrlParser.parseCoordinates("https://www.google.com/maps/place/Cau+Rong/@16.0600,108.2200,17z/data=!3d16.06115!4d108.22765").orElseThrow();
        assertThat(pin.latitude()).isEqualTo(16.06115);
        assertThat(pin.longitude()).isEqualTo(108.22765);

        var query = GoogleMapsUrlParser.parseCoordinates("https://maps.google.com/?q=10.776889,106.700806").orElseThrow();
        assertThat(query.latitude()).isEqualTo(10.776889);
        assertThat(query.longitude()).isEqualTo(106.700806);
    }

    @Test
    void roleUserCreatesPendingApprovalWithoutBranchLicense() {
        var repo = mock(PlaceContributeRepository.class);
        UUID geoId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        when(repo.resolveGeographicUnitId(any(), anyDouble(), anyDouble())).thenReturn(geoId);
        when(repo.resolveCategoryIds(any(), any())).thenReturn(List.of());
        when(repo.createContribution(
                eq(userId), eq("USER"), eq("PENDING_APPROVAL"),
                eq("Quán Cà Phê Phố Cổ"), eq("Quán Cà Phê Phố Cổ"), eq("Không gian yên tĩnh nhìn ra hồ"),
                eq(21.028511), eq(105.854444), eq(geoId),
                any(), eq(null), eq("restaurant"), eq(List.of()), eq(List.of("/api/catalog/api/v1/contribute-files/1")), eq(List.of()), eq(null)))
                .thenReturn(Map.of("status", "PENDING_APPROVAL", "author_type", "USER"));

        var service = new PlaceContributeService(repo, "");
        var req = new PlaceContributeRequest(
                "Quán Cà Phê Phố Cổ", null,
                "https://www.google.com/maps/@21.028511,105.854444,17z",
                null, null, null, "restaurant", null, null,
                "Không gian yên tĩnh nhìn ra hồ",
                null,
                List.of("/api/catalog/api/v1/contribute-files/1"),
                null);

        var result = service.contribute(jwt(userId, List.of("USER"), "USER", "NONE"), req);
        assertThat(result).containsEntry("status", "PENDING_APPROVAL").containsEntry("author_type", "USER");
    }

    @Test
    void roleBusinessRejectsUnapprovedKycWith403AndPublishesImmediatelyWhenApproved() {
        var repo = mock(PlaceContributeRepository.class);
        UUID geoId = UUID.randomUUID();
        UUID bizId = UUID.randomUUID();
        UUID catId = UUID.randomUUID();
        when(repo.resolveGeographicUnitId(any(), anyDouble(), anyDouble())).thenReturn(geoId);
        when(repo.resolveCategoryIds(any(), any())).thenReturn(List.of(catId));
        when(repo.createContribution(
                eq(bizId), eq("BUSINESS"), eq("PUBLISHED"),
                eq("Resort Biển Đà Nẵng - Chi nhánh 2"), any(), eq("Resort 5 sao ven biển Mỹ Khê"),
                eq(16.054407), eq(108.244202), eq(geoId),
                any(), eq("/api/catalog/api/v1/contribute-licenses/lic-1"),
                eq("hotel"), eq(List.of("Hồ bơi vô cực", "Spa")), eq(List.of("/api/catalog/api/v1/contribute-files/img-1")),
                eq(List.of(catId)), eq(null)))
                .thenReturn(Map.of("status", "PUBLISHED", "author_type", "BUSINESS"));

        var service = new PlaceContributeService(repo, "");
        var validBizReq = new PlaceContributeRequest(
                "Resort Biển Đà Nẵng - Chi nhánh 2", "Võ Nguyên Giáp, Đà Nẵng",
                "https://www.google.com/maps/place/My+Khe/@16.054407,108.244202,16z",
                null, null, null, "hotel", List.of(catId), List.of("Hồ bơi vô cực", "Spa"),
                "Resort 5 sao ven biển Mỹ Khê",
                "/api/catalog/api/v1/contribute-licenses/lic-1",
                List.of("/api/catalog/api/v1/contribute-files/img-1"),
                null);

        // PENDING KYC -> 403 Forbidden
        assertThatThrownBy(() -> service.contribute(jwt(bizId, List.of("BUSINESS"), "BUSINESS", "PENDING"), validBizReq))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> {
                    var rse = (ResponseStatusException) ex;
                    assertThat(rse.getStatusCode().value()).isEqualTo(403);
                    assertThat(rse.getReason()).contains("Tài khoản doanh nghiệp chưa được duyệt KYC");
                });

        // APPROVED KYC but missing branchLicenseUrl -> 400 Bad Request
        var missingBranchLicense = new PlaceContributeRequest(
                "Resort CN 2", null,
                "https://www.google.com/maps/@16.054407,108.244202,16z",
                null, null, null, "hotel", List.of(catId), List.of("Spa"),
                "Resort 5 sao", null, List.of("/api/catalog/api/v1/contribute-files/img-1"), null);
        assertThatThrownBy(() -> service.contribute(jwt(bizId, List.of("BUSINESS"), "BUSINESS", "APPROVED"), missingBranchLicense))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(400));

        // APPROVED KYC with valid payload -> immediate PUBLISHED
        var published = service.contribute(jwt(bizId, List.of("BUSINESS"), "BUSINESS", "APPROVED"), validBizReq);
        assertThat(published).containsEntry("status", "PUBLISHED").containsEntry("author_type", "BUSINESS");
        verify(repo).createContribution(
                eq(bizId), eq("BUSINESS"), eq("PUBLISHED"),
                eq("Resort Biển Đà Nẵng - Chi nhánh 2"), any(), eq("Resort 5 sao ven biển Mỹ Khê"),
                eq(16.054407), eq(108.244202), eq(geoId),
                any(), eq("/api/catalog/api/v1/contribute-licenses/lic-1"),
                eq("hotel"), eq(List.of("Hồ bơi vô cực", "Spa")), eq(List.of("/api/catalog/api/v1/contribute-files/img-1")),
                eq(List.of(catId)), eq(null));
    }

    @Test
    void controllerBeanValidationRejectsMoreThanTenImages() throws Exception {
        var service = mock(PlaceContributeService.class);
        var idempotency = mock(IdempotencyService.class);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new PlaceContributeController(service, idempotency))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();

        List<String> elevenUrls = IntStream.range(0, 11).mapToObj(i -> "\"https://cdn.example.com/" + i + ".jpg\"").toList();
        String jsonBody = """
            {
              "name": "Quá nhiều ảnh",
              "googleMapsUrl": "https://www.google.com/maps/@10.77,106.70,15z",
              "description": "Test giới hạn 10 ảnh",
              "imageUrls": [%s]
            }
            """.formatted(String.join(",", elevenUrls));

        mvc.perform(post("/api/v1/places/contribute")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(jsonBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }
}
