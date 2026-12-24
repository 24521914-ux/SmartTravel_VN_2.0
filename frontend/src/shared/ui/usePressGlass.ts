import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const MIN_HOLD_MS = 300;

export interface UsePressGlassOptions {
  disabled?: boolean;
}

/**
 * Drives the `data-pressed` attribute for the `.press-glass` utility so quick
 * taps, mouse clicks, and Enter/Space keyboard presses keep the liquid glass
 * highlight elevated for at least ~300ms while executing actions immediately.
 */
export function usePressGlass<T extends HTMLElement = HTMLButtonElement>(
  options: UsePressGlassOptions = {},
) {
  const { disabled = false } = options;
  const [pressed, setPressed] = useState(false);
  const startedAtRef = useRef(0);
  const holdingRef = useRef(false);
  const releaseTimerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    clearTimer();
    holdingRef.current = false;
    setPressed(false);
  }, [clearTimer]);

  const startPress = useCallback(() => {
    if (disabled) return;
    clearTimer();
    holdingRef.current = true;
    startedAtRef.current = performance.now();
    setPressed(true);
  }, [clearTimer, disabled]);

  const endPress = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    const elapsed = performance.now() - startedAtRef.current;
    const remaining = Math.max(0, MIN_HOLD_MS - elapsed);
    clearTimer();
    if (remaining === 0) {
      setPressed(false);
    } else {
      releaseTimerRef.current = window.setTimeout(() => {
        releaseTimerRef.current = null;
        setPressed(false);
      }, remaining);
    }
  }, [clearTimer]);

  useEffect(() => {
    if (disabled) cancel();
  }, [cancel, disabled]);

  useEffect(() => clearTimer, [clearTimer]);

  const onPointerDown = useCallback(
    (event: PointerEvent<T>) => {
      if (disabled) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      startPress();
    },
    [disabled, startPress],
  );

  const onPointerUp = useCallback(() => {
    endPress();
  }, [endPress]);

  const onPointerLeave = useCallback(() => {
    if (holdingRef.current) endPress();
  }, [endPress]);

  const onPointerCancel = useCallback(() => {
    cancel();
  }, [cancel]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<T>) => {
      if (disabled || event.repeat) return;
      if (event.key === 'Enter' || event.key === ' ') {
        startPress();
      }
    },
    [disabled, startPress],
  );

  const onKeyUp = useCallback(
    (event: KeyboardEvent<T>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        endPress();
      }
    },
    [endPress],
  );

  const onBlur = useCallback(() => {
    if (holdingRef.current) cancel();
  }, [cancel]);

  return {
    pressed: disabled ? false : pressed,
    pressProps: {
      'data-pressed': disabled ? undefined : pressed ? 'true' : undefined,
      onPointerDown,
      onPointerUp,
      onPointerLeave,
      onPointerCancel,
      onKeyDown,
      onKeyUp,
      onBlur,
    },
  };
}
