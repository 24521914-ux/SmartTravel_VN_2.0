package vn.smarttravel.platform.gateway.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/** Forwards verified client IP downstream after PrincipalExchangeFilter strips gateway headers. */
@Component
public class ClientIpForwardingGlobalFilter implements GlobalFilter, Ordered {
    private final String gatewayCredential;

    public ClientIpForwardingGlobalFilter(@Value("${gateway.exchange-secret:}") String gatewayCredential) {
        this.gatewayCredential = gatewayCredential == null ? "" : gatewayCredential.trim();
    }

    @Override
    public int getOrder() {
        return -50;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        Object attr = exchange.getAttribute(ClientIpWebFilter.CLIENT_IP_ATTR);
        if (!(attr instanceof String clientIp) || clientIp.isBlank()) {
            return chain.filter(exchange);
        }
        String path = exchange.getRequest().getPath().value();
        boolean identityRoute = path.startsWith("/api/identity/");
        ServerHttpRequest mutated = exchange.getRequest().mutate()
                .headers(headers -> {
                    headers.set("X-Client-IP", clientIp);
                    if (identityRoute && !gatewayCredential.isEmpty()) {
                        headers.set("X-Gateway-Credential", gatewayCredential);
                    } else {
                        headers.remove("X-Gateway-Credential");
                    }
                })
                .build();
        return chain.filter(exchange.mutate().request(mutated).build());
    }
}
