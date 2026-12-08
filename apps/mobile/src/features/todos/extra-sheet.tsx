/** Something more the site needs: what, who does it, and (for payment people) what it costs. */
import { designSettled } from '@vastu/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { STAFF_ROLES, type ProjectDto, type StaffRole } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { parseRupees } from './todo-helpers';
import { teamLabel } from './todo-row';
import { useAddExtra, useMayRecordPayments } from './use-todo-actions';

export function ExtraSheet({
  project,
  onClose,
  onCreated,
}: {
  project: ProjectDto;
  onClose: () => void;
  /** Opens it, to attach photos or files. */
  onCreated: (todoId: string) => void;
}) {
  const mayRecord = useMayRecordPayments();
  // A charge is only accepted once the design is approved.
  const canCharge = mayRecord && designSettled(project.designStage);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [team, setTeam] = useState<StaffRole | null>(null);
  const [charge, setCharge] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = useAddExtra(project.id);

  const submit = () => {
    if (!title.trim() || add.isPending) return;
    const amount = charge.trim() ? parseRupees(charge) : null;
    if (charge.trim() && amount === null) return setError('Enter the charge in whole rupees.');
    setError(null);
    add.mutate(
      {
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        siteRequirement: true,
        ...(team ? { team } : {}),
        ...(canCharge && amount ? { charge: amount } : {}),
      },
      {
        onSuccess: (todo) => {
          onClose();
          onCreated(todo.id);
        },
        onError: (e) =>
          setError(
            e instanceof ApiError
              ? e.message
              : 'Could not reach the server. Check the list before adding it again.',
          ),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !add.isPending && onClose()}
      title="Extra requirement"
      subtitle="Handover waits until it is done. Add photos or files next."
      footer={
        <Button
          title="Add"
          onPress={submit}
          loading={add.isPending}
          disabled={!title.trim()}
          fullWidth
        />
      }
    >
      <Input label="What is needed?" value={title} onChangeText={setTitle} maxLength={200} />
        <Input label="Description (optional)" value={notes} onChangeText={setNotes} multiline />
      <Text variant="label" color={colors.inkDeep}>
        Who does it
      </Text>
      <View style={styles.chips}>
        <Chip label="Decide later" active={team === null} onPress={() => setTeam(null)} />
        {STAFF_ROLES.map((r) => (
          <Chip key={r} label={teamLabel(r)} active={team === r} onPress={() => setTeam(r)} />
        ))}
      </View>
      {canCharge ? (
        <Input
          label="Charge to customer (₹)"
          value={charge}
          onChangeText={setCharge}
          keyboardType="number-pad"
          placeholder="Leave empty if free"
        />
      ) : null}
      {error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
});
