package vn.smarttravel.identity.shared.web;

import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Trusts X-Client-IP only when X-Gateway-Credential matches the configured gateway secret. */
@Component
public class ClientIpResolver {
    private final byte[] gatewaySecret;

    public ClientIpResolver(@Value("${identity.gateway-exchange-secret:}") String gatewaySecret) {
        String normalized = gatewaySecret == null ? "" : gatewaySecret.trim();
        this.gatewaySecret = normalized.getBytes(StandardCharsets.UTF_8);
    }

    public String resolve(HttpServletRequest request) {
        String credential = request.getHeader("X-Gateway-Credential");
        String forwardedIp = request.getHeader("X-Client-IP");
        if (gatewaySecret.length >= 32 && credential != null && isValidIp(forwardedIp)) {
            byte[] provided = credential.trim().getBytes(StandardCharsets.UTF_8);
            if (MessageDigest.isEqual(gatewaySecret, provided)) {
                return forwardedIp.trim();
            }
        }
        return request.getRemoteAddr();
    }

    static boolean isValidIp(String value) {
        if (value == null) return false;
        String trimmed = value.trim();
        return !trimmed.isEmpty() && trimmed.length() <= 64 && trimmed.matches("[0-9a-fA-F:.]+");
    }
}
