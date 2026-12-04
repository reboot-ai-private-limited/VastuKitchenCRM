import type { ReactNode } from 'react';

/**
 * HR pages are listed under the HR heading in the sidebar (components/shell/sidebar-nav.tsx).
 * `data-hr` switches on the prototype's look for everything inside (see app/globals.css).
 */
export default function HrLayout({ children }: { children: ReactNode }) {
  return <div data-hr>{children}</div>;
}
