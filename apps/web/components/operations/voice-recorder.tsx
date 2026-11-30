'use client';

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Records a voice note in the browser (MediaRecorder) and hands back the file. Shows a running
 * timer; stopping is one tap. Browsers without a microphone or permission get a clear message.
 */
export function VoiceRecorder({
  onRecorded,
  disabled,
}: {
  onRecorded: (file: File, seconds: number) => void;
  disabled?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSeconds(Math.round((Date.now() - started.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [recording]);

  useEffect(() => () => rec.current?.stream.getTracks().forEach((t) => t.stop()), []);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = r.mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        onRecorded(new File(chunks, `voice-note.${ext}`, { type }), secs);
      };
      rec.current = r;
      started.current = Date.now();
      setSeconds(0);
      r.start();
      setRecording(true);
    } catch {
      setError('Microphone not available. Allow microphone access and try again.');
    }
  }

  function stop() {
    rec.current?.stop();
    setRecording(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {recording ? (
        <Button type="button" variant="destructive" size="sm" onClick={stop}>
          <Square /> Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={start} disabled={disabled}>
          <Mic /> Voice note
        </Button>
      )}
      {error && <p className="text-danger text-xs">{error}</p>}
    </div>
  );
}
