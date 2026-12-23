import { useEffect, useState, type CSSProperties } from 'react';
import { bearer } from '../../api/auth';
import { tokenStore } from '../../api/session';

const PROTECTED_PATH_RE = /\/api\/(?:catalog\/api\/v1\/contribute-files|community\/api\/v1\/admin\/review-media)\//;

export interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  loading?: 'lazy' | 'eager';
}

export function ProtectedImage({ src, alt, className, style, loading = 'lazy' }: ProtectedImageProps) {
  const needsAuthFetch = PROTECTED_PATH_RE.test(src);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!needsAuthFetch) {
      setBlobUrl(null);
      return;
    }
    const controller = new AbortController();
    let createdUrl: string | null = null;
    const authHeader = bearer(tokenStore.get());
    const headers: Record<string, string> = {};
    if (authHeader) headers.Authorization = authHeader;

    void fetch(src, { headers, signal: controller.signal, credentials: 'same-origin' })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src, needsAuthFetch]);

  if (failed) {
    return null;
  }
  const resolvedSrc = needsAuthFetch ? blobUrl : src;
  if (!resolvedSrc) {
    return null;
  }
  return <img src={resolvedSrc} alt={alt} className={className} style={style} loading={loading} />;
}
