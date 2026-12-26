import { useEffect, useState } from 'react';

export function useCallDuration(connected: boolean, startedAt?: string | null) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!connected) return;
    const parsed = startedAt ? Date.parse(startedAt) : NaN;
    const began = Number.isFinite(parsed) ? parsed : Date.now();
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - began) / 1_000)));
    tick();
    const interval = setInterval(tick, 1_000);
    return () => clearInterval(interval);
  }, [connected, startedAt]);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
