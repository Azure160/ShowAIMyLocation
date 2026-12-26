import { useCallback, useEffect, useRef, useState } from 'react';
import { api, Failure } from './api.ts';

const errors: Record<number, string> = {
  1: '未获得定位权限，请在浏览器或系统设置中允许定位。',
  2: '暂时无法定位，请检查系统定位服务。',
  3: '定位超时，请到信号较好的地方重试。',
};

// One cancellable fix at a time. Hidden tabs release the geolocation watch and
// abort pending requests. Late callbacks must never restart a paused upload.
export function useLocation(uploadToken: string, refresh: () => void) {
  const [continuous, setContinuous] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accuracy, setAccuracy] = useState<number>();
  const pending = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }, []);
  const send = useCallback(() => {
    if (document.hidden || pending.current) return;
    if (!navigator.geolocation || !window.isSecureContext) {
      setError('需要 HTTPS 和支持定位的浏览器。');
      setContinuous(false);
      return;
    }
    setError('');
    setBusy(true);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const done = () => {
      if (signal.aborted) return;
      pending.current = null;
      setBusy(false);
    };
    const id = navigator.geolocation.watchPosition(
      async ({ coords, timestamp }) => {
        navigator.geolocation.clearWatch(id);
        if (signal.aborted || document.hidden) return;
        try {
          await api(
            '/location',
            uploadToken,
            'POST',
            {
              latitude: coords.latitude,
              longitude: coords.longitude,
              coordinateSystem: 'WGS84',
              accuracyMeters: coords.accuracy,
              sampledAt: new Date(timestamp).toISOString(),
            },
            signal,
          );
          if (!signal.aborted) {
            setAccuracy(Math.ceil(coords.accuracy));
            refresh();
          }
        } catch (e) {
          if (!signal.aborted) {
            setError((e as Error).message);
            if (e instanceof Failure && e.status === 401) {
              setContinuous(false);
              refresh();
            }
          }
        } finally {
          done();
        }
      },
      ({ code }) => {
        navigator.geolocation.clearWatch(id);
        if (signal.aborted) return;
        setError(errors[code] ?? '暂时无法定位。');
        if (code === 1) setContinuous(false);
        done();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
    signal.addEventListener('abort', () => navigator.geolocation.clearWatch(id), { once: true });
  }, [refresh, uploadToken]);

  useEffect(() => {
    const visibility = () => {
      setHidden(document.hidden);
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [stop]);

  useEffect(() => {
    if (!continuous || hidden) return;
    send();
    const timer = setInterval(send, 30000);
    return () => clearInterval(timer);
  }, [continuous, hidden, send]);

  const pause = () => {
    setContinuous(false);
    stop();
  };
  return {
    busy,
    continuous,
    hidden,
    error,
    accuracy,
    send,
    pause,
    start: () => setContinuous(true),
  };
}
