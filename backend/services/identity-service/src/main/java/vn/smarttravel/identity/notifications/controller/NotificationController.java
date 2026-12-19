package vn.smarttravel.identity.notifications.controller;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import vn.smarttravel.identity.notifications.service.NotificationService;
import vn.smarttravel.identity.shared.exception.IdentityException;
import vn.smarttravel.identity.shared.web.RequestHeaders;

@RestController
public class NotificationController {
    private final NotificationService service;
    private final String internalSecret;

    public NotificationController(
            NotificationService service,
            @Value("${identity.gateway-exchange-secret:}") String internalSecret) {
        this.service = service;
        this.internalSecret = internalSecret == null ? "" : internalSecret;
    }

    @GetMapping("/api/v1/me/notifications")
    Map<String,Object> list(@AuthenticationPrincipal Jwt jwt,
                            @RequestParam(required=false) String cursor,
                            @RequestParam(defaultValue="20") int limit,
                            @RequestParam(defaultValue="false") boolean rich) {
        if (rich) {
            return service.listRich(jwt, limit);
        }
        return service.list(jwt, cursor, limit);
    }

    @PatchMapping("/api/v1/me/notifications/{notification_id}/read")
    ResponseEntity<?> read(@AuthenticationPrincipal Jwt jwt, @PathVariable("notification_id") UUID id,
                          @RequestHeader(value="Idempotency-Key",required=false) String key) {
        var result=service.read(jwt,id,RequestHeaders.idempotency(key));
        return ResponseEntity.ok().eTag("\""+result.get("version")+"\"").body(result);
    }

    @PostMapping("/internal/v1/notifications")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,Object> createInternal(
            @RequestHeader(value="X-Internal-Secret", required=false) String providedSecret,
            @RequestBody Map<String,Object> body) {
        if (internalSecret.isBlank() || providedSecret == null
                || !MessageDigest.isEqual(
                        internalSecret.getBytes(StandardCharsets.UTF_8),
                        providedSecret.getBytes(StandardCharsets.UTF_8))) {
            throw IdentityException.unauthorized();
        }
        Object rawUserId = body.get("user_id");
        if (rawUserId == null || String.valueOf(rawUserId).isBlank()) {
            throw new IdentityException(400, "INVALID_INPUT", "user_id is required");
        }
        UUID userId;
        try {
            userId = UUID.fromString(String.valueOf(rawUserId).trim());
        } catch (IllegalArgumentException error) {
            throw new IdentityException(400, "INVALID_INPUT", "Invalid user_id UUID");
        }
        String type = Objects.toString(body.get("notification_type"), "SYSTEM_NOTIFICATION");
        @SuppressWarnings("unchecked")
        Map<String,Object> payload = body.get("payload") instanceof Map<?,?> m
                ? (Map<String,Object>) m
                : body;
        return service.createInternal(userId, type, payload);
    }
}
