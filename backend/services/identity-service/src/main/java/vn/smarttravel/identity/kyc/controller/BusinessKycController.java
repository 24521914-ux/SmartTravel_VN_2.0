package vn.smarttravel.identity.kyc.controller;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.smarttravel.identity.auth.service.AuthRateLimit;
import vn.smarttravel.identity.kyc.dto.UpdateKycStatusRequest;
import vn.smarttravel.identity.kyc.service.BusinessKycService;
import vn.smarttravel.identity.shared.web.ClientIpResolver;

@RestController
public class BusinessKycController {
    private final BusinessKycService service;
    private final AuthRateLimit limits;
    private final ClientIpResolver clientIpResolver;

    public BusinessKycController(BusinessKycService service, AuthRateLimit limits) {
        this(service, limits, new ClientIpResolver(""));
    }

    @org.springframework.beans.factory.annotation.Autowired
    public BusinessKycController(BusinessKycService service, AuthRateLimit limits, ClientIpResolver clientIpResolver) {
        this.service = service;
        this.limits = limits;
        this.clientIpResolver = clientIpResolver == null ? new ClientIpResolver("") : clientIpResolver;
    }

    @PostMapping(value = "/api/v1/auth/kyc-documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> uploadKycDocument(
            @RequestParam("file") MultipartFile file,
            HttpServletRequest request) throws IOException {
        limits.checkKycUpload(clientIpResolver.resolve(request));
        var uploaded = service.uploadKycDocument(file.getBytes(), file.getContentType(), file.getOriginalFilename());
        return ResponseEntity.status(HttpStatus.CREATED).body(uploaded);
    }

    @GetMapping({"/api/v1/kyc-documents/{id}", "/api/v1/admin/kyc-documents/{id}"})
    public ResponseEntity<byte[]> readKycDocument(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID documentId) {
        var doc = service.readDocument(jwt, documentId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(doc.mimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(doc.filename()).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'")
                .cacheControl(CacheControl.noStore())
                .body(doc.bytes());
    }

    @GetMapping("/api/v1/me/kyc-status")
    public Map<String, Object> myKycStatus(@AuthenticationPrincipal Jwt jwt) {
        return service.myKycStatus(jwt);
    }

    @GetMapping("/internal/v1/users/{user_id}/kyc-status")
    public Map<String, Object> internalKycStatus(@PathVariable("user_id") UUID userId) {
        return service.internalKycStatus(userId);
    }

    @GetMapping("/api/v1/admin/businesses")
    public Map<String, Object> listBusinesses(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "status", required = false, defaultValue = "PENDING") String status,
            @RequestParam(value = "limit", required = false, defaultValue = "50") int limit) {
        return service.listBusinesses(jwt, status, limit);
    }

    @PatchMapping("/api/v1/admin/businesses/{id}/kyc-status")
    public ResponseEntity<Map<String, Object>> updateKycStatus(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID id,
            @Valid @RequestBody UpdateKycStatusRequest body) {
        var updated = service.reviewBusinessKyc(jwt, id, body);
        return ResponseEntity.ok()
                .eTag("\"" + updated.get("version") + "\"")
                .body(updated);
    }
}
