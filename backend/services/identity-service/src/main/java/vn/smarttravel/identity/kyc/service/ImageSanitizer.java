package vn.smarttravel.identity.kyc.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import vn.smarttravel.identity.shared.exception.IdentityException;

/**
 * Self-contained QD-1 image sanitizer (no shared pom.xml change).
 * Checks header dimensions before decoding, guards decode memory with Semaphore(1),
 * preserves JPEG EXIF orientation, redraws onto a clean canvas, strips metadata/trailing bytes,
 * and recomputes SHA-256 checksum and byte size.
 */
public final class ImageSanitizer {
    public static final String VERSION = "IMAGE_REENCODE_V1";
    public static final int MAX_BYTES = 10 * 1024 * 1024;
    public static final int MAX_DIMENSION = 8192;
    public static final long MAX_PIXELS = 16_000_000L;
    private static final Duration DEFAULT_ACQUIRE_TIMEOUT = Duration.ofSeconds(5);
    private static final Semaphore DECODE_GATE = new Semaphore(1, true);
    private static final byte[] PNG_MAGIC = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10};

    static {
        ImageIO.setUseCache(false);
    }

    public record SanitizedImage(
            byte[] bytes,
            String mimeType,
            String checksum,
            long byteSize,
            String sanitizerVersion,
            Instant sanitizedAt,
            int width,
            int height) {}

    private ImageSanitizer() {}

    public static SanitizedImage sanitize(byte[] bytes, String declaredMime, boolean allowImplicitDeclaredMime) {
        return sanitize(bytes, declaredMime, allowImplicitDeclaredMime, DECODE_GATE, DEFAULT_ACQUIRE_TIMEOUT);
    }

    static SanitizedImage sanitize(
            byte[] bytes,
            String declaredMime,
            boolean allowImplicitDeclaredMime,
            Semaphore gate,
            Duration acquireTimeout) {
        if (bytes == null || bytes.length < 4 || bytes.length > MAX_BYTES) {
            throw new IdentityException(400, "INVALID_KYC_DOCUMENT_SIZE", "Dung lượng ảnh phải từ 4 byte đến tối đa 10MB.");
        }
        boolean png = bytes.length >= 8 && Arrays.equals(Arrays.copyOf(bytes, 8), PNG_MAGIC);
        boolean jpeg = (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF;
        if (!png && !jpeg) {
            throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Chỉ chấp nhận ảnh JPG hoặc PNG.");
        }
        String declared = declaredMime == null ? "" : declaredMime.trim().toLowerCase(Locale.ROOT);
        if ("image/jpg".equals(declared)) {
            declared = "image/jpeg";
        }
        boolean implicitOk = allowImplicitDeclaredMime
                && (declared.isEmpty() || "application/octet-stream".equals(declared));
        String expectedMime = png ? "image/png" : "image/jpeg";
        if (!expectedMime.equals(declared) && !implicitOk) {
            throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Định dạng ảnh không khớp chữ ký tệp.");
        }

        String formatName = png ? "png" : "jpeg";
        int orientation = jpeg ? readJpegOrientation(bytes) : 1;

        boolean acquired;
        try {
            acquired = gate.tryAcquire(Math.max(1L, acquireTimeout.toMillis()), TimeUnit.MILLISECONDS);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IdentityException(503, "IMAGE_PROCESSOR_BUSY", "Hệ thống xử lý ảnh đang bận, vui lòng thử lại sau.");
        }
        if (!acquired) {
            throw new IdentityException(503, "IMAGE_PROCESSOR_BUSY", "Hệ thống xử lý ảnh đang bận, vui lòng thử lại sau.");
        }

        ImageReader reader = null;
        BufferedImage src = null;
        BufferedImage dst = null;
        try (ImageInputStream iis = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReadersByFormatName(formatName);
            if (!readers.hasNext()) {
                throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Định dạng ảnh không được hỗ trợ.");
            }
            reader = readers.next();
            reader.setInput(iis, true, true);

            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION
                    || (long) width * height > MAX_PIXELS) {
                throw new IdentityException(400, "INVALID_KYC_IMAGE_DIMENSIONS", "Kích thước ảnh vượt giới hạn (tối đa 16 MP, 8192 px).");
            }

            src = reader.read(0);
            if (src == null) {
                throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Tệp ảnh không hợp lệ hoặc bị hỏng.");
            }

            boolean swapAxes = orientation >= 5 && orientation <= 8;
            int outW = swapAxes ? src.getHeight() : src.getWidth();
            int outH = swapAxes ? src.getWidth() : src.getHeight();
            AffineTransform tx = orientationTransform(orientation, src.getWidth(), src.getHeight());

            dst = new BufferedImage(outW, outH, png ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
            Graphics2D g = dst.createGraphics();
            try {
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                if (!png) {
                    g.setColor(Color.WHITE);
                    g.fillRect(0, 0, outW, outH);
                }
                g.drawImage(src, tx, null);
            } finally {
                g.dispose();
            }
            src.flush();
            src = null;

            byte[] clean = encode(dst, png);
            if (clean.length < 4 || clean.length > MAX_BYTES) {
                throw new IdentityException(400, "INVALID_KYC_DOCUMENT_SIZE", "Dung lượng ảnh sau chuẩn hóa vượt quá 10MB.");
            }
            return new SanitizedImage(clean, expectedMime, sha256Hex(clean), clean.length, VERSION, Instant.now(), outW, outH);
        } catch (IdentityException ie) {
            throw ie;
        } catch (Exception error) {
            throw new IdentityException(400, "INVALID_KYC_FILE_TYPE", "Tệp ảnh không hợp lệ hoặc không được hỗ trợ.");
        } finally {
            if (src != null) src.flush();
            if (dst != null) dst.flush();
            if (reader != null) reader.dispose();
            gate.release();
        }
    }

    private static byte[] encode(BufferedImage image, boolean png) throws IOException {
        var out = new ByteArrayOutputStream(Math.min(64 * 1024, Math.max(1024, image.getWidth() * image.getHeight())));
        if (png) {
            if (!ImageIO.write(image, "png", out)) {
                throw new IOException("PNG writer unavailable");
            }
            return out.toByteArray();
        }
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        if (!writers.hasNext()) {
            throw new IOException("JPEG writer unavailable");
        }
        ImageWriter writer = writers.next();
        try (ImageOutputStream ios = new MemoryCacheImageOutputStream(out)) {
            writer.setOutput(ios);
            ImageWriteParam param = writer.getDefaultWriteParam();
            if (param.canWriteCompressed()) {
                param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                param.setCompressionQuality(0.85f);
            }
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    private static AffineTransform orientationTransform(int orientation, int w, int h) {
        var tx = new AffineTransform();
        switch (orientation) {
            case 2 -> { tx.translate(w, 0); tx.scale(-1, 1); }
            case 3 -> { tx.translate(w, h); tx.rotate(Math.PI); }
            case 4 -> { tx.translate(0, h); tx.scale(1, -1); }
            case 5 -> { tx.rotate(Math.PI / 2); tx.scale(1, -1); }
            case 6 -> { tx.translate(h, 0); tx.rotate(Math.PI / 2); }
            case 7 -> { tx.translate(h, w); tx.rotate(Math.PI / 2); tx.scale(-1, 1); }
            case 8 -> { tx.translate(0, w); tx.rotate(-Math.PI / 2); }
            default -> {}
        }
        return tx;
    }

    static int readJpegOrientation(byte[] data) {
        if (data.length < 4 || (data[0] & 0xFF) != 0xFF || (data[1] & 0xFF) != 0xD8) {
            return 1;
        }
        int pos = 2;
        while (pos + 4 <= data.length) {
            if ((data[pos] & 0xFF) != 0xFF) return 1;
            int marker = data[pos + 1] & 0xFF;
            if (marker == 0xD9 || marker == 0xDA) return 1;
            if (marker == 0xFF) { pos++; continue; }
            if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { pos += 2; continue; }
            int segLen = u16BE(data, pos + 2);
            if (segLen < 2 || pos + 2 + segLen > data.length) return 1;
            if (marker == 0xE1 && segLen >= 16) {
                int exifStart = pos + 4;
                if (data[exifStart] == 'E' && data[exifStart + 1] == 'x'
                        && data[exifStart + 2] == 'i' && data[exifStart + 3] == 'f'
                        && data[exifStart + 4] == 0 && data[exifStart + 5] == 0) {
                    return parseTiffOrientation(data, exifStart + 6, pos + 2 + segLen);
                }
            }
            pos += 2 + segLen;
        }
        return 1;
    }

    private static int parseTiffOrientation(byte[] data, int tiffStart, int limit) {
        if (tiffStart + 8 > limit) return 1;
        boolean littleEndian;
        if (data[tiffStart] == 'I' && data[tiffStart + 1] == 'I') littleEndian = true;
        else if (data[tiffStart] == 'M' && data[tiffStart + 1] == 'M') littleEndian = false;
        else return 1;
        if (u16(data, tiffStart + 2, littleEndian) != 0x002A) return 1;
        int ifdOffset = u32(data, tiffStart + 4, littleEndian);
        if (ifdOffset < 8 || ifdOffset > limit - tiffStart - 2) return 1;
        int ifdPos = tiffStart + ifdOffset;
        int count = u16(data, ifdPos, littleEndian);
        int entryPos = ifdPos + 2;
        for (int i = 0; i < count && entryPos + 12 <= limit; i++, entryPos += 12) {
            if (u16(data, entryPos, littleEndian) == 0x0112) {
                int value = u16(data, entryPos + 8, littleEndian);
                return (value >= 1 && value <= 8) ? value : 1;
            }
        }
        return 1;
    }

    private static int u16BE(byte[] b, int i) {
        return ((b[i] & 0xFF) << 8) | (b[i + 1] & 0xFF);
    }

    private static int u16(byte[] b, int i, boolean le) {
        return le
                ? (b[i] & 0xFF) | ((b[i + 1] & 0xFF) << 8)
                : ((b[i] & 0xFF) << 8) | (b[i + 1] & 0xFF);
    }

    private static int u32(byte[] b, int i, boolean le) {
        if (le) {
            return (b[i] & 0xFF) | ((b[i + 1] & 0xFF) << 8) | ((b[i + 2] & 0xFF) << 16) | ((b[i + 3] & 0xFF) << 24);
        }
        return ((b[i] & 0xFF) << 24) | ((b[i + 1] & 0xFF) << 16) | ((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF);
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
