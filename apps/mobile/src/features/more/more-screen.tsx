import { Screen } from '@/components/ui/screen';
import { MoreMenuContent } from './more-sheet';

export function MoreScreen() {
  return (
    <Screen title="More" subtitle="Other tools and your account">
      <MoreMenuContent />
    </Screen>
  );
}
