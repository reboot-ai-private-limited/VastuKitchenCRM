'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { INVENTORY_TABS } from '@/lib/inventory-nav';
import { cn } from '@/lib/utils';

export function InventoryTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Inventory" className="flex gap-1 overflow-x-auto border-b">
      {INVENTORY_TABS.map((t) => {
        const active = path === t.href || path.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
              active
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
