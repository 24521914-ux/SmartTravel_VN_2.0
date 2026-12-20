package vn.smarttravel.identity.auth.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.googleapis.auth.oauth2.GooglePublicKeysManager;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.smarttravel.identity.shared.exception.IdentityException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Real cryptographic and HTTP integration tests for DefaultSocialTokenVerifier (no mocked verifier).
 * Uses local RSA 2048 + X.509/JWKS HttpServer for Google and local Graph API HttpServer for Facebook.
 */
class DefaultSocialTokenVerifierTests {
    private final ObjectMapper json = new ObjectMapper();
    private HttpServer server;
    private final AtomicInteger fbDebugStatus = new AtomicInteger(200);
    private final AtomicReference<String> fbDebugBody = new AtomicReference<>("{\"data\":{\"is_valid\":true,\"app_id\":\"fb-app-1\"}}");
    private final AtomicInteger fbMeStatus = new AtomicInteger(200);
    private final AtomicReference<String> fbMeBody = new AtomicReference<>("{\"id\":\"fb-user-1\",\"name\":\"Facebook User\",\"email\":\"fb@example.invalid\"}");
    private final AtomicInteger fbMeCalls = new AtomicInteger(0);
    private final AtomicInteger googleCertsStatus = new AtomicInteger(200);
    private final AtomicReference<String> googleCertsBody = new AtomicReference<>("{}");

