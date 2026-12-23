export type AccountType = 'USER' | 'BUSINESS';
export type KycStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_CONTRIBUTE_IMAGES = 10;

const TAX_CODE_REGEX = /^\d{10}(\d{3})?$/;
const PHONE_REGEX = /^[0-9+()\-\s]{8,20}$/;

const ALLOWED_LICENSE_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']);
const ALLOWED_LICENSE_EXT = /\.(pdf|jpe?g|png)$/i;

// WebP remains selectable here because normalizeImageForUpload() converts WebP -> JPEG before upload (QD-1).
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

const PIN_3D_4D_RE = /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/;
const AT_LAT_LNG_RE = /@(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/;
const QUERY_LAT_LNG_RE = /(?:[?&](?:q|query|ll|center|destination|saddr|daddr)=|\/place\/|\/search\/)(-?\d{1,2}(?:\.\d+)?)[,+\s]+(-?\d{1,3}(?:\.\d+)?)/;

export function normalizeTaxCode(raw: string): string {
  return raw.trim().replace(/[\s-]/g, '');
}

export function isValidTaxCode(raw: string): boolean {
  return TAX_CODE_REGEX.test(normalizeTaxCode(raw));
}

export function isValidContactPhone(raw: string): boolean {
  return PHONE_REGEX.test(raw.trim());
}

export function validateLicenseFile(file: File | null | undefined): string | null {
  if (!file) {
    return 'Vui lòng chọn tệp Giấy chứng nhận đăng ký kinh doanh (PDF, JPG hoặc PNG).';
  }
  if (file.size <= 0) {
    return 'Tệp tải lên đang rỗng.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Dung lượng tệp vượt quá giới hạn tối đa 10MB.';
  }
  const mimeOk = file.type ? ALLOWED_LICENSE_MIMES.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_LICENSE_EXT.test(file.name);
  if (!mimeOk && !extOk) {
    return 'Định dạng không hợp lệ. Chỉ chấp nhận PDF, JPG hoặc PNG (tối đa 10MB).';
  }
  return null;
}

export function validatePlaceImageFile(file: File): string | null {
  if (file.size <= 0) {
    return `Ảnh "${file.name}" đang rỗng.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `Ảnh "${file.name}" vượt quá dung lượng tối đa 10MB.`;
  }
  const mimeOk = file.type ? ALLOWED_IMAGE_MIMES.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_IMAGE_EXT.test(file.name);
  if (!mimeOk && !extOk) {
    return `Ảnh "${file.name}" không đúng định dạng (chỉ hỗ trợ JPG, PNG, WEBP).`;
  }
  return null;
}

export function isValidGoogleMapsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === 'maps.app.goo.gl') return path.length > 1;
    if (host === 'goo.gl') return path.startsWith('/maps');
    if (host === 'maps.google.com' || host.startsWith('maps.google.')) return true;
    if (host === 'google.com' || host === 'www.google.com' || host.startsWith('www.google.') || host.startsWith('google.')) {
      return path.startsWith('/maps');
    }
    return false;
  } catch {
    return false;
  }
}

export function parseGoogleMapsCoordinates(rawUrl: string): { latitude: number; longitude: number } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  for (const pattern of [PIN_3D_4D_RE, AT_LAT_LNG_RE, QUERY_LAT_LNG_RE]) {
    const match = pattern.exec(decoded);
    if (match) {
      const latitude = Number(match[1]);
      const longitude = Number(match[2]);
      if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
        return { latitude, longitude };
      }
    }
  }
  return null;
}

export function decodeJwtAccountClaims(accessToken?: string | null): {
  accountType?: AccountType;
  kycStatus?: KycStatus;
} {
  if (!accessToken) return {};
  try {
    const parts = accessToken.split('.');
    if (parts.length < 2) return {};
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as Record<string, unknown>;
    const rawType = String(payload.accountType ?? payload.account_type ?? '').toUpperCase();
    const rawKyc = String(payload.kycStatus ?? payload.kyc_status ?? '').toUpperCase();
    const accountType: AccountType | undefined = rawType === 'BUSINESS' ? 'BUSINESS' : rawType === 'USER' ? 'USER' : undefined;
    const kycStatus: KycStatus | undefined =
      rawKyc === 'PENDING' || rawKyc === 'APPROVED' || rawKyc === 'REJECTED' || rawKyc === 'NONE'
        ? (rawKyc as KycStatus)
        : undefined;
    return { accountType, kycStatus };
  } catch {
    return {};
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
