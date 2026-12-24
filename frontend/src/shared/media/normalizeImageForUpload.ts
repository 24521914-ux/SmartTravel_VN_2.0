const MAX_PIXELS = 16_000_000;
const MAX_DIMENSION = 8192;

function replaceExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, '');
  return `${base || 'image'}${ext}`;
}

async function decodeImage(file: File): Promise<{ width: number; height: number; source: CanvasImageSource; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
    } catch {
      // Fallback below for browsers or synthetic blobs that reject createImageBitmap options.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh.'));
      el.src = url;
    });
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Normalizes an image file before upload (QD-1 / UC05-3):
 * - Leaves PDFs untouched.
 * - Converts WebP to JPEG (JDK ImageIO has no built-in WebP codec).
 * - Downscales images exceeding 16 MP or 8192 px per axis.
 * - Honors EXIF orientation when re-rendering via canvas.
 */
export async function normalizeImageForUpload(file: File): Promise<File> {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return file;
  }
  const isWebp = mime === 'image/webp' || /\.webp$/i.test(file.name);
  const decoded = await decodeImage(file);
  try {
    const { width, height, source } = decoded;
    if (width <= 0 || height <= 0) {
      return file;
    }
    const maxAxis = Math.max(width, height);
    const overLimit = maxAxis > MAX_DIMENSION || width * height > MAX_PIXELS;
    if (!isWebp && !overLimit) {
      return file;
    }
    const scale = overLimit
      ? Math.min(MAX_DIMENSION / maxAxis, Math.sqrt(MAX_PIXELS / (width * height)))
      : 1;
    const outW = Math.max(1, Math.floor(width * scale));
    const outH = Math.max(1, Math.floor(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return file;
    }
    const exportPng = !isWebp && (mime === 'image/png' || /\.png$/i.test(file.name));
    const outMime = exportPng ? 'image/png' : 'image/jpeg';
    if (!exportPng) {
      ctx.fillStyle = 'rgb(255, 255, 255)';
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(source, 0, 0, outW, outH);
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, outMime, exportPng ? undefined : 0.88),
    );
    if (!blob) {
      throw new Error('Không thể chuyển đổi định dạng ảnh.');
    }
    const outName = replaceExtension(file.name, exportPng ? '.png' : '.jpg');
    return new File([blob], outName, { type: outMime, lastModified: file.lastModified });
  } finally {
    decoded.close();
  }
}
