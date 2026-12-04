import Image from 'next/image';
import { cn } from '@/lib/utils';

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn('inline-flex overflow-hidden', compact ? 'w-8' : 'w-48 max-w-full', className)}
    >
      <Image
        src="/images/vaastu-kitchen-logo.png"
        alt="Vaastu Kitchen — Modular Kitchen & Furniture"
        width={1600}
        height={247}
        sizes="(max-width: 768px) 160px, 192px"
        className={cn('h-auto max-w-none', compact ? 'w-[12.375rem]' : 'w-full')}
        priority
      />
    </span>
  );
}
