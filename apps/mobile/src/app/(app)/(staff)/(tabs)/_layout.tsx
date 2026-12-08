import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { PillTabBar } from '@/components/ui/pill-tab-bar';
import { AgentLauncher } from '@/features/assistant/agent-launcher';
import {
  HOME_TAB_META,
  isStaffRole,
  STAFF_PRIMARY_TABS,
  type StaffTabKey,
} from '@/constants/roles';
import { useUnreadCount } from '@/features/alerts/use-notifications';
import { useSession } from '@/lib/auth/session';
import { colors } from '@/constants/theme';
import { useOpenCounts } from '@/hooks/use-open-counts';

const CONTENT_TABS: {
  key: StaffTabKey;
  name: string;
  title: string;
  icon: keyof typeof Feather.glyphMap;
}[] = [
  { key: 'home', name: 'home', title: 'Today', icon: 'sun' },
  { key: 'projects', name: 'projects', title: 'Projects', icon: 'layers' },
  { key: 'leads', name: 'leads', title: 'Leads', icon: 'phone-call' },
  { key: 'customers', name: 'customers', title: 'Customers', icon: 'users' },
  { key: 'todos', name: 'todos', title: 'To-dos', icon: 'check-square' },
  { key: 'complaints', name: 'complaints', title: 'Complaints', icon: 'alert-circle' },
  { key: 'team', name: 'team', title: 'Team', icon: 'briefcase' },
  { key: 'alerts', name: 'alerts', title: 'Alerts', icon: 'bell' },
];

function TabIcon({ name, color }: { name: keyof typeof Feather.glyphMap; color: string }) {
  return <Feather name={name} size={22} color={color} />;
}

export default function StaffTabsLayout() {
  const { user } = useSession();
  const unread = useUnreadCount().data;

  const staffRole = user && isStaffRole(user.role) ? user.role : 'ADMIN';
  const allowed = STAFF_PRIMARY_TABS[staffRole];
  const homeMeta = HOME_TAB_META[staffRole];
  const open = useOpenCounts(allowed.includes('projects'), allowed.includes('leads'));
  const count = (key: StaffTabKey) =>
    key === 'alerts' ? unread : key === 'projects' ? open.projects : key === 'leads' ? open.leads : 0;

  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) => <PillTabBar {...props} accessory={<AgentLauncher />} />}
      screenOptions={{ headerShown: false, animation: 'fade', lazy: true }}
    >
      {CONTENT_TABS.map((t) => {
        const n = count(t.key) ?? 0;
        const title = t.key === 'home' ? homeMeta.title : t.title;
        const icon = t.key === 'home' ? homeMeta.icon : t.icon;
        return (
          <Tabs.Screen
            key={t.key}
            name={t.name}
            options={{
              title,
              tabBarBadge: n > 0 ? (n > 99 ? '99+' : n) : undefined,
              // Red asks for action (alerts); teal only counts what is open.
              tabBarBadgeStyle: t.key === 'alerts' ? undefined : { backgroundColor: colors.tealStrong },
              // Hidden tabs stay routable (More opens them); href: null would make them unreachable.
              tabBarItemStyle: allowed.includes(t.key) ? undefined : { display: 'none' },
              tabBarIcon: ({ color }) => <TabIcon name={icon} color={String(color)} />,
            }}
          />
        );
      })}

      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color }) => <TabIcon name="grid" color={String(color)} />,
        }}
      />
    </Tabs>
  );
}
