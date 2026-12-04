'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAssistantStatus } from '@/lib/api/assistant';
import styles from './agent-launcher.module.css';

const SIZE = 72;
const MARGIN = 8;

export function AgentLauncher() {
  const status = useAssistantStatus();
  const router = useRouter();
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('vaastu-agent-position') ?? 'null');
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        setPosition({
          x: Math.max(MARGIN, Math.min(saved.x, window.innerWidth - SIZE - MARGIN)),
          y: Math.max(MARGIN, Math.min(saved.y, window.innerHeight - SIZE - MARGIN)),
        });
      }
    } catch {
      // The launcher remains usable when browser storage is unavailable.
    }
    const clamp = () => setPosition((current) => current && ({
      x: Math.max(MARGIN, Math.min(current.x, window.innerWidth - SIZE - MARGIN)),
      y: Math.max(MARGIN, Math.min(current.y, window.innerHeight - SIZE - MARGIN)),
    }));
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, []);

  if (!status.data?.enabled) return null;
  return (
    <button
      type="button"
      aria-label="Open Vaastu Agent"
      title="Vaastu Agent — drag to move"
      className={`${styles.launcher} fixed right-4 bottom-20 z-50 size-[4.5rem] touch-none select-none rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:bottom-5`}
      data-dragging={dragging}
      style={position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        drag.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current) return;
        const dx = event.clientX - current.x;
        const dy = event.clientY - current.y;
        if (Math.hypot(dx, dy) < 5 && !current.moved) return;
        current.moved = true;
        setDragging(true);
        setPosition({
          x: Math.max(MARGIN, Math.min(current.left + dx, window.innerWidth - SIZE - MARGIN)),
          y: Math.max(MARGIN, Math.min(current.top + dy, window.innerHeight - SIZE - MARGIN)),
        });
      }}
      onPointerUp={(event) => {
        const current = drag.current;
        if (!current?.moved) return;
        const x = Math.max(MARGIN, Math.min(current.left + event.clientX - current.x, window.innerWidth - SIZE - MARGIN));
        const y = Math.max(MARGIN, Math.min(current.top + event.clientY - current.y, window.innerHeight - SIZE - MARGIN));
        const right = Math.max(MARGIN, window.innerWidth - SIZE - MARGIN);
        const bottom = Math.max(MARGIN, window.innerHeight - SIZE - MARGIN);
        const distances = [x - MARGIN, right - x, y - MARGIN, bottom - y];
        const edge = distances.indexOf(Math.min(...distances));
        const next = { x: edge === 0 ? MARGIN : edge === 1 ? right : x, y: edge === 2 ? MARGIN : edge === 3 ? bottom : y };
        setPosition(next);
        setDragging(false);
        try { localStorage.setItem('vaastu-agent-position', JSON.stringify(next)); } catch { /* Storage is optional. */ }
      }}
      onPointerCancel={() => { drag.current = null; setDragging(false); }}
      onClick={(event) => {
        if (event.detail !== 0 && drag.current?.moved) {
          drag.current = null;
          return;
        }
        drag.current = null;
        router.push('/assistant');
      }}
    >
      <Image src="/images/vaastu-agent-floating.png" alt="" width={72} height={72} draggable={false} className={`${styles.icon} pointer-events-none size-full rounded-full object-cover`} />
    </button>
  );
}
