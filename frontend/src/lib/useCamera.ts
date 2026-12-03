import { useCallback, useEffect, useRef, useState } from 'react';
import { getEngine } from '../recognition/engine';

export type CameraStatus = 'idle' | 'requesting' | 'live' | 'denied' | 'notFound' | 'busy' | 'insecure' | 'error';

export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const mountedRef = useRef(false);
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    const video = videoRef.current;
    if (video) getEngine().detachCamera(video);
    setStatus('idle');
  }, []);

  const start = useCallback(async () => {
    const video = videoRef.current;
    if (!video) { setError('Camera preview is not mounted yet. Try again.'); setStatus('error'); return false; }
    if (!navigator.mediaDevices?.getUserMedia) { setError('Camera access requires HTTPS or localhost in a supported browser.'); setStatus('insecure'); return false; }
    setStatus('requesting'); setError(null);
    try {
      await getEngine().attachCamera(video);
      if (!mountedRef.current) { getEngine().detachCamera(video); return false; }
      setStatus('live'); return true;
    } catch (cause) {
      getEngine().detachCamera(video);
      if (!mountedRef.current) return false;
      const exception = cause as DOMException;
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      if (exception.name === 'NotAllowedError' || exception.name === 'SecurityError') setStatus('denied');
      else if (exception.name === 'NotFoundError' || exception.name === 'DevicesNotFoundError') setStatus('notFound');
      else if (exception.name === 'NotReadableError' || exception.name === 'TrackStartError') setStatus('busy');
      else setStatus('error');
      return false;
    }
  }, []);

  const retry = useCallback(async () => { stop(); return start(); }, [start, stop]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; if (videoRef.current) getEngine().detachCamera(videoRef.current); };
  }, []);

  return { videoRef, status, error, start, stop, retry };
}
