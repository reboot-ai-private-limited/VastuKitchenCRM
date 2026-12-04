'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { RoleName } from '@vastu/contracts';
import Image from 'next/image';
import { NAV, NAV_GROUPS, isActive, navFor } from '@/lib/nav';
import { useMyPermissions } from '@/lib/api/access';
import { useAssistantStatus } from '@/lib/api/assistant';
import { cn } from '@/lib/utils';

export function SidebarNav({ role, onNavigate }: { role: RoleName; onNavigate?: () => void }) {
  const pathname = usePathname();
  const perms = useMyPermissions();
  const assistantStatus = useAssistantStatus(role !== 'CUSTOMER');
  const showAssistant = role !== 'CUSTOMER' && Boolean(assistantStatus.data?.enabled);
  const assistantActive = isActive('/assistant', pathname);
  const items = navFor(role, perms.data);
  return (
    <nav aria-label="Main" className="space-y-5 p-3">
      {showAssistant && (
        <div className="space-y-1">
          <Link
            href="/assistant"
            onClick={onNavigate}
            aria-current={assistantActive ? 'page' : undefined}
            className={cn(
              'relative flex h-10 items-center gap-3 rounded-md px-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              assistantActive
                ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
                : 'text-sidebar-foreground hover:bg-primary-soft/60',
            )}
          >
            {assistantActive && (
              <span
                aria-hidden
                className="bg-primary absolute inset-y-2 left-0 w-0.5 rounded-full"
              />
            )}
            <Image src="/images/vaastu-agent-sidebar.png" alt="" width={24} height={24} className="shrink-0 rounded-md" />
            Vaastu Agent
          </Link>
        </div>
      )}
      {NAV_GROUPS.map((group) => {
        const inGroup = items.filter((i) => i.group === group);
        if (inGroup.length === 0) return null;
        return (
          <div key={group} className="space-y-1">
            {group !== 'Overview' && (
              <p className="text-muted-foreground px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase">
                {group}
              </p>
            )}
            {inGroup.map((item) => {
              const active = isActive(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex h-10 items-center gap-3 rounded-md px-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    active
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
                      : 'text-sidebar-foreground hover:bg-primary-soft/60',
                  )}
                >
                  {active && (
                    <span
                      aria-hidden
                      className="bg-primary absolute inset-y-2 left-0 w-0.5 rounded-full"
                    />
                  )}
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

export { NAV };
