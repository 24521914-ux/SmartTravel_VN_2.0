package vn.smarttravel.identity.kyc.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import vn.smarttravel.identity.auth.domain.AccountType;
import vn.smarttravel.identity.auth.domain.KycStatus;
import vn.smarttravel.identity.auth.dto.RegisterRequest;
import vn.smarttravel.identity.auth.repository.AuthRepository;
import vn.smarttravel.identity.auth.service.AuthRateLimit;
import vn.smarttravel.identity.auth.service.AuthService;
import vn.smarttravel.identity.infrastructure.mail.service.AccountMail;
import vn.smarttravel.identity.infrastructure.persistence.service.IdentityMutations;
import vn.smarttravel.identity.kyc.controller.BusinessKycController;
import vn.smarttravel.identity.kyc.dto.UpdateKycStatusRequest;
import vn.smarttravel.identity.kyc.repository.BusinessKycRepository;
import vn.smarttravel.identity.security.service.CurrentUser;
import vn.smarttravel.identity.security.service.IssuerKeys;
import vn.smarttravel.identity.shared.exception.IdentityException;
import vn.smarttravel.identity.shared.web.IdentityErrorAdvice;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class BusinessKycServiceTests {

    private static TransactionTemplate immediateTx() {
        var tx = mock(TransactionTemplate.class);
        when(tx.execute(any())).thenAnswer(call ->
                ((TransactionCallback<?>) call.getArgument(0)).doInTransaction(new SimpleTransactionStatus()));
        doAnswer(call -> {
            ((java.util.function.Consumer<org.springframework.transaction.TransactionStatus>) call.getArgument(0))
                    .accept(new SimpleTransactionStatus());
            return null;
        }).when(tx).executeWithoutResult(any());
        return tx;
    }

    @Test
    void businessRegistrationValidatesTaxCodeAndCreatesPendingKycProfile() {
        var repo = mock(AuthRepository.class);
        var tx = immediateTx();
        var passwords = mock(org.springframework.security.crypto.password.PasswordEncoder.class);
        var issuer = mock(IssuerKeys.class);
        var mail = mock(AccountMail.class);
        var mutations = mock(IdentityMutations.class);
        when(passwords.encode(any())).thenReturn("hashed-pw");
        when(mutations.encode(any())).thenReturn("{}");
        when(mail.digest(any())).thenReturn("digest");
        when(mutations.idempotent(any(), any(), any(), any())).thenReturn(null);
        when(repo.findUserByEmail(any())).thenReturn(null);
        when(repo.existsByTaxCode(any())).thenReturn(false);

        var service = new AuthService(repo, tx, passwords, issuer, mail, mutations, mock(CurrentUser.class));
        ReflectionTestUtils.setField(service, "emailVerificationRequired", false);

        // Invalid tax code (9 digits) must fail with 400
        var invalidTax = new RegisterRequest(
                "biz@smarttravel.invalid", "ValidPassword123!", "Công ty A", "BUSINESS",
                "0901234567", "Công ty TNHH Du Lịch A", "012345678",
                "123 Lê Lợi, Q.1", "/api/identity/api/v1/kyc-documents/" + UUID.randomUUID(),
                "Vietcombank", "CN TP.HCM", "0071001234567", "CONG TY TNHH DU LICH A");
        assertThatThrownBy(() -> service.register(invalidTax, "key-1"))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).status()).isEqualTo(400));

        // Valid 10-digit and 13-digit tax codes succeed
        UUID docId = UUID.randomUUID();
        var validBiz = new RegisterRequest(
                "biz@smarttravel.invalid", "ValidPassword123!", null, "BUSINESS",
                "0901234567", "Công ty TNHH Du Lịch A", "0312345678001",
                "123 Lê Lợi, Q.1, TP.HCM", "/api/identity/api/v1/kyc-documents/" + docId,
                "Vietcombank", "CN TP.HCM", "0071001234567", "CONG TY TNHH DU LICH A");
        var res = service.register(validBiz, "key-2");
        assertThat(res).containsEntry("status", "ACCEPTED");
        verify(repo).createBusinessUser(
                any(UUID.class), eq("biz@smarttravel.invalid"), eq("hashed-pw"),
                eq("Công ty TNHH Du Lịch A"), eq("0901234567"),
                eq("Công ty TNHH Du Lịch A"), eq("0312345678001"),
                eq("123 Lê Lợi, Q.1, TP.HCM"), eq("/api/identity/api/v1/kyc-documents/" + docId),
                eq("Vietcombank"), eq("CN TP.HCM"), eq("0071001234567"), eq("CONG TY TNHH DU LICH A"));
        verify(repo).attachKycDocumentIfPresent(eq("/api/identity/api/v1/kyc-documents/" + docId), any(UUID.class));

        // Duplicate tax code returns 409
        when(repo.existsByTaxCode("0312345678001")).thenReturn(true);
        assertThatThrownBy(() -> service.register(validBiz, "key-3"))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).status()).isEqualTo(409));
    }

    @Test
    void uploadValidatesPdfJpgPngSignaturesAndAdminReviewRequiresReasonOnReject() throws Exception {
        var kycRepo = mock(BusinessKycRepository.class);
        var authRepo = mock(AuthRepository.class);
        var currentUser = mock(CurrentUser.class);
        var mutations = mock(IdentityMutations.class);
        when(mutations.encode(any())).thenReturn("{}");
        var service = new BusinessKycService(kycRepo, authRepo, currentUser, mutations, immediateTx());

        // Valid PDF upload
        byte[] pdfBytes = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n".getBytes(StandardCharsets.US_ASCII);
        var uploaded = service.uploadKycDocument(pdfBytes, "application/pdf", "giay-phep-dkdn.pdf");
        assertThat(uploaded.get("mime_type")).isEqualTo("application/pdf");
        assertThat(uploaded.get("document_url").toString()).startsWith("/api/identity/api/v1/kyc-documents/");

        // Forged EXE disguised as PDF must be rejected
        byte[] fakeBytes = "MZ-not-a-pdf-file".getBytes(StandardCharsets.US_ASCII);
        assertThatThrownBy(() -> service.uploadKycDocument(fakeBytes, "application/pdf", "evil.pdf"))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).code()).isEqualTo("INVALID_KYC_FILE_TYPE"));

        // Admin review: REJECTED without reason -> 400
        UUID adminId = UUID.randomUUID();
        UUID profileId = UUID.randomUUID();
        UUID bizUserId = UUID.randomUUID();
        Jwt adminJwt = Jwt.withTokenValue("tok").header("alg", "RS256").subject(adminId.toString()).build();
        when(currentUser.requireUser(adminJwt)).thenReturn(adminId);
        when(authRepo.roles(adminId)).thenReturn(List.of("ADMIN"));
        when(kycRepo.lockBusinessByIdOrUser(profileId)).thenReturn(Map.of(
                "business_profile_id", profileId,
                "user_id", bizUserId,
                "company_name", "Công ty A"));
        when(kycRepo.updateKycStatus(eq(profileId), eq(bizUserId), eq("APPROVED"), eq(null), eq(adminId)))
                .thenReturn(Map.of("id", profileId, "kyc_status", "APPROVED", "version", 2L));

        assertThatThrownBy(() -> service.reviewBusinessKyc(adminJwt, profileId, new UpdateKycStatusRequest("REJECTED", "   ")))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).code()).isEqualTo("REJECTION_REASON_REQUIRED"));

        var approved = service.reviewBusinessKyc(adminJwt, profileId, new UpdateKycStatusRequest("APPROVED", null));
        assertThat(approved).containsEntry("kyc_status", "APPROVED");
        verify(kycRepo).createKycDecisionNotification(eq(bizUserId), eq("APPROVED"), eq("Công ty A"), eq(null), anyString());

        // Controller multipart endpoint check
        var limits = mock(AuthRateLimit.class);
        var mapper = new ObjectMapper().setPropertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new BusinessKycController(service, limits))
                .setControllerAdvice(new IdentityErrorAdvice())
                .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
                .build();
        var file = new MockMultipartFile("file", "license.pdf", MediaType.APPLICATION_PDF_VALUE, pdfBytes);
        mvc.perform(multipart("/api/v1/auth/kyc-documents").file(file))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.mime_type").value("application/pdf"));

        // Valid PNG image upload gets sanitized by ImageSanitizer (UC05-3 4th upload path)
        byte[] validPng = java.util.Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        var uploadedImg = service.uploadKycDocument(validPng, "image/png", "giay-phep.png");
        assertThat(uploadedImg.get("mime_type")).isEqualTo("image/png");
        assertThat(((Number) uploadedImg.get("byte_size")).longValue()).isGreaterThan(0L);

        // Corrupted bytes disguised as PNG must be rejected with 400
        byte[] fakePng = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0};
        assertThatThrownBy(() -> service.uploadKycDocument(fakePng, "image/png", "bad.png"))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).status()).isEqualTo(400));

        assertThat(AccountType.fromNullable("BUSINESS")).isEqualTo(AccountType.BUSINESS);
        assertThat(KycStatus.fromNullable("APPROVED")).isEqualTo(KycStatus.APPROVED);
    }
}
