import { useEffect } from 'react';

/** Progressive enhancement: content stays visible if observation/animation fails. */
export function CinematicMotion() {
  useEffect(() => {
    const root = document.querySelector('.travel-landing');
    if (!root) return;
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const seen = new WeakSet<Element>();
    const running = new Set<Animation>();

    root.classList.add('ev-motion-ready');

    const revealIfInOrAboveViewport = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) return false;
      if (rect.top < window.innerHeight * 0.96) {
        el.classList.add('is-revealed');
        return true;
      }
      return false;
    };

    const revealObserver = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting && entry.boundingClientRect.top >= window.innerHeight) return;
          entry.target.classList.add('is-revealed');
          revealObserver.unobserve(entry.target);
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -16px 0px' },
    );

    // Keep WAAPI only on legacy non-data-ev-reveal wrappers; exclude .place-card (prevents hover override
    // & sluggish re-filters) and .cinematic-finale (already uses [data-ev-reveal="float"]).
    const cardObserver = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          cardObserver.unobserve(entry.target);
          if (preference.matches) return;
          const animation = entry.target.animate(
            [
              { opacity: 0.3, transform: 'translate3d(0, 22px, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)' },
          );
          running.add(animation);
          void animation.finished.then(() => running.delete(animation)).catch(() => {});
        });
      },
      { threshold: 0.1 },
    );

    const sweepVisibleReveals = () => {
      root.querySelectorAll('[data-ev-reveal]:not(.is-revealed)').forEach(el => {
        if (preference.matches || revealIfInOrAboveViewport(el)) {
          el.classList.add('is-revealed');
          revealObserver.unobserve(el);
        }
      });
    };

    const observe = () => {
      root.querySelectorAll('[data-ev-reveal]').forEach(el => {
        if (!seen.has(el)) {
          seen.add(el);
          if (preference.matches || revealIfInOrAboveViewport(el)) {
            el.classList.add('is-revealed');
          } else {
            revealObserver.observe(el);
          }
        }
      });

      root
        .querySelectorAll(
          '.journey-section-heading, .journey-story, .journey-plan, .journey-collections, .cinematic-showcase',
        )
        .forEach(el => {
          if (!seen.has(el)) {
            seen.add(el);
            cardObserver.observe(el);
          }
        });
    };

    observe();
    const mutations = new MutationObserver(observe);
    mutations.observe(root, { childList: true, subtree: true });

    let rafId = 0;
    const onScrollOrResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(sweepVisibleReveals);
    };
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    const stop = () => {
      if (preference.matches) {
        running.forEach(a => a.cancel());
        root.querySelectorAll('[data-ev-reveal]').forEach(el => el.classList.add('is-revealed'));
      }
    };
    preference.addEventListener('change', stop);

    return () => {
      cancelAnimationFrame(rafId);
      root.classList.remove('ev-motion-ready');
      revealObserver.disconnect();
      cardObserver.disconnect();
      mutations.disconnect();
      running.forEach(a => a.cancel());
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      preference.removeEventListener('change', stop);
    };
  }, []);

  return null;
}