    @BeforeEach
    void setUp() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/google/certs", exchange -> {
            byte[] bytes = googleCertsBody.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.getResponseHeaders().add("Cache-Control", "max-age=60");
            exchange.sendResponseHeaders(googleCertsStatus.get(), bytes.length);
            try (var os = exchange.getResponseBody()) { os.write(bytes); }
        });
        server.createContext("/debug_token", exchange -> {
            byte[] bytes = fbDebugBody.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(fbDebugStatus.get(), bytes.length);
            try (var os = exchange.getResponseBody()) { os.write(bytes); }
        });
        server.createContext("/me", exchange -> {
            fbMeCalls.incrementAndGet();
            byte[] bytes = fbMeBody.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(fbMeStatus.get(), bytes.length);
            try (var os = exchange.getResponseBody()) { os.write(bytes); }
        });
        server.start();
    }

    @AfterEach
    void tearDown() {
        if (server != null) server.stop(0);
    }

    private String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private static String signGoogleToken(RSAKey key, String iss, String aud, String sub, String email, boolean verified, Instant exp) throws Exception {
        var claims = new JWTClaimsSet.Builder()
                .issuer(iss)
                .audience(List.of(aud))
                .subject(sub)
                .issueTime(Date.from(Instant.now().minusSeconds(10)))
                .expirationTime(Date.from(exp))
                .claim("email", email)
                .claim("email_verified", verified)
                .claim("name", "Google Tester")
                .build();
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(), claims);
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }

    private DefaultSocialTokenVerifier googleVerifier(String clientId, String certsUrl) {
        var keysManager = new GooglePublicKeysManager.Builder(new NetHttpTransport(), GsonFactory.getDefaultInstance())
                .setPublicCertsEncodedUrl(certsUrl)
                .build();
        var verifier = new GoogleIdTokenVerifier.Builder(keysManager)
                .setAudience(Collections.singletonList(clientId))
                .build();
        return new DefaultSocialTokenVerifier(clientId, "", "", baseUrl(), verifier, json);
    }

    @Test
    void googleRs256VerificationRejectsBadAudienceExpiredBadSignatureAndUnconfigured() throws Exception {
        var key = new RSAKeyGenerator(2048).keyID("kid-1").generate();
        var otherKey = new RSAKeyGenerator(2048).keyID("kid-1").generate();
        // Serve self-signed cert in Google X.509 PEM map format expected by GooglePublicKeysManager
        String certPem = selfSignedPem(key);
        googleCertsBody.set(json.writeValueAsString(Map.of("kid-1", certPem)));

        var verifier = googleVerifier("client-1.apps.googleusercontent.com", baseUrl() + "/google/certs");

        // Happy path
        String validToken = signGoogleToken(key, "https://accounts.google.com", "client-1.apps.googleusercontent.com",
                "sub-123", "user@gmail.com", true, Instant.now().plusSeconds(300));
        var profile = verifier.verifyGoogle(validToken);
        assertThat(profile.provider()).isEqualTo("GOOGLE");
        assertThat(profile.providerUserId()).isEqualTo("sub-123");
        assertThat(profile.email()).isEqualTo("user@gmail.com");
        assertThat(profile.emailVerified()).isTrue();

        // Wrong audience -> 401
        String wrongAud = signGoogleToken(key, "https://accounts.google.com", "other-client.apps.googleusercontent.com",
                "sub-123", "user@gmail.com", true, Instant.now().plusSeconds(300));
        assertThatThrownBy(() -> verifier.verifyGoogle(wrongAud))
                .isInstanceOf(IdentityException.class)
                .extracting("status").isEqualTo(401);

        // Expired token -> 401
        String expired = signGoogleToken(key, "https://accounts.google.com", "client-1.apps.googleusercontent.com",
                "sub-123", "user@gmail.com", true, Instant.now().minusSeconds(600));
        assertThatThrownBy(() -> verifier.verifyGoogle(expired))
                .isInstanceOf(IdentityException.class)
                .extracting("status").isEqualTo(401);

        // Wrong signature -> 401
        String badSig = signGoogleToken(otherKey, "https://accounts.google.com", "client-1.apps.googleusercontent.com",
                "sub-123", "user@gmail.com", true, Instant.now().plusSeconds(300));
        assertThatThrownBy(() -> verifier.verifyGoogle(badSig))
                .isInstanceOf(IdentityException.class)
                .extracting("status").isEqualTo(401);

        // Unconfigured Google client -> 503 SOCIAL_PROVIDER_NOT_CONFIGURED
        var unconfigured = new DefaultSocialTokenVerifier("", "", "", baseUrl(), null, json);
        assertThatThrownBy(() -> unconfigured.verifyGoogle(validToken))
                .isInstanceOf(IdentityException.class)
                .hasMessage("SOCIAL_PROVIDER_NOT_CONFIGURED");
    }

    @Test
    void facebookGraphVerifiesDebugTokenOwnershipAndHandlesErrorsWithoutLeakingSecrets() {
        var verifier = new DefaultSocialTokenVerifier("", "fb-app-1", "super-secret-fb-key", baseUrl(), null, json);

        // Happy path with debug_token + /me
        var profile = verifier.verifyFacebook("valid-fb-token");
        assertThat(profile.provider()).isEqualTo("FACEBOOK");
        assertThat(profile.providerUserId()).isEqualTo("fb-user-1");
        assertThat(profile.email()).isEqualTo("fb@example.invalid");
        assertThat(profile.emailVerified()).isTrue();
        assertThat(fbMeCalls.get()).isEqualTo(1);

        // Invalid ownership -> 401 and does NOT call /me
        fbDebugBody.set("{\"data\":{\"is_valid\":false,\"app_id\":\"fb-app-1\"}}");
        assertThatThrownBy(() -> verifier.verifyFacebook("bad-fb-token"))
                .isInstanceOf(IdentityException.class)
                .hasMessageNotContaining("super-secret-fb-key")
                .extracting("status").isEqualTo(401);
        assertThat(fbMeCalls.get()).isEqualTo(1);

        // App ID mismatch -> 401
        fbDebugBody.set("{\"data\":{\"is_valid\":true,\"app_id\":\"other-app\"}}");
        assertThatThrownBy(() -> verifier.verifyFacebook("wrong-app-token"))
                .isInstanceOf(IdentityException.class)
                .extracting("status").isEqualTo(401);
        assertThat(fbMeCalls.get()).isEqualTo(1);

        // Upstream 500 -> 503 SOCIAL_PROVIDER_UNAVAILABLE without leaking secret
        fbDebugStatus.set(500);
        assertThatThrownBy(() -> verifier.verifyFacebook("err-token"))
                .isInstanceOf(IdentityException.class)
                .hasMessage("SOCIAL_PROVIDER_UNAVAILABLE")
                .hasMessageNotContaining("super-secret-fb-key");

        // Unconfigured Facebook -> 503 SOCIAL_PROVIDER_NOT_CONFIGURED
        var unconfigured = new DefaultSocialTokenVerifier("", "", "", baseUrl(), null, json);
        assertThatThrownBy(() -> unconfigured.verifyFacebook("any"))
                .isInstanceOf(IdentityException.class)
                .hasMessage("SOCIAL_PROVIDER_NOT_CONFIGURED");
    }

    /** Generates a minimal valid self-signed DER X.509 certificate PEM for the RSA test key using keytool. */
    private static String selfSignedPem(RSAKey rsaKey) throws Exception {
        // Minimal self-signed X.509 v1 certificate signed with SHA256withRSA (pure JDK ASN.1 DER, zero external deps).
        var pubEncoded = rsaKey.toRSAPublicKey().getEncoded();
        var privKey = rsaKey.toRSAPrivateKey();
        byte[] serial = derInteger(BigInteger.valueOf(System.currentTimeMillis()));
        byte[] sigAlg = derSequence(
                derOid("1.2.840.113549.1.1.11"), // sha256WithRSAEncryption
                new byte[]{0x05, 0x00});
        byte[] cn = derSequence(derSet(derSequence(derOid("2.5.4.3"), derUtf8("google-test"))));
        byte[] validity = derSequence(derUtcTime("250101000000Z"), derUtcTime("350101000000Z"));
        byte[] tbs = derSequence(serial, sigAlg, cn, validity, cn, pubEncoded);
        var signer = java.security.Signature.getInstance("SHA256withRSA");
        signer.initSign(privKey);
        signer.update(tbs);
        byte[] signature = signer.sign();
        byte[] certDer = derSequence(tbs, sigAlg, derBitString(signature));
        String b64 = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.UTF_8)).encodeToString(certDer);
        return "-----BEGIN CERTIFICATE-----\n" + b64 + "\n-----END CERTIFICATE-----\n";
    }

    private static byte[] derWrap(int tag, byte[] content) {
        var out = new ByteArrayOutputStream();
        out.write(tag);
        int len = content.length;
        if (len < 128) {
            out.write(len);
        } else if (len < 256) {
            out.write(0x81); out.write(len);
        } else {
            out.write(0x82); out.write((len >> 8) & 0xFF); out.write(len & 0xFF);
        }
        out.writeBytes(content);
        return out.toByteArray();
    }
    private static byte[] derSequence(byte[]... parts) {
        var out = new ByteArrayOutputStream();
        for (byte[] p : parts) out.writeBytes(p);
        return derWrap(0x30, out.toByteArray());
    }
    private static byte[] derSet(byte[]... parts) {
        var out = new ByteArrayOutputStream();
        for (byte[] p : parts) out.writeBytes(p);
        return derWrap(0x31, out.toByteArray());
    }
    private static byte[] derInteger(BigInteger v) { return derWrap(0x02, v.toByteArray()); }
    private static byte[] derUtf8(String s) { return derWrap(0x0C, s.getBytes(StandardCharsets.UTF_8)); }
    private static byte[] derUtcTime(String s) { return derWrap(0x17, s.getBytes(StandardCharsets.US_ASCII)); }
    private static byte[] derBitString(byte[] bytes) {
        var out = new ByteArrayOutputStream();
        out.write(0); out.writeBytes(bytes);
        return derWrap(0x03, out.toByteArray());
    }
    private static byte[] derOid(String oid) {
        String[] parts = oid.split("\\.");
        var out = new ByteArrayOutputStream();
        out.write(Integer.parseInt(parts[0]) * 40 + Integer.parseInt(parts[1]));
        for (int i = 2; i < parts.length; i++) {
            int val = Integer.parseInt(parts[i]);
            if (val < 128) {
                out.write(val);
            } else {
                var tmp = new ArrayList<Integer>();
                tmp.add(val & 0x7F);
                val >>= 7;
                while (val > 0) {
                    tmp.add((val & 0x7F) | 0x80);
                    val >>= 7;
                }
                Collections.reverse(tmp);
                for (int b : tmp) out.write(b);
            }
        }
        return derWrap(0x06, out.toByteArray());
    }
}
