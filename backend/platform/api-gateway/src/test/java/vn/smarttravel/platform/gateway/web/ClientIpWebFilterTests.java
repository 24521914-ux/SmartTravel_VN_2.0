package vn.smarttravel.platform.gateway.web;

import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;
import vn.smarttravel.platform.gateway.config.GatewayRouteProperties;
import static org.assertj.core.api.Assertions.assertThat;

class ClientIpWebFilterTests {
    private static final String EDGE_SECRET = "edge-secret-fixture-value-123456";
    private static final String GW_CREDENTIAL = "gateway-credential-fixture-32-bytes!";

    @Test
    void trustsForwardedIpOnlyWithMatchingEdgeSecretAndStripsClientHeaders() {
        var props = new GatewayRouteProperties(Map.of(), null, null, null, EDGE_SECRET, null);
        var filter = new ClientIpWebFilter(props);
        var forwarding = new ClientIpForwardingGlobalFilter(GW_CREDENTIAL);

        var validExchange = MockServerWebExchange.from(MockServerHttpRequest.get("/api/identity/api/v1/auth/login")
                .remoteAddress(new InetSocketAddress("10.0.0.1", 12345))
                .header("X-Edge-Secret", EDGE_SECRET)
                .header("X-Client-IP", "203.0.113.10")
                .header("X-SmartTravel-Gateway", "spoof")
                .header("X-Gateway-Credential", "spoof-cred"));

        AtomicReference<ServerWebExchange> afterWeb = new AtomicReference<>();
        filter.filter(validExchange, ex -> { afterWeb.set(ex); return ex.getResponse().setComplete(); }).block();
        assertThat((Object) afterWeb.get().getAttribute(ClientIpWebFilter.CLIENT_IP_ATTR)).isEqualTo("203.0.113.10");
        assertThat(afterWeb.get().getRequest().getHeaders().getFirst("X-Edge-Secret")).isNull();
        assertThat(afterWeb.get().getRequest().getHeaders().getFirst("X-Client-IP")).isNull();
        assertThat(afterWeb.get().getRequest().getHeaders().getFirst("X-SmartTravel-Gateway")).isNull();
        assertThat(afterWeb.get().getRequest().getHeaders().getFirst("X-Gateway-Credential")).isNull();

        AtomicReference<ServerWebExchange> afterGlobal = new AtomicReference<>();
        forwarding.filter(afterWeb.get(), ex -> { afterGlobal.set(ex); return ex.getResponse().setComplete(); }).block();
        assertThat(afterGlobal.get().getRequest().getHeaders().getFirst("X-Client-IP")).isEqualTo("203.0.113.10");
        assertThat(afterGlobal.get().getRequest().getHeaders().getFirst("X-Gateway-Credential")).isEqualTo(GW_CREDENTIAL);

        // Wrong edge secret -> falls back to remoteAddress
        var spoofExchange = MockServerWebExchange.from(MockServerHttpRequest.get("/api/catalog/api/v1/places")
                .remoteAddress(new InetSocketAddress("198.51.100.7", 54321))
                .header("X-Edge-Secret", "wrong-secret")
                .header("X-Client-IP", "203.0.113.99"));
        AtomicReference<ServerWebExchange> afterSpoof = new AtomicReference<>();
        filter.filter(spoofExchange, ex -> { afterSpoof.set(ex); return ex.getResponse().setComplete(); }).block();
        assertThat((Object) afterSpoof.get().getAttribute(ClientIpWebFilter.CLIENT_IP_ATTR)).isEqualTo("198.51.100.7");

        // Non-identity routes NEVER receive X-Gateway-Credential
        AtomicReference<ServerWebExchange> afterCatalogForward = new AtomicReference<>();
        forwarding.filter(afterSpoof.get(), ex -> { afterCatalogForward.set(ex); return ex.getResponse().setComplete(); }).block();
        assertThat(afterCatalogForward.get().getRequest().getHeaders().getFirst("X-Client-IP")).isEqualTo("198.51.100.7");
        assertThat(afterCatalogForward.get().getRequest().getHeaders().getFirst("X-Gateway-Credential")).isNull();
    }
}
