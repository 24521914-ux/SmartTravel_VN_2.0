import { useEffect, useRef, useState } from 'react';
import type { TravelClient } from '../../shared/api';
import { aiEnabled } from '../../shared/config/features';
import { fetchRanking, type RankingRequestPayload, type RankingResponse } from './ranking-api';

const AUTO_APPLY_MS = 3000;
const DEADLINE_MS = 8000;

interface Result {
  key: string;
  response: RankingResponse;
  pending: boolean;
}

export function useProgressiveRanking(
  travel: TravelClient, payload: RankingRequestPayload, scope: string, enabled: boolean, catalogReady: boolean,
) {
  const key = JSON.stringify([scope, payload, enabled]);
  const [result, setResult] = useState<Result>();
  const [finished, setFinished] = useState('');
  const interacted = useRef(false);
  const initial = useRef(true);
  const active = aiEnabled && enabled;
  const [released, setReleased] = useState('');
  useEffect(() => {
    setReleased('');
    if (!active || !catalogReady) return;
    const grace = window.setTimeout(() => setReleased(key), 200);
    return () => window.clearTimeout(grace);
  }, [key, active, catalogReady]);

  useEffect(() => {
    interacted.current = false;
    setResult(undefined);
    setFinished('');
    if (!active) return;
    const lock = () => { interacted.current = true; };
    const onKey = (event: KeyboardEvent) => {
      if (['PageDown', 'PageUp', 'End', 'Home', 'ArrowDown', 'ArrowUp', ' '].includes(event.key)) lock();
    };
    window.addEventListener('wheel', lock, { passive: true });
    window.addEventListener('touchmove', lock, { passive: true });
    window.addEventListener('keydown', onKey);
    const controller = new AbortController();
    const started = performance.now();
    const stop = window.setTimeout(() => {
      controller.abort();
      setFinished(key);
    }, DEADLINE_MS);
    const timer = window.setTimeout(async () => {
      initial.current = false;
      try {
        const response = await fetchRanking(travel, payload, controller.signal);
        if (controller.signal.aborted || !response.results?.length || response.fallback) return;
        setResult({ key, response, pending: interacted.current || performance.now() - started >= AUTO_APPLY_MS });
      } catch {
        // Catalog remains usable for deferred, offline and timed-out requests.
      } finally {
        window.clearTimeout(stop);
        if (!controller.signal.aborted) setFinished(key);
      }
    }, initial.current ? 0 : 180);
    return () => {
      window.removeEventListener('wheel', lock);
      window.removeEventListener('touchmove', lock);
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
      window.clearTimeout(stop);
      controller.abort();
    };
    // The serialized key covers all request fields, including expanded geographic IDs.
  }, [travel, key, active]);

  const current = active && result?.key === key ? result : undefined;
  return {
    waiting: active && finished !== key && released !== key,
    loading: active && finished !== key,
    response: current?.pending ? undefined : current?.response,
    pending: current?.pending,
    apply: () => { if (current) setResult({ ...current, pending: false }); },
    lock: () => { interacted.current = true; },
  };
}
