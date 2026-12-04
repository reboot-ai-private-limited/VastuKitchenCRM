import type { ReactNode } from 'react';

/** HR pages are listed under the expandable HR entry in the sidebar (components/shell/sidebar-nav.tsx). */
export default function HrLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
