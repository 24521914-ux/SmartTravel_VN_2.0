import { useEffect } from 'react';

/**
 * Progressive scroll-reveal observer for editorial blocks marked with `[data-ev-reveal]`.
 * Respects `prefers-reduced-motion: reduce` and leaves content visible if IntersectionObserver is unavailable.
 */
export function RevealOnScroll() {
  useEffect(() => {
    const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-ev-reveal]'));
    if (targets.length === 0) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      for (const el of targets) el.classList.add('is-revealed');
      return;
    }

    const root = document.documentElement;
    root.classList.add('ev-motion-ready');

    const viewportH = window.innerHeight || document.documentElement.clientHeight || 900;
    for (const el of targets) {
      const rect = el.getBoundingClientRect();
      if (rect.top < viewportH * 0.96 && rect.bottom > 0) {
        el.classList.add('is-revealed');
      }
    }

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );

    for (const el of targets) {
      if (!el.classList.contains('is-revealed')) {
        observer.observe(el);
      }
    }

    return () => {
      observer.disconnect();
      root.classList.remove('ev-motion-ready');
    };
  }, []);

  return null;
}
