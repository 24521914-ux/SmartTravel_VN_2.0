import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface SmoothCollapseProps {
  open: boolean;
  children: ReactNode;
  className?: string;
  unmountOnExit?: boolean;
  durationMs?: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Smoothly expands and collapses vertical content using CSS grid-template-rows (0fr <-> 1fr). */
export function SmoothCollapse({
  open,
  children,
  className = '',
  unmountOnExit = false,
  durationMs = 260,
}: SmoothCollapseProps) {
  const [rendered, setRendered] = useState(open || !unmountOnExit);
  const [active, setActive] = useState(open);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = prefersReducedMotion();
    if (open) {
      if (unmountOnExit) {
        setRendered(true);
        if (reduced) {
          setActive(true);
          return undefined;
        }
        let raf1 = 0;
        let raf2 = 0;
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            setActive(true);
          });
        });
        return () => {
          cancelAnimationFrame(raf1);
          cancelAnimationFrame(raf2);
        };
      }
      setActive(true);
      return undefined;
    }

    setActive(false);
    if (!unmountOnExit) return undefined;
    if (reduced || durationMs <= 0) {
      setRendered(false);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [open, unmountOnExit, durationMs]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (!active) {
      el.setAttribute('inert', '');
    } else {
      el.removeAttribute('inert');
    }
  }, [active, rendered]);

  if (unmountOnExit && !rendered) return null;

  return (
    <div
      ref={rootRef}
      className={`st-collapse ${active ? 'is-open' : ''} ${className}`.trim()}
      aria-hidden={!active || undefined}
      style={durationMs !== 260 ? { transitionDuration: `${durationMs}ms` } : undefined}
    >
      <div className="st-collapse-inner">{children}</div>
    </div>
  );
}
