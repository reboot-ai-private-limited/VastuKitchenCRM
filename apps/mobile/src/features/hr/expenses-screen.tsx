import { useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_EXPENSE_PROOFS, type ExpenseCategory, type ExpenseDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import type { PickedImage } from '@/lib/api/upload';
import { useSession } from '@/lib/auth/session';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { CATEGORY_LABEL, expenseState } from './expense-helpers';
import { useAddExpense, useCancelExpense, useDecideExpense, useExpenseConfig, useExpenses } from './use-expenses';

const message = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Try again.');

/** My expense claims, and the ones I may approve. Paying them is done on the web. */
export function ExpensesScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const config = useExpenseConfig();
  const mine = useExpenses('mine');
  const inbox = useExpenses('inbox');
  const [view, setView] = useState<'mine' | 'inbox'>('mine');
  const [adding, setAdding] = useState(false);
  const toApprove = inbox.data?.length ?? 0;
  const q = view === 'mine' ? mine : inbox;

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: 'Expenses', headerShadowVisible: false, headerTintColor: colors.primary }} />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[3], paddingBottom: insets.bottom + space[8] }}
        refreshControl={<PullRefresh onRefresh={() => Promise.all([config.refetch(), mine.refetch(), inbox.refetch()])} />}
      >
        {config.data?.enabled ? (
          <Button title="Add expense" size="lg" onPress={() => setAdding(true)} fullWidth />
        ) : config.data ? (
          <Text variant="caption" muted>
            Expense claims are switched off. Ask your Admin.
          </Text>
        ) : null}
        {toApprove > 0 || user?.isLead ? (
          <View style={styles.row}>
            <Chip label="Mine" active={view === 'mine'} onPress={() => setView('mine')} />
            <Chip label={`To approve${toApprove ? ` (${toApprove})` : ''}`} active={view === 'inbox'} onPress={() => setView('inbox')} />
          </View>
        ) : null}
        {q.isPending ? (
          <Skeleton height={96} />
        ) : q.isError ? (
          <View style={{ alignItems: 'center', gap: space[3] }}>
            <Text muted>{message(q.error)}</Text>
            <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
          </View>
        ) : q.data.length === 0 ? (
          <EmptyState icon="file-text" message={view === 'mine' ? 'No expense claims yet.' : 'Nothing to approve.'} />
        ) : (
          q.data.map((c) => <ClaimCard key={c.id} c={c} showName={view === 'inbox'} />)
        )}
      </ScrollView>
      {adding && config.data ? <AddSheet proofAbove={config.data.proofAbove} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/** `actions` replaces the card's own Approve and Reject (the Approvals screen asks for a note). */
export function ClaimCard({ c, showName, actions }: { c: ExpenseDto; showName: boolean; actions?: React.ReactNode }) {
  const decide = useDecideExpense();
  const cancel = useCancelExpense();
  const state = expenseState(c);
  const failed = { onError: (e: unknown) => Alert.alert('Could not save', message(e)) };

  return (
    <Card style={{ gap: space[2] }}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">
            {showName ? `${c.name} · ` : ''}
            {formatINR(c.amount / 100)}
          </Text>
          <Text variant="caption" muted>
            {CATEGORY_LABEL[c.category]} · {formatDay(c.date)}
          </Text>
        </View>
        <Badge label={state.label} t={state.t} />
      </View>
      <Text variant="caption">{c.note}</Text>
      {state.detail ? (
        <Text variant="caption" muted>
          {state.detail}
        </Text>
      ) : null}
      {c.proofs.map((p) => (
        <Button key={p.url} title={`Open ${p.name}`} variant="ghost" size="sm" onPress={() => void Linking.openURL(p.url)} />
      ))}
      {actions ?? (c.canDecide ? (
        <View style={styles.row}>
          <Button title="Approve" size="sm" loading={decide.isPending} onPress={() => decide.mutate({ id: c.id, decision: 'APPROVED' }, failed)} />
          <Button title="Reject" size="sm" variant="outline" disabled={decide.isPending} onPress={() => decide.mutate({ id: c.id, decision: 'REJECTED' }, failed)} />
        </View>
      ) : null)}
      {c.canCancel && !showName ? (
        <Button
          title="Cancel claim"
          variant="ghost"
          size="sm"
          loading={cancel.isPending}
          onPress={() =>
            Alert.alert('Cancel this claim?', `${formatINR(c.amount / 100)} for ${CATEGORY_LABEL[c.category].toLowerCase()}.`, [
              { text: 'Keep it', style: 'cancel' },
              { text: 'Cancel claim', style: 'destructive', onPress: () => cancel.mutate(c.id, failed) },
            ])
          }
        />
      ) : null}
    </Card>
  );
}

function AddSheet({ proofAbove, onClose }: { proofAbove: number; onClose: () => void }) {
  const add = useAddExpense();
  const [date, setDate] = useState(businessDate());
  const [category, setCategory] = useState<ExpenseCategory>('TRAVEL');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<PickedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const keep = (more: PickedImage[]) => setFiles((now) => [...now, ...more].slice(0, MAX_EXPENSE_PROOFS));

  const photo = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError('Allow camera and photo access in Settings to add photos.');
    const opts = { mediaTypes: ['images' as const], quality: 0.7, exif: false };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    keep(res.assets.map((a) => ({ uri: a.uri, name: a.fileName ?? `proof-${Date.now()}.jpg`, type: a.mimeType ?? 'image/jpeg', size: a.fileSize })));
  };
  const pdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!res.canceled) keep(res.assets.map((a) => ({ uri: a.uri, name: a.name, type: 'application/pdf', size: a.size })));
  };

  const send = () => {
    const value = Number(amount);
    if (!(value > 0)) return setError('Enter the amount.');
    if (!note.trim()) return setError('Say what it was for.');
    if (proofAbove > 0 && value > proofAbove && files.length === 0) return setError(`Add a proof: it is needed above ₹${proofAbove}.`);
    setError(null);
    add.mutate(
      { date, category, amount: value, note: note.trim(), files },
      { onSuccess: () => (onClose(), Alert.alert('Sent for approval', 'You will see here when it is approved.')), onError: (e) => setError(message(e)) },
    );
  };

  return (
    <BottomSheet visible onClose={onClose} title="Add expense" footer={<Button title="Send for approval" onPress={send} loading={add.isPending} fullWidth />}>
      <View style={{ gap: space[3] }}>
        <DateField label="Date spent" value={date} onChange={(d) => setDate(d > businessDate() ? businessDate() : d || businessDate())} />
        <View style={styles.row}>
          {(Object.keys(CATEGORY_LABEL) as ExpenseCategory[]).map((k) => (
            <Chip key={k} label={CATEGORY_LABEL[k]} active={k === category} onPress={() => setCategory(k)} />
          ))}
        </View>
        <Input label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <Input label="What it was for" value={note} onChangeText={setNote} maxLength={300} multiline />
        <Text variant="caption" muted>
          Proof ({proofAbove > 0 ? `needed above ₹${proofAbove}` : 'optional'}, up to {MAX_EXPENSE_PROOFS})
        </Text>
        <View style={styles.row}>
          <Button title="Camera" variant="outline" size="sm" onPress={() => void photo(true)} />
          <Button title="Photo" variant="outline" size="sm" onPress={() => void photo(false)} />
          <Button title="PDF" variant="outline" size="sm" onPress={() => void pdf()} />
        </View>
        {files.map((f) => (
          <Button key={f.uri} title={`Remove ${f.name}`} variant="ghost" size="sm" onPress={() => setFiles((now) => now.filter((x) => x.uri !== f.uri))} />
        ))}
        {error ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
