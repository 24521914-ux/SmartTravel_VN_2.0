package vn.smarttravel.identity.kyc.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import vn.smarttravel.identity.shared.exception.IdentityException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ImageSanitizerTests {

    private static byte[] createImage(int w, int h, String format) throws Exception {
        BufferedImage img = new BufferedImage(w, h, "png".equals(format) ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(Color.GREEN);
        g.fillRect(0, 0, w, h);
        g.dispose();
        var out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    @Test
    void sanitizesJpegAndPngAndRejectsInvalidOrBusy() throws Exception {
        byte[] png = createImage(4, 4, "png");
        byte[] trailing = "BAD_DATA".getBytes(StandardCharsets.UTF_8);
        byte[] dirty = new byte[png.length + trailing.length];
        System.arraycopy(png, 0, dirty, 0, png.length);
        System.arraycopy(trailing, 0, dirty, png.length, trailing.length);

        var clean = ImageSanitizer.sanitize(dirty, "image/png", true);
        assertThat(clean.mimeType()).isEqualTo("image/png");
        assertThat(new String(clean.bytes(), StandardCharsets.ISO_8859_1)).doesNotContain("BAD_DATA");

        byte[] fakeWebp = new byte[]{'R', 'I', 'F', 'F', 12, 0, 0, 0, 'W', 'E', 'B', 'P', 0, 0, 0, 0};
        assertThatThrownBy(() -> ImageSanitizer.sanitize(fakeWebp, "image/webp", true))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).status()).isEqualTo(400));

        Semaphore busy = new Semaphore(0);
        assertThatThrownBy(() -> ImageSanitizer.sanitize(png, "image/png", true, busy, Duration.ofMillis(20)))
                .isInstanceOf(IdentityException.class)
                .satisfies(ex -> assertThat(((IdentityException) ex).status()).isEqualTo(503));
    }
}
