package vn.smarttravel.catalog.media.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ImageSanitizerTests {

    private static byte[] createImage(int w, int h, String format) throws Exception {
        BufferedImage img = new BufferedImage(w, h, "png".equals(format) ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(Color.CYAN);
        g.fillRect(0, 0, w, h);
        g.dispose();
        var out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    private static byte[] jpegWithExifOrientation(byte[] jpegBytes, int orientation) {
        byte[] app1 = new byte[]{
                (byte) 0xFF, (byte) 0xE1, 0x00, 0x1E,
                'E', 'x', 'i', 'f', 0x00, 0x00,
                'M', 'M', 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08,
                0x00, 0x01,
                0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01,
                0x00, (byte) orientation, 0x00, 0x00
        };
        byte[] out = new byte[2 + app1.length + (jpegBytes.length - 2)];
        out[0] = jpegBytes[0];
        out[1] = jpegBytes[1];
        System.arraycopy(app1, 0, out, 2, app1.length);
        System.arraycopy(jpegBytes, 2, out, 2 + app1.length, jpegBytes.length - 2);
        return out;
    }

    @Test
    void sanitizesPngAndJpegStripsTrailingPayloadAndPreservesOrientation() throws Exception {
        byte[] png = createImage(4, 3, "png");
        byte[] trailing = "EVIL_PAYLOAD_APPENDED".getBytes(StandardCharsets.UTF_8);
        byte[] dirtyPng = new byte[png.length + trailing.length];
        System.arraycopy(png, 0, dirtyPng, 0, png.length);
        System.arraycopy(trailing, 0, dirtyPng, png.length, trailing.length);

        var cleanPng = ImageSanitizer.sanitize(dirtyPng, "image/png", false);
        assertThat(cleanPng.mimeType()).isEqualTo("image/png");
        assertThat(cleanPng.sanitizerVersion()).isEqualTo(ImageSanitizer.VERSION);
        assertThat(new String(cleanPng.bytes(), StandardCharsets.ISO_8859_1)).doesNotContain("EVIL_PAYLOAD_APPENDED");
        assertThat(cleanPng.byteSize()).isEqualTo(cleanPng.bytes().length);

        byte[] jpg = createImage(4, 2, "jpeg");
        byte[] rotated = jpegWithExifOrientation(jpg, 6);
        assertThat(ImageSanitizer.readJpegOrientation(rotated)).isEqualTo(6);
        var cleanJpg = ImageSanitizer.sanitize(rotated, "image/jpeg", false);
        assertThat(cleanJpg.width()).isEqualTo(2);
        assertThat(cleanJpg.height()).isEqualTo(4);
        assertThat(ImageSanitizer.readJpegOrientation(cleanJpg.bytes())).isEqualTo(1);
    }

    @Test
    void rejectsSpoofedTextWebpOversizedAndSemaphoreTimeout() throws Exception {
        byte[] fakeText = "not an image".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> ImageSanitizer.sanitize(fakeText, "image/jpeg", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(400));

        byte[] fakeWebp = new byte[]{'R', 'I', 'F', 'F', 12, 0, 0, 0, 'W', 'E', 'B', 'P', 0, 0, 0, 0};
        assertThatThrownBy(() -> ImageSanitizer.sanitize(fakeWebp, "image/webp", true))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(400));

        byte[] png = createImage(2, 2, "png");
        Semaphore busy = new Semaphore(0);
        assertThatThrownBy(() -> ImageSanitizer.sanitize(png, "image/png", false, busy, Duration.ofMillis(20)))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(503));
    }

    @Test
    void rejectsPixelBombBeforeDecoding() throws Exception {
        // Patch a valid 1x1 PNG's IHDR width=5000, height=4000 (20 MP > 16 MP) and recompute CRC.
        byte[] png = createImage(1, 1, "png");
        putIntBE(png, 16, 5000);
        putIntBE(png, 20, 4000);
        var crc = new java.util.zip.CRC32();
        crc.update(png, 12, 17);
        putIntBE(png, 29, (int) crc.getValue());

        assertThatThrownBy(() -> ImageSanitizer.sanitize(png, "image/png", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(400));
    }

    private static void putIntBE(byte[] b, int offset, int v) {
        b[offset] = (byte) ((v >>> 24) & 0xFF);
        b[offset + 1] = (byte) ((v >>> 16) & 0xFF);
        b[offset + 2] = (byte) ((v >>> 8) & 0xFF);
        b[offset + 3] = (byte) (v & 0xFF);
    }
}
