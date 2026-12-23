package vn.smarttravel.platform.gateway.web;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;
import vn.smarttravel.platform.gateway.config.GatewayRouteProperties;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class ClientIpWebFilter implements WebFilter {
    public static final String CLIENT_IP_ATTR = "smarttravel.clientIp";
    private final byte[] edgeSecret;

    public ClientIpWebFilter(GatewayRouteProperties properties) {
        String secret = properties.edgeSecret() == null ? "" : properties.edgeSecret().trim();
        this.edgeSecret = secret.getBytes(StandardCharsets.UTF_8);
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        String headerIp = exchange.getRequest().getHeaders().getFirst("X-Client-IP");
        String headerSecret = exchange.getRequest().getHeaders().getFirst("X-Edge-Secret");
        String resolvedIp = resolveIp(headerIp, headerSecret, exchange.getRequest().getRemoteAddress());
        exchange.getAttributes().put(CLIENT_IP_ATTR, resolvedIp);

        ServerHttpRequest sanitized = exchange.getRequest().mutate()
                .headers(headers -> {
                    headers.remove("X-Client-IP");
                    headers.remove("X-Edge-Secret");
                    headers.remove("X-SmartTravel-Gateway");
                    headers.remove("X-Gateway-Credential");
                })
                .build();
        return chain.filter(exchange.mutate().request(sanitized).build());
    }

    String resolveIp(String headerIp, String headerSecret, InetSocketAddress remoteAddress) {
        if (edgeSecret.length > 0 && headerSecret != null && isValidIp(headerIp)) {
            byte[] provided = headerSecret.trim().getBytes(StandardCharsets.UTF_8);
            if (MessageDigest.isEqual(edgeSecret, provided)) {
                return headerIp.trim();
            }
        }
        if (remoteAddress == null) return "unknown";
        if (remoteAddress.getAddress() != null) return remoteAddress.getAddress().getHostAddress();
        String host = remoteAddress.getHostString();
        return (host == null || host.isBlank()) ? "unknown" : host;
    }

    static boolean isValidIp(String value) {
        if (value == null) return false;
        String trimmed = value.trim();
        return !trimmed.isEmpty() && trimmed.length() <= 64 && trimmed.matches("[0-9a-fA-F:.]+");
    }
}
