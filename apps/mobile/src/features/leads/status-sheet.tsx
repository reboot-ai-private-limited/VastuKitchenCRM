/** Move a lead to a status. Three statuses also need a date. Queued offline. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { changeLeadStatusBodySchema, type LeadDto, type LeadStatus } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { ROLE_LABEL } from '@/constants/roles';
import { colors, space } from '@/constants/theme';
import { addDays, businessDate, formatDay } from '@/lib/format';
import {
  dateKind,
  initialForm,
  searchPeople,
  statusBody,
  type DateKind,
  type StatusForm,
} from './lead-helpers';
import { STATUS_LABEL } from './lead-meta';
import { useChangeLeadStatus, useTeamCandidates } from './use-leads';
import { useWonProjects, WonProjects } from './won-projects';

const DAYS = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In a week', days: 7 },
] as const;

const TIMES = [
  { label: '10 AM', value: '10:00' },
  { label: '11 AM', value: '11:00' },
  { label: '2 PM', value: '14:00' },
  { label: '4 PM', value: '16:00' },
] as const;

const DATE_LABEL: Record<DateKind, string> = {
  followUp: 'Follow up on',
  measurement: 'Measurement on',
  estimate: 'Estimate on',
};

const EMPTY: StatusForm = { note: '', date: '', time: '11:00', nextAction: '', measurerId: null };

export function StatusSheet({
  leadId,
  lead,
  target,
  onClose,
}: {
  leadId: string;
  lead: LeadDto | undefined;
  target: LeadStatus | null;
  onClose: () => void;
}) {
  const change = useChangeLeadStatus(leadId);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  // Reset the form each time the sheet opens for a (new) target.
  const [prevTarget, setPrevTarget] = useState(target);
  if (prevTarget !== target) {
    setPrevTarget(target);
    setForm(lead && target ? initialForm(lead, target) : EMPTY);
    setError(null);
  }
  const same = !!target && lead?.status === target;
  const lost = target === 'LOST';
  const kind = target ? dateKind(target) : null;
  const set = (patch: Partial<StatusForm>) => setForm((f) => ({ ...f, ...patch }));
  // Winning opens projects: ask which, unless the server says none would be opened.
  const won = useWonProjects(lead, target === 'WON' && !same && !!lead?.winOpensProjects);

  const submit = () => {
    if (!target) return;
    const built = statusBody(target, form, businessDate(), lead);
    if ('error' in built) return setError(built.error);
    if (won.unnamed) return setError('Name each project.');
    const parsed = changeLeadStatusBodySchema.safeParse({ ...built.body, ...won.body() });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the details');
    setError(null);
    change.mutate(parsed.data, {
      onSuccess: onClose,
      onError: (e) => setError(e instanceof Error ? e.message : 'Could not save'),
    });
  };

  return (
    <BottomSheet
      visible={target !== null}
      onClose={onClose}
      title={
        same
          ? kind
            ? 'Reschedule'
            : `Update: ${STATUS_LABEL[target]}`
          : lost
            ? 'Mark lead as lost'
            : `Move to ${target ? STATUS_LABEL[target] : ''}`
      }
      subtitle={
        lost
          ? 'Briefly record why this lead did not go ahead'
          : kind
            ? 'Choose the date'
            : 'Add a note for the timeline (optional)'
      }
      footer={
        <Button
          title={lost && !same ? 'Mark as lost' : 'Save'}
          variant={lost ? 'destructive' : 'default'}
          size="lg"
          loading={change.isPending}
          disabled={won.loading}
          onPress={submit}
          fullWidth
        />
      }
    >
      <View style={{ gap: space[3] }}>
        {kind ? (
          <View style={{ gap: space[2] }}>
            <Input
              label={DATE_LABEL[kind]}
              value={form.date}
              onChangeText={(date) => set({ date })}
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
            <View style={styles.chips}>
              {DAYS.map((d) => {
                const day = addDays(businessDate(), d.days);
                return (
                  <Chip
                    key={d.days}
                    label={d.label}
                    active={form.date === day}
                    onPress={() => set({ date: day })}
                  />
                );
              })}
            </View>
            {kind === 'followUp' ? (
              <Text variant="caption" muted>
                {/^\d{4}-\d{2}-\d{2}$/.test(form.date)
                  ? `Reminder at 9 am on ${formatDay(form.date)}.`
                  : 'The owner gets a reminder at 9 am that day.'}
              </Text>
            ) : null}
          </View>
        ) : null}

        {kind === 'measurement' ? (
          <>
            <View style={{ gap: space[2] }}>
              <Input
                label="At (24 hour)"
                value={form.time}
                onChangeText={(time) => set({ time })}
                placeholder="HH:MM"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
              />
              <View style={styles.chips}>
                {TIMES.map((t) => (
                  <Chip
                    key={t.value}
                    label={t.label}
                    active={form.time === t.value}
                    onPress={() => set({ time: t.value })}
                  />
                ))}
              </View>
            </View>
            <Measurers
              leadId={leadId}
              selected={form.measurerId}
              onSelect={(measurerId) => set({ measurerId })}
            />
          </>
        ) : null}

        {kind === 'followUp' ? (
          <Input
            label="What to do (optional)"
            value={form.nextAction}
            onChangeText={(nextAction) => set({ nextAction })}
            placeholder="e.g. Send the revised quote"
            maxLength={200}
          />
        ) : null}

        <WonProjects won={won} />

        <Input
          label={lost ? 'Why was this lost?' : 'Note (optional)'}
          value={form.note}
          onChangeText={(note) => set({ note })}
          placeholder={lost ? 'e.g. Budget mismatch, went with carpenter' : undefined}
          maxLength={lost ? 500 : 1000}
          multiline
        />

        {error ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Measurers({
  leadId,
  selected,
  onSelect,
}: {
  leadId: string;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const q = useTeamCandidates(leadId, 'OTHER');
  const [search, setSearch] = useState('');
  // Search the role as it reads on screen ("Measurement", not "MEASUREMENT").
  const people = (q.data ?? []).map((p) => ({
    ...p,
    role: (ROLE_LABEL as Record<string, string>)[p.role] ?? p.role,
  }));
  const shown = searchPeople(people, search, selected);
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        Who measures (optional)
      </Text>
      {q.data ? (
        <>
          <Input
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name or role"
            accessibilityLabel="Search who measures"
            autoCorrect={false}
            returnKeyType="search"
          />
          <View style={styles.chips}>
            {shown.map((p) => (
              <Chip
                key={p.id}
                label={`${p.name} · ${p.role}`}
                active={selected === p.id}
                onPress={() => onSelect(selected === p.id ? null : p.id)}
              />
            ))}
          </View>
          {shown.length === 0 ? (
            <Text variant="caption" muted>
              No one matches that search.
            </Text>
          ) : null}
        </>
      ) : (
        <Text variant="caption" muted>
          {q.isError ? 'Could not load people. You can save without choosing.' : 'Loading people...'}
        </Text>
      )}
      <Text variant="caption" muted>
        They join the lead’s team and get its alerts.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
});
