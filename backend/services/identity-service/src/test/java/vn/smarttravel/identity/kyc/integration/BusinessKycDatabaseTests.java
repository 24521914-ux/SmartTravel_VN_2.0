package vn.smarttravel.identity.kyc.integration;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.util.LinkedMultiValueMap;
import vn.smarttravel.identity.preferences.client.CategoryClient;
import vn.smarttravel.identity.security.config.SecurityConfiguration;
import vn.smarttravel.identity.security.service.IssuerKeys;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "identity.email-verification.required=false",
            "security.jwt.issuer=identity-kyc-test",
            "identity.mail.poll-ms=3600000",
            "management.health.mail.enabled=false",
            "identity.notifications.email-enabled=false",
            "identity.gateway-exchange-secret=p02-test-gateway-credential-32-bytes"
        })
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "IDENTITY_DB_TESTS", matches = "true")
class BusinessKycDatabaseTests {

    @TestConfiguration
    static class LocalJwtDecoderConfig {
        @Bean
        @Primary
        JwtDecoder kycTestDecoder(IssuerKeys keys) throws Exception {
            var decoder = NimbusJwtDecoder.withPublicKey(keys.verificationKey().toRSAPublicKey()).build();
            decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                    JwtValidators.createDefaultWithIssuer("identity-kyc-test"),
                    SecurityConfiguration.audienceValidator("identity")));
            return decoder;
        }
    }

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate db;
    @Autowired JwtDecoder decoder;
    @MockitoBean JavaMailSender mailSender;
    @MockitoBean CategoryClient categoryClient;

    @Test
    void endToEndBusinessRegistrationKycApprovalAndLiveGatewayExchangeWithoutRelogin() {
        // 1. Upload business license PDF as unauthenticated guest
        byte[] pdfBytes = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n".getBytes(StandardCharsets.US_ASCII);
        var filePart = new ByteArrayResource(pdfBytes) {
            @Override
            public String getFilename() {
                return "giay-phep-dkdn.pdf";
            }
        };
        var multipartBody = new LinkedMultiValueMap<String, Object>();
        multipartBody.add("file", filePart);
        var mpHeaders = new HttpHeaders();
        mpHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);

        var uploadResp = http.exchange("/api/v1/auth/kyc-documents", HttpMethod.POST, new HttpEntity<>(multipartBody, mpHeaders), Map.class);
        assertThat(uploadResp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        String licenseUrl = (String) uploadResp.getBody().get("document_url");
        String documentId = uploadResp.getBody().get("document_id").toString();
        assertThat(licenseUrl).endsWith(documentId);

        // 2. Register BUSINESS account
        String bizEmail = "biz-" + UUID.randomUUID() + "@smarttravel.invalid";
        String taxCode = String.format("%010d", Math.abs(UUID.randomUUID().getMostSignificantBits() % 1_000_000_0000L));
        var regHeaders = new HttpHeaders();
        regHeaders.setContentType(MediaType.APPLICATION_JSON);
        regHeaders.set("Idempotency-Key", UUID.randomUUID().toString());
        var regBody = Map.ofEntries(
                Map.entry("account_type", "BUSINESS"),
                Map.entry("email", bizEmail),
                Map.entry("password", "ValidBusinessPass123!"),
                Map.entry("phone_number", "0909123456"),
                Map.entry("company_name", "Công ty Cổ phần Lữ hành Biển Đông"),
                Map.entry("tax_code", taxCode),
                Map.entry("headquarters_address", "88 Nguyễn Huệ, Quận 1, TP.HCM"),
                Map.entry("business_license_url", licenseUrl),
                Map.entry("bank_name", "Vietcombank"),
                Map.entry("bank_branch", "CN Quận 1"),
                Map.entry("bank_account_number", "0071009998887"),
                Map.entry("bank_account_holder", "CTCP LU HANH BIEN DONG"));
        var regResp = http.exchange("/api/v1/auth/register", HttpMethod.POST, new HttpEntity<>(regBody, regHeaders), Map.class);
        assertThat(regResp.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);

        // 3. Login as BUSINESS -> JWT has accountType=BUSINESS, kycStatus=PENDING
        var loginResp = http.postForEntity("/api/v1/auth/login",
                Map.of("email", bizEmail, "password", "ValidBusinessPass123!"), Map.class);
        assertThat(loginResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        String bizToken = (String) loginResp.getBody().get("access_token");
        var decodedInitial = decoder.decode(bizToken);
        assertThat(decodedInitial.getClaimAsString("accountType")).isEqualTo("BUSINESS");
        assertThat(decodedInitial.getClaimAsString("kycStatus")).isEqualTo("PENDING");
        assertThat(decodedInitial.getClaimAsStringList("roles")).contains("BUSINESS");

        // 4. Register & promote an ADMIN user, list PENDING businesses, download license, and APPROVE KYC
        String adminEmail = "admin-" + UUID.randomUUID() + "@smarttravel.invalid";
        var adminRegHeaders = new HttpHeaders();
        adminRegHeaders.setContentType(MediaType.APPLICATION_JSON);
        adminRegHeaders.set("Idempotency-Key", UUID.randomUUID().toString());
        http.exchange("/api/v1/auth/register", HttpMethod.POST,
                new HttpEntity<>(Map.of("email", adminEmail, "password", "ValidAdminPass123!", "display_name", "System Admin"), adminRegHeaders), Map.class);
        UUID adminId = db.queryForObject("SELECT user_id FROM identity.users WHERE email=?", UUID.class, adminEmail.toLowerCase());
        db.update("INSERT INTO identity.user_roles(user_id, role_code) VALUES (?, 'ADMIN') ON CONFLICT DO NOTHING", adminId);

        String adminToken = (String) http.postForEntity("/api/v1/auth/login",
                Map.of("email", adminEmail, "password", "ValidAdminPass123!"), Map.class).getBody().get("access_token");
        var adminHeaders = new HttpHeaders();
        adminHeaders.setBearerAuth(adminToken);
        adminHeaders.setContentType(MediaType.APPLICATION_JSON);

        var pendingResp = http.exchange("/api/v1/admin/businesses?status=PENDING", HttpMethod.GET, new HttpEntity<>(null, adminHeaders), Map.class);
        assertThat(pendingResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        var items = (List<Map<String, Object>>) pendingResp.getBody().get("items");
        var matchedBiz = items.stream().filter(r -> taxCode.equals(r.get("tax_code"))).findFirst().orElseThrow();
        String profileId = matchedBiz.get("business_profile_id").toString();

        // Admin reads uploaded PDF document
        var docResp = http.exchange("/api/v1/admin/kyc-documents/" + documentId, HttpMethod.GET, new HttpEntity<>(null, adminHeaders), byte[].class);
        assertThat(docResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(docResp.getBody()).isEqualTo(pdfBytes);

        // Admin approves KYC
        var approveResp = http.exchange("/api/v1/admin/businesses/" + profileId + "/kyc-status",
                HttpMethod.PATCH,
                new HttpEntity<>(Map.of("kyc_status", "APPROVED"), adminHeaders),
                Map.class);
        assertThat(approveResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(approveResp.getBody()).containsEntry("kyc_status", "APPROVED");

        // 5. WITHOUT relogging in, Gateway exchange using the OLD bizToken immediately produces kycStatus=APPROVED!
        var exchangeHeaders = new HttpHeaders();
        exchangeHeaders.setBearerAuth(bizToken);
        exchangeHeaders.setContentType(MediaType.APPLICATION_JSON);
        exchangeHeaders.set("X-Gateway-Credential", "p02-test-gateway-credential-32-bytes");
        var exchangeResp = http.exchange("/internal/v1/security/exchange",
                HttpMethod.POST,
                new HttpEntity<>(Map.of("audience", "catalog"), exchangeHeaders),
                Map.class);
        assertThat(exchangeResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        String catalogScopedJwt = (String) exchangeResp.getBody().get("access_token");
        assertThat(catalogScopedJwt.length()).isLessThanOrEqualTo(1024);
        var exchangedClaims = decoder.decode(catalogScopedJwt);
        assertThat(exchangedClaims.getClaimAsString("accountType")).isEqualTo("BUSINESS");
        assertThat(exchangedClaims.getClaimAsString("kycStatus")).isEqualTo("APPROVED");

        // 6. Verify rich notifications (/api/v1/me/notifications?rich=true) include KYC approval notification
        var bizHeaders = new HttpHeaders();
        bizHeaders.setBearerAuth(bizToken);
        var richNotifs = http.exchange("/api/v1/me/notifications?rich=true", HttpMethod.GET, new HttpEntity<>(null, bizHeaders), Map.class);
        assertThat(richNotifs.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        var notifItems = (List<Map<String, Object>>) richNotifs.getBody().get("items");
        assertThat(notifItems).anyMatch(n -> "KYC".equals(n.get("category")) && "APPROVED".equals(n.get("status_badge")));

        // 7. Verify Admin user search with email (/api/v1/admin/users/search)
        var userSearch = http.exchange("/api/v1/admin/users/search?q=" + bizEmail + "&role=BUSINESS", HttpMethod.GET, new HttpEntity<>(null, adminHeaders), Map.class);
        assertThat(userSearch.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        var foundUsers = (List<Map<String, Object>>) userSearch.getBody().get("items");
        assertThat(foundUsers).hasSize(1);
        assertThat(foundUsers.getFirst().get("email")).isEqualTo(bizEmail.toLowerCase());
    }

    @Test
    void kycUploadUsesTrustedClientIpBucketsDecoupledFromAccount() {
        byte[] pdfBytes = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n".getBytes(StandardCharsets.US_ASCII);
        var filePart = new ByteArrayResource(pdfBytes) {
            @Override public String getFilename() { return "license.pdf"; }
        };
        var body = new LinkedMultiValueMap<String, Object>();
        body.add("file", filePart);

        for (int i = 0; i < 10; i++) {
            var h = new HttpHeaders();
            h.setContentType(MediaType.MULTIPART_FORM_DATA);
            h.set("X-Gateway-Credential", "p02-test-gateway-credential-32-bytes");
            h.set("X-Client-IP", "203.0.113.11");
            var res = http.exchange("/api/v1/auth/kyc-documents", HttpMethod.POST, new HttpEntity<>(body, h), Map.class);
            assertThat(res.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        }

        // 11th request from IP A -> 429
        var ipALimitHeaders = new HttpHeaders();
        ipALimitHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        ipALimitHeaders.set("X-Gateway-Credential", "p02-test-gateway-credential-32-bytes");
        ipALimitHeaders.set("X-Client-IP", "203.0.113.11");
        var limitedRes = http.exchange("/api/v1/auth/kyc-documents", HttpMethod.POST, new HttpEntity<>(body, ipALimitHeaders), Map.class);
        assertThat(limitedRes.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);

        // IP B concurrently still succeeds (201)
        var ipBHeaders = new HttpHeaders();
        ipBHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        ipBHeaders.set("X-Gateway-Credential", "p02-test-gateway-credential-32-bytes");
        ipBHeaders.set("X-Client-IP", "203.0.113.12");
        var ipBRes = http.exchange("/api/v1/auth/kyc-documents", HttpMethod.POST, new HttpEntity<>(body, ipBHeaders), Map.class);
        assertThat(ipBRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);

        // Untrusted spoofed IP A falls back to remoteAddr (still allowed)
        var spoofHeaders = new HttpHeaders();
        spoofHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        spoofHeaders.set("X-Gateway-Credential", "wrong-secret");
        spoofHeaders.set("X-Client-IP", "203.0.113.11");
        var spoofRes = http.exchange("/api/v1/auth/kyc-documents", HttpMethod.POST, new HttpEntity<>(body, spoofHeaders), Map.class);
        assertThat(spoofRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
    }
}
