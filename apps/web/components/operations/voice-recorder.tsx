'use client';

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

const BARS = 24;

/**
 * Records a voice note in the browser (MediaRecorder): a live level meter and timer while
 * recording, one tap to stop. The parent lists the result with a player, so it can be heard
 * (and removed) before it is attached.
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
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.05));
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const raf = useRef(0);
  const ctx = useRef<AudioContext | null>(null);

  const cleanup = () => {
    cancelAnimationFrame(raf.current);
    void ctx.current?.close();
    ctx.current = null;
    rec.current?.stream.getTracks().forEach((t) => t.stop());
  };
  useEffect(() => cleanup, []);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      r.onstop = () => {
        cleanup();
        const type = r.mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        onRecorded(new File(chunks, `voice-note-${secs}s.${ext}`, { type }), secs);
      };

      // Live level meter: the last BARS loudness samples.
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      audio.createMediaStreamSource(stream).connect(analyser);
      ctx.current = audio;
      const data = new Uint8Array(analyser.frequencyBinCount);
      let last = 0;
      const tick = (t: number) => {
        if (t - last > 80) {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
          setLevels((cur) => [...cur.slice(1), Math.max(0.05, Math.min(1, peak * 2.5))]);
          setSeconds(Math.round((Date.now() - started.current) / 1000));
          last = t;
        }
        raf.current = requestAnimationFrame(tick);
      };

      rec.current = r;
      started.current = Date.now();
      setSeconds(0);
      r.start();
      raf.current = requestAnimationFrame(tick);
      setRecording(true);
    } catch {
      cleanup();
      setError('Microphone not available. Allow microphone access and try again.');
    }
  }

  function stop() {
    rec.current?.stop();
    setRecording(false);
    setLevels(Array(BARS).fill(0.05));
  }

  if (recording)
    return (
      <div className="bg-danger-soft flex items-center gap-2 rounded-full py-1 pr-3 pl-1">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={stop}
          className="rounded-full"
        >
          <Square className="fill-current" /> Stop
        </Button>
        <span className="flex h-6 items-center gap-0.5" aria-hidden>
          {levels.map((l, i) => (
            <span
              key={i}
              className="bg-danger w-1 rounded-full"
              style={{ height: `${l * 100}%` }}
            />
          ))}
        </span>
        <span className="tabular text-danger text-xs font-semibold" aria-live="polite">
          ● {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
      </div>
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={start} disabled={disabled}>
        <Mic /> Record voice note
      </Button>
      {error && <p className="text-danger text-xs">{error}</p>}
    </div>
  );
}
