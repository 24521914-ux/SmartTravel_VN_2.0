import { useEffect, useMemo, useRef, useState } from 'react';

function getReducedMotionSnapshot(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(getReducedMotionSnapshot);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export interface TypeRevealTextProps {
  text: string;
  speedMs?: number;
  startDelayMs?: number;
  caretColor?: 'coral' | 'sky';
  className?: string;
}

/**
 * Progressively reveals text character-by-character once scrolled into view,
 * using an invisible sizer span so layout height stays fixed (zero CLS).
 */
export function TypeRevealText({
  text,
  speedMs = 22,
  startDelayMs = 120,
  caretColor = 'coral',
  className = '',
}: TypeRevealTextProps) {
  const reducedMotion = usePrefersReducedMotion();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const completedRef = useRef(reducedMotion);
  const [started, setStarted] = useState(reducedMotion);
  const [count, setCount] = useState(() => (reducedMotion ? text.length : 0));

  useEffect(() => {
    if (reducedMotion || completedRef.current) {
      completedRef.current = true;
      setStarted(true);
      setCount(text.length);
      return;
    }

    setCount(0);
    setStarted(false);

    const node = wrapRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setStarted(true);
      return;
    }

    if (node.getBoundingClientRect().top < window.innerHeight * 0.96) {
      setStarted(true);
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight)) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [text, reducedMotion]);

  useEffect(() => {
    if (reducedMotion || completedRef.current) {
      setCount(text.length);
      return;
    }
    if (!started) return;

    let intervalId = 0;
    const delayTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setCount(prev => {
          if (prev + 1 >= text.length) {
            window.clearInterval(intervalId);
            completedRef.current = true;
            return text.length;
          }
          return prev + 1;
        });
      }, speedMs);
    }, startDelayMs);

    return () => {
      window.clearTimeout(delayTimer);
      window.clearInterval(intervalId);
    };
  }, [started, text, speedMs, startDelayMs, reducedMotion]);

  const done = reducedMotion || count >= text.length;

  return (
    <span ref={wrapRef} className={`ev-type-wrap ${className}`.trim()}>
      <span className="ev-sr-only">{text}</span>
      <span className="ev-type-sizer" aria-hidden="true">
        {text}
      </span>
      <span className="ev-type-live" aria-hidden="true">
        {done ? text : text.slice(0, count)}
        {!done && <span className={`ev-type-caret is-${caretColor}`} />}
      </span>
    </span>
  );
}

export interface TypeCycleTextProps {
  phrases: string[];
  typeMs?: number;
  deleteMs?: number;
  pauseMs?: number;
  className?: string;
}

/**
 * Cycles through editorial highlights with smooth forward typing and backspacing,
 * reserving the longest phrase's dimensions via an invisible sizer (zero width/height CLS).
 */
export function TypeCycleText({
  phrases,
  typeMs = 46,
  deleteMs = 24,
  pauseMs = 2100,
  className = '',
}: TypeCycleTextProps) {
  const reducedMotion = usePrefersReducedMotion();
  const phrasesKey = phrases.join('\u0000');
  const longestPhrase = useMemo(
    () => phrases.reduce((best, item) => (item.length > best.length ? item : best), phrases[0] ?? ''),
    [phrasesKey],
  );
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charCount, setCharCount] = useState(() => (reducedMotion ? (phrases[0]?.length ?? 0) : 1));
  const [phase, setPhase] = useState<'typing' | 'pause' | 'deleting'>('typing');

  useEffect(() => {
    setPhraseIdx(0);
    setCharCount(reducedMotion ? (phrases[0]?.length ?? 0) : 1);
    setPhase('typing');
  }, [phrasesKey, reducedMotion]);

  useEffect(() => {
    if (!phrases.length || reducedMotion) return;
    const current = phrases[phraseIdx % phrases.length] ?? '';

    if (phase === 'typing') {
      if (charCount >= current.length) {
        const pauseTimer = window.setTimeout(() => setPhase('pause'), 60);
        return () => window.clearTimeout(pauseTimer);
      }
      const timer = window.setTimeout(() => setCharCount(c => c + 1), typeMs);
      return () => window.clearTimeout(timer);
    }

    if (phase === 'pause') {
      const timer = window.setTimeout(() => setPhase('deleting'), pauseMs);
      return () => window.clearTimeout(timer);
    }

    if (charCount <= 0) {
      setPhraseIdx(idx => (idx + 1) % phrases.length);
      setPhase('typing');
      return;
    }

    const timer = window.setTimeout(() => setCharCount(c => Math.max(0, c - 1)), deleteMs);
    return () => window.clearTimeout(timer);
  }, [phrases, phrasesKey, phraseIdx, charCount, phase, typeMs, deleteMs, pauseMs, reducedMotion]);

  const currentPhrase = phrases[phraseIdx % Math.max(1, phrases.length)] ?? '';
  const visibleText = reducedMotion ? currentPhrase : currentPhrase.slice(0, charCount);

  return (
    <span className={`ev-type-cycle ${className}`.trim()}>
      <span className="ev-sr-only">{currentPhrase}</span>
      <span className="ev-type-cycle-sizer" aria-hidden="true">
        {longestPhrase}
      </span>
      <span className="ev-type-cycle-live" aria-hidden="true">
        <span>{visibleText}</span>
        {!reducedMotion && <span className="ev-type-caret is-coral" aria-hidden="true" />}
      </span>
    </span>
  );
}
