'use client';

import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type WaveSurfer from 'wavesurfer.js';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const SPEEDS = [1, 1.5, 2] as const;
const fmt = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** Reads a theme colour token so the waveform follows light and dark mode. */
const token = (name: string, fallback: string) => {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? (v.startsWith('#') || v.includes('(') ? v : `hsl(${v})`) : fallback;
};

/**
 * A voice note: waveform you can tap to jump to, play/pause, 10 s back/forward and 1× / 1.5× / 2×.
 * `durationSec` shows the length before the audio has loaded.
 */
export function VoicePlayer({
  url,
  durationSec,
  className,
}: {
  url: string;
  durationSec?: number | null;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const ws = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(durationSec ?? 0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let instance: WaveSurfer | null = null;
    void import('wavesurfer.js').then(({ default: WS }) => {
      if (cancelled || !box.current) return;
      instance = WS.create({
        container: box.current,
        url,
        height: 36,
        barWidth: 2,
        barGap: 2,
        barRadius: 2,
        cursorWidth: 0,
        waveColor: token('--muted-foreground', '#94a3b8'),
        progressColor: token('--primary', '#2563eb'),
        normalize: true,
      });
      instance.on('ready', (d) => setLength(d));
      instance.on('timeupdate', (t) => setTime(t));
      instance.on('play', () => setPlaying(true));
      instance.on('pause', () => setPlaying(false));
      instance.on('finish', () => setPlaying(false));
      instance.on('error', () => setFailed(true));
      ws.current = instance;
    });
    return () => {
      cancelled = true;
      instance?.destroy();
      ws.current = null;
    };
  }, [url]);

  if (failed)
    return (
      <audio src={url} controls className={cn('h-10 w-full max-w-sm', className)}>
        <track kind="captions" />
      </audio>
    );

  return (
    <div
      className={cn(
        'bg-secondary flex w-full max-w-md items-center gap-1.5 rounded-full py-1 pr-3 pl-1',
        className,
      )}
    >
      <Button
        type="button"
        size="icon"
        className="size-9 shrink-0 rounded-full"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => void ws.current?.playPause()}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Back 10 seconds"
        onClick={() => ws.current?.skip(-10)}
      >
        <RotateCcw />
      </Button>
      <div ref={box} className="min-w-0 flex-1 cursor-pointer" aria-label="Voice note waveform" />
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Forward 10 seconds"
        onClick={() => ws.current?.skip(10)}
      >
        <RotateCw />
      </Button>
      <span className="tabular text-muted-foreground w-20 text-right text-xs">
        {fmt(time)} / {fmt(length)}
      </span>
      <button
        type="button"
        aria-label={`Playback speed ${speed}×`}
        className="bg-card rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold"
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
          setSpeed(next);
          ws.current?.setPlaybackRate(next, true);
        }}
      >
        {speed}×
      </button>
    </div>
  );
}
