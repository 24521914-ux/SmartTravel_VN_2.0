package vn.smarttravel.catalog.contribute.controller;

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
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.smarttravel.catalog.contribute.dto.AdminPlaceStatusPatchRequest;
import vn.smarttravel.catalog.contribute.dto.ApprovePlaceRequest;
import vn.smarttravel.catalog.contribute.dto.PlaceContributeRequest;
import vn.smarttravel.catalog.contribute.service.PlaceContributeService;
import vn.smarttravel.catalog.infrastructure.persistence.service.IdempotencyService;
import vn.smarttravel.catalog.shared.web.VersionHeaders;

@RestController
public class PlaceContributeController {
    private final PlaceContributeService service;
    private final IdempotencyService idempotency;

    public PlaceContributeController(PlaceContributeService service, IdempotencyService idempotency) {
        this.service = service;
        this.idempotency = idempotency;
    }

    @PostMapping(value = "/api/v1/places/contribute/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> uploadContributeFile(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "kind", required = false, defaultValue = "IMAGE") String kind) throws IOException {
        return service.uploadFile(jwt, file.getBytes(), file.getContentType(), file.getOriginalFilename(), kind);
    }

    @GetMapping("/api/v1/contribute-files/{id}")
    public ResponseEntity<byte[]> readPublicImage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID fileId) {
        var file = service.readPublicImage(jwt, fileId);
        CacheControl cache = file.publicVisible()
                ? CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic()
                : CacheControl.noStore().cachePrivate();
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(file.mimeType()))
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(cache)
                .body(file.bytes());
    }

    @GetMapping("/api/v1/contribute-licenses/{id}")
    public ResponseEntity<byte[]> readLicenseDocument(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID fileId) {
        var file = service.readLicenseDocument(jwt, fileId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(file.mimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(file.filename()).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; sandbox")
                .cacheControl(CacheControl.noStore())
                .body(file.bytes());
    }

    @PostMapping("/api/v1/places/contribute")
    @ResponseStatus(HttpStatus.CREATED)
    public Object contributePlace(
            @AuthenticationPrincipal Jwt jwt,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @Valid @RequestBody PlaceContributeRequest body) {
        if (key != null && !key.isBlank()) {
            var requestMap = new java.util.LinkedHashMap<String, Object>();
            requestMap.put("name", body.name());
            requestMap.put("address", body.address());
            requestMap.put("googleMapsUrl", body.googleMapsUrl());
            requestMap.put("latitude", body.latitude());
            requestMap.put("longitude", body.longitude());
            requestMap.put("geographicUnitId", body.geographicUnitId());
            requestMap.put("businessCategory", body.businessCategory());
            requestMap.put("categoryIds", body.categoryIds());
            requestMap.put("services", body.services());
            requestMap.put("description", body.description());
            requestMap.put("branchLicenseUrl", body.branchLicenseUrl());
            requestMap.put("imageUrls", body.imageUrls());
            requestMap.put("price", body.price());
            return idempotency.execute(
                    jwt.getSubject(),
                    "contribute-place",
                    key,
                    requestMap,
                    () -> service.contribute(jwt, body));
        }
        return service.contribute(jwt, body);
    }

    @GetMapping({"/api/v1/places/contribute/mine", "/api/v1/me/place-contributions"})
    public Map<String, Object> myContributions(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "limit", required = false, defaultValue = "50") int limit) {
        return service.myContributions(jwt, limit);
    }

    @GetMapping("/api/v1/admin/places/contributions")
    public Map<String, Object> adminListContributions(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "status", required = false, defaultValue = "PENDING_APPROVAL") String status,
            @RequestParam(value = "authorType", required = false) String authorType,
            @RequestParam(value = "hasBranchLicense", required = false) Boolean hasBranchLicense,
            @RequestParam(value = "limit", required = false, defaultValue = "50") int limit) {
        return service.adminListContributions(jwt, status, authorType, hasBranchLicense, limit);
    }

    @PatchMapping("/api/v1/admin/places/{id}/approve")
    public ResponseEntity<Map<String, Object>> adminQuickEditAndApprove(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID placeId,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @Valid @RequestBody(required = false) ApprovePlaceRequest body) {
        Long expectedVersion = (ifMatch == null || ifMatch.isBlank()) ? null : VersionHeaders.parse(ifMatch);
        var updated = service.adminQuickEditAndApprove(jwt, placeId, expectedVersion, body);
        return ResponseEntity.ok()
                .eTag("\"" + updated.get("version") + "\"")
                .body(updated);
    }

    @PatchMapping("/api/v1/admin/places/{id}/status")
    public ResponseEntity<Map<String, Object>> adminUpdatePlaceStatus(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable("id") UUID placeId,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @Valid @RequestBody AdminPlaceStatusPatchRequest body) {
        Long expectedVersion = (ifMatch == null || ifMatch.isBlank()) ? null : VersionHeaders.parse(ifMatch);
        var updated = service.adminUpdatePlaceStatus(jwt, placeId, expectedVersion, body);
        return ResponseEntity.ok()
                .eTag("\"" + updated.get("version") + "\"")
                .body(updated);
    }
}
