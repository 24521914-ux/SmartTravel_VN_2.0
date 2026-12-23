package vn.smarttravel.identity.shared.web;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.assertj.core.api.Assertions.assertThat;

class ClientIpResolverTests {
    private static final String SECRET = "identity-gateway-secret-32-bytes!";

    @Test
    void acceptsForwardedIpOnlyWithValidGatewayCredential() {
        var resolver = new ClientIpResolver(SECRET);

        var trusted = new MockHttpServletRequest();
        trusted.setRemoteAddr("10.0.0.5");
        trusted.addHeader("X-Gateway-Credential", SECRET);
        trusted.addHeader("X-Client-IP", "203.0.113.42");
        assertThat(resolver.resolve(trusted)).isEqualTo("203.0.113.42");

        var wrongSecret = new MockHttpServletRequest();
        wrongSecret.setRemoteAddr("10.0.0.5");
        wrongSecret.addHeader("X-Gateway-Credential", "wrong-secret-value-32-bytes-long!");
        wrongSecret.addHeader("X-Client-IP", "203.0.113.42");
        assertThat(resolver.resolve(wrongSecret)).isEqualTo("10.0.0.5");

        var invalidIp = new MockHttpServletRequest();
        invalidIp.setRemoteAddr("10.0.0.5");
        invalidIp.addHeader("X-Gateway-Credential", SECRET);
        invalidIp.addHeader("X-Client-IP", "203.0.113.42, evil");
        assertThat(resolver.resolve(invalidIp)).isEqualTo("10.0.0.5");

        var shortConfig = new ClientIpResolver("too-short");
        assertThat(shortConfig.resolve(trusted)).isEqualTo("10.0.0.5");
    }
}
