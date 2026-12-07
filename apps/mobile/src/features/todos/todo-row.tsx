/** One to-do, the same in the project tab, More → To-dos and the home screens. */
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import type { TodoDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { ROLE_LABEL } from '@/constants/roles';
import { colors, font, hit, radius, space, tone, type Tone } from '@/constants/theme';
import { formatDate, formatDay, formatINR } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { cardAction } from './todo-helpers';
import { usePendingTodoDone, useToggleTodo } from './use-todos';

export const teamLabel = (team: string): string =>
  (ROLE_LABEL as Record<string, string>)[team] ?? team;

export function todoFlags(todo: TodoDto): { label: string; tone: Tone }[] {
  const s = todo.system;
  const flags: { label: string; tone: Tone }[] = [];
  if (s?.highImpact) flags.push({ label: 'High impact', tone: 'danger' });
  if (todo.siteRequirement) flags.push({ label: 'Extra', tone: 'violet' });
  if (todo.charge !== null) flags.push({ label: formatINR(todo.charge), tone: 'orange' });
  const team = s?.team ?? todo.extraTeam;
  if (team) flags.push({ label: teamLabel(team), tone: 'neutral' });
  if (s?.dateAtRisk) flags.push({ label: 'Date at risk', tone: 'warning' });
  if (s?.checkAgain) flags.push({ label: 'Check again', tone: 'warning' });
  if (s?.skippedReason) flags.push({ label: 'Not needed', tone: 'neutral' });
  return flags;
}

function Count({ icon, value }: { icon: keyof typeof Feather.glyphMap; value: number }) {
  if (value === 0) return null;
  return (
    <View style={styles.count}>
      <Feather name={icon} size={12} color={colors.inkMuted} />
      <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
        {value}
      </Text>
    </View>
  );
}

export function TodoRow({
  todo,
  context,
  closed = false,
}: {
  todo: TodoDto;
  /** Which project and list, where the row is shown outside its project. */
  context?: string;
  /** A closed project: look, do not change. */
  closed?: boolean;
}) {
  const router = useRouter();
  const toggle = useToggleTodo();
  const pendingDone = usePendingTodoDone(todo.id);
  const isDone = pendingDone ?? todo.completed !== null;
  const action = cardAction(todo, isDone);
  const ticks = action === 'done' || action === 'reopen';
  const flags = todoFlags(todo);
  const open = () => router.push({ pathname: '/todos/[id]', params: { id: todo.id } } as Href);

  const due = todo.completed
    ? `Done ${formatDate(todo.completed.at)}`
    : todo.dueOn
      ? `Due ${formatDay(todo.dueOn)}`
      : null;
  const meta = [due, todo.assignees.map((a) => a.name).join(', ') || 'Unassigned']
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.row}>
      <PressableScale
        disabled={closed || action === 'waiting'}
        onPress={() => {
          softTick();
          if (ticks) toggle.mutate({ id: todo.id, done: !isDone });
          else open();
        }}
        accessibilityRole={ticks ? 'checkbox' : 'button'}
        accessibilityState={ticks ? { checked: isDone, disabled: closed } : { disabled: closed }}
        accessibilityLabel={
          action === 'waiting'
            ? `${todo.title} is waiting`
            : action === 'payment'
              ? `Record payment for ${todo.title}`
              : action === 'upload'
                ? `Upload a file for ${todo.title}`
                : isDone
                  ? `Reopen ${todo.title}`
                  : `Complete ${todo.title}`
        }
        style={styles.lead}
      >
        {ticks ? (
          <View style={[styles.checkbox, isDone && styles.checkboxDone]}>
            {isDone ? <Feather name="check" size={14} color={colors.primaryForeground} /> : null}
          </View>
        ) : action === 'waiting' ? (
          <Feather name="lock" size={18} color={colors.mutedForeground} />
        ) : action === 'upload' ? (
          <Feather name="upload" size={19} color={colors.tealStrong} />
        ) : (
          <Text color={colors.tealStrong} style={styles.rupee}>
            ₹
          </Text>
        )}
      </PressableScale>

      <View style={styles.body}>
        <PressableScale onPress={open} accessibilityLabel={`Open ${todo.title}`} style={styles.text}>
          <Text
            variant="label"
            numberOfLines={2}
            color={isDone || action === 'waiting' ? colors.inkMuted : colors.inkDeep}
            style={isDone ? styles.struck : undefined}
          >
            {todo.title}
          </Text>
          {context ? (
            <Text variant="caption" color={colors.primary} numberOfLines={1}>
              {context}
            </Text>
          ) : null}
          {flags.length > 0 || (!isDone && todo.isOverdue) ? (
            <View style={styles.wrap}>
              {!isDone && todo.isOverdue ? <Badge label="Overdue" t="danger" /> : null}
              {flags.map((f) => (
                <Badge key={f.label} label={f.label} t={f.tone} />
              ))}
            </View>
          ) : null}
          {action === 'waiting' && todo.system && todo.system.waitingFor.length > 0 ? (
            <Text variant="caption" color={tone.warning.fg} numberOfLines={2}>
              Waits for {todo.system.waitingFor.join(', ')}
            </Text>
          ) : null}
          <View style={styles.wrap}>
            <Text variant="caption" color={colors.inkMuted} numberOfLines={1} style={styles.meta}>
              {meta}
            </Text>
            <Count icon="paperclip" value={todo.files.length} />
            <Count icon="image" value={todo.images.length} />
            <Count icon="message-circle" value={todo.commentCount} />
          </View>
        </PressableScale>
        {!closed && (action === 'upload' || action === 'payment') ? (
          <PressableScale onPress={open} style={styles.pill} accessibilityLabel={todo.title}>
            <Text variant="caption" color={colors.primaryPressed} style={styles.pillText}>
              {action === 'upload' ? 'Upload file' : 'Record payment'}
            </Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space[2], paddingRight: space[3] },
  lead: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  rupee: { fontSize: 20, lineHeight: 26, fontFamily: font.semibold },
  body: { flex: 1, gap: space[2], paddingTop: space[1] },
  text: { gap: 4 },
  struck: { textDecorationLine: 'line-through' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  meta: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tabular: { fontVariant: ['tabular-nums'] },
  pill: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space[4],
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
  },
  pillText: { fontFamily: font.semibold },
});
