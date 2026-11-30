import { SectionGate } from '@/components/common/section-gate';
import { MyTodosView } from '@/components/todos/my-todos-view';

/** "My assignments": everyone on staff except HR (matches the sidebar in lib/nav.ts). */
export default function TodosPage() {
  return (
    <SectionGate section="todos">
      <MyTodosView />
    </SectionGate>
  );
}
