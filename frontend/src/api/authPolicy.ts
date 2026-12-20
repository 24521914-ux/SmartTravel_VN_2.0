export type EmailVerificationPolicyState = 'REQUIRED' | 'NOT_REQUIRED' | 'UNKNOWN';

export interface SocialProviderPolicy {
  enabled: boolean;
  client_id?: string | null;
  app_id?: string | null;
}

export interface AuthPolicyResponse {
  email_verification_required: boolean;
  verification_mode: 'EMAIL_CODE' | 'NONE';
  resend_cooldown_seconds: number;
  mfa_supported: boolean;
  social_providers: {
    google?: SocialProviderPolicy;
    facebook?: SocialProviderPolicy;
  };
}

export interface CachedAuthPolicy {
  data: AuthPolicyResponse;
  fetchedAt: number;
}

export const AUTH_POLICY_TTL_MS = 60_000;

export function parseVerificationHeader(
  headers: Headers | Record<string, string | null | undefined> | null | undefined,
): 'REQUIRED' | 'NOT_REQUIRED' | null {
  if (!headers) return null;
  let raw: string | null | undefined;
  if (typeof (headers as Headers).get === 'function') {
    raw = (headers as Headers).get('X-Email-Verification-Required');
  } else {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'x-email-verification-required') {
        raw = v;
        break;
      }
    }
  }
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return 'REQUIRED';
  if (normalized === 'false') return 'NOT_REQUIRED';
  return null;
}

export function isPolicyFresh(
  cached: CachedAuthPolicy | null | undefined,
  nowMs: number = Date.now(),
  ttlMs: number = AUTH_POLICY_TTL_MS,
): cached is CachedAuthPolicy {
  return Boolean(cached && cached.data && nowMs - cached.fetchedAt >= 0 && nowMs - cached.fetchedAt <= ttlMs);
}

/**
 * Single Source of Truth precedence after POST /api/v1/auth/register:
 * 1. Valid X-Email-Verification-Required response header ('true' | 'false')
 * 2. Fresh in-memory GET /api/v1/auth/policy boolean value
 * 3. UNKNOWN (neutral UI guidance; never promises mail sent or instant login)
 */
export function resolveEmailVerificationState(
  headers: Headers | Record<string, string | null | undefined> | null | undefined,
  cached: CachedAuthPolicy | null | undefined,
  nowMs: number = Date.now(),
  ttlMs: number = AUTH_POLICY_TTL_MS,
): EmailVerificationPolicyState {
  const fromHeader = parseVerificationHeader(headers);
  if (fromHeader !== null) return fromHeader;
  if (isPolicyFresh(cached, nowMs, ttlMs) && typeof cached.data.email_verification_required === 'boolean') {
    return cached.data.email_verification_required ? 'REQUIRED' : 'NOT_REQUIRED';
  }
  return 'UNKNOWN';
}

/**
 * Runtime policy overrides stale build-time VITE_* variables:
 * - When runtime policy is available and says enabled=false, return '' even if envFallback is set.
 * - When runtime policy is available and says enabled=true, return runtime client_id/app_id (or envFallback if blank).
 * - Only fall back to envFallback when runtime policy is unavailable (UNKNOWN).
 */
export function resolveSocialProviderId(
  provider: 'google' | 'facebook',
  cached: CachedAuthPolicy | null | undefined,
  envFallback: string,
): { enabled: boolean; id: string; source: 'runtime' | 'fallback' } {
  const fallback = String(envFallback ?? '').trim();
  const runtimeProvider = cached?.data?.social_providers?.[provider];
  if (runtimeProvider && typeof runtimeProvider.enabled === 'boolean') {
    if (!runtimeProvider.enabled) {
      return { enabled: false, id: '', source: 'runtime' };
    }
    const runtimeId = String(provider === 'google' ? (runtimeProvider.client_id ?? '') : (runtimeProvider.app_id ?? '')).trim();
    return { enabled: Boolean(runtimeId || fallback), id: runtimeId || fallback, source: 'runtime' };
  }
  return { enabled: Boolean(fallback), id: fallback, source: 'fallback' };
}
