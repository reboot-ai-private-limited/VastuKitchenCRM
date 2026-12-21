import { RoleGate } from '@/components/common/role-gate';
import { SignInsView } from '@/components/sign-ins/sign-ins-view';

export default function SignInsPage() {
  return (
    <RoleGate roles={['ADMIN', 'OFFICE', 'HR']}>
      <SignInsView />
    </RoleGate>
  );
}
