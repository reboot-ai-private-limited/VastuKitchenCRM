'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import type { RoleName } from '@vastu/contracts';
import { NAV, NAV_GROUPS, isActive, isOwnLeadsOnly, navFor } from '@/lib/nav';
import { groupOpen } from '@/lib/nav-collapse';
import { useMyPermissions } from '@/lib/api/access';
import { useOnALead } from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { useAssistantStatus } from '@/lib/api/assistant';
import { cn } from '@/lib/utils';

// Folded groups live in memory only: every fresh load starts fully expanded, and the choice holds
// while you navigate (and across the desktop sidebar and the mobile drawer).
let folded: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const getFolded = () => folded;
const setFolded = (next: ReadonlySet<string>) => {
  folded = next;
  listeners.forEach((l) => l());
};

const linkClass = (active: boolean) =>
  cn(
    'relative flex h-10 items-center gap-3 rounded-md px-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
      : 'text-sidebar-foreground hover:bg-primary-soft/60',
  );

/** Each module (Sales, Operations, HR, Admin) is a heading that folds its pages away; the choice is remembered. */
export function SidebarNav({ role, onNavigate }: { role: RoleName; onNavigate?: () => void }) {
  const pathname = usePathname();
  const perms = useMyPermissions();
  const assistant = useAssistantStatus(role === 'ADMIN');
  const { user } = useAuth();
  const ownOnly = !!perms.data && role !== 'CUSTOMER' && isOwnLeadsOnly(role, perms.data);
  const onALead = useOnALead(ownOnly).data ?? false;
  const items = navFor(role, perms.data, user?.isLead, onALead);
  const collapsed = useSyncExternalStore(subscribe, getFolded, getFolded);
  const toggle = (group: string, open: boolean) => {
    const next = new Set(collapsed);
    if (open) next.add(group);
    else next.delete(group);
    setFolded(next);
  };
  // Landing on a page inside a folded group (a link elsewhere, a redirect) unfolds that group.
  const activeGroup = items.find((i) => isActive(i.href, pathname))?.group;
  useEffect(() => {
    if (!activeGroup || !folded.has(activeGroup)) return;
    const next = new Set(folded);
    next.delete(activeGroup);
    setFolded(next);
  }, [pathname, activeGroup]);

  return (
    <nav aria-label="Main" className="space-y-3 p-3">
      {NAV_GROUPS.map((group) => {
        const inGroup = items.filter((i) => i.group === group);
        if (inGroup.length === 0) return null;
        const open = group === 'Overview' || groupOpen(group, collapsed);
        return (
          <div key={group} className="space-y-1">
            {group !== 'Overview' && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group, open)}
                className="text-muted-foreground hover:text-foreground flex w-full items-center justify-between rounded px-3 pb-1 text-[0.6875rem] font-semibold tracking-wider uppercase focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {group}
                <ChevronDown
                  aria-hidden
                  className={cn('size-3.5 transition-transform', !open && '-rotate-90')}
                />
              </button>
            )}
            {open &&
              inGroup.map((item) => {
                const active = isActive(item.href, pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={linkClass(active)}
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
      {role === 'ADMIN' && assistant.data?.enabled && (
        <Link
          href="/assistant"
          onClick={onNavigate}
          aria-current={isActive('/assistant', pathname) ? 'page' : undefined}
          className={cn(
            'relative flex h-10 items-center gap-3 rounded-md px-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            isActive('/assistant', pathname)
              ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
              : 'text-sidebar-foreground hover:bg-primary-soft/60',
          )}
        >
          <Image src="/images/vaastu-agent-sidebar.png" alt="" width={24} height={24} className="shrink-0 rounded-md" />
          Vaastu Agent
        </Link>
      )}
    </nav>
  );
}

export { NAV };
