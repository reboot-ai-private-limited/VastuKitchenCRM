import { useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import {
  PHONE_COUNTRIES,
  STANDARD_MM,
  adjustmentsFor,
  cleanTerms,
  lineFromItem,
  picturedColours,
  thicknessesFor,
  withExtra,
  withThickness,
  type CubicleOptions,
  type CubicleQuoteDto,
  type PriceListDto,
} from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { getPriceLists, getProductTypes } from '@/lib/api/endpoints/price-lists';
import { formatINR } from '@/lib/format';
import { emptyQuote, newRow, type QuoteForm, type QuoteRow } from '@/lib/quotation';

const OTHER = 'OTHER';

const usePriceLists = () =>
  useQuery({ queryKey: ['price-lists'], queryFn: ({ signal }) => getPriceLists(signal) });

export interface CubicleState {
  /** A country code, or `OTHER` for one that is only typed. */
  country: string;
  otherCountry: string;
  /** The price list the lines came from; null until one is applied. */
  listId: string | null;
  terms: string[];
  /** The lines as a list filled them, to tell whether someone has changed them since. */
  pristine: string | null;
}

const fromList = (list: PriceListDto): QuoteForm => {
  const rows = list.items.filter((i) => i.preset).map((i) => newRow(lineFromItem(i)));
  return {
    rows: rows.length > 0 ? rows : [newRow({ panel: true })],
    discount: '',
    gst: list.gstPercent,
  };
};
const blankQuote = (): QuoteForm => ({ ...emptyQuote(), rows: [newRow({ panel: true })] });
const snapshot = (q: QuoteForm) =>
  JSON.stringify(q.rows.map((r) => [r.title, r.quantity, r.unit, r.rate, r.description]));

/**
 * Everything a cubicle quotation needs beyond the lines: the market it is for, the price list
 * that fills it, the terms, and what is sent to the server.
 */
export function useCubicle(leadCountry: string, active: boolean) {
  const prices = usePriceLists();
  const products = useQuery({
    queryKey: ['product-types'],
    queryFn: ({ signal }) => getProductTypes(signal),
    enabled: active,
  });
  const [state, setState] = useState<CubicleState>({
    country: leadCountry,
    otherCountry: '',
    listId: null,
    terms: [],
    pristine: null,
  });
  const [quote, setQuote] = useState<QuoteForm>(blankQuote);

  // The lead arrives after the screen does.
  const [seen, setSeen] = useState(leadCountry);
  if (seen !== leadCountry) {
    setSeen(leadCountry);
    if (!state.listId) setState((s) => ({ ...s, country: leadCountry }));
  }

  const lists = (prices.data?.lists ?? []).filter((l) => !l.archived);
  const own = lists.filter((l) => l.country === state.country);
  const options: CubicleOptions = {
    list: lists.find((l) => l.id === state.listId) ?? null,
    choices: prices.data?.choices ?? [],
  };
  const touched = quote.rows.some((r) => r.title.trim()) && snapshot(quote) !== state.pristine;

  const fill = (list: PriceListDto | null, next: CubicleState) => {
    const filled = list ? fromList(list) : blankQuote();
    setQuote(filled);
    setState({
      ...next,
      listId: list?.id ?? null,
      terms: list?.terms ? list.terms.split('\n') : [],
      pristine: snapshot(filled),
    });
  };
  /** Ask before a list replaces lines someone typed or changed. */
  const apply = (list: PriceListDto | null, next: CubicleState = state) => {
    if (!touched) return fill(list, next);
    Alert.alert('Replace the lines?', 'The lines you have entered will be replaced.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: () => fill(list, next) },
    ]);
  };
  const chooseCountry = (code: string) => {
    const theirs = lists.filter((l) => l.country === code);
    const next = { ...state, country: code };
    if (theirs.length === 1) return apply(theirs[0]!, next);
    setState({ ...next, listId: null });
  };

  // The lead's country has one list: fill it in without being asked. Done once per list, while
  // rendering, so a later edit never brings it back.
  // Not while the lead's country is still being taken in: that would fill another country's list.
  const only = active && seen === leadCountry && own.length === 1 ? own[0] : undefined;
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (only && filledFor !== only.id) {
    setFilledFor(only.id);
    if (!state.listId && !touched) fill(only, state);
  }

  const body = ():
    | { ok: true; cubicle: CubicleQuoteDto; terms: string; productTypes: string[] }
    | { ok: false; error: string } => {
    if (!prices.data) return { ok: false, error: 'The price lists have not loaded yet.' };
    const country =
      state.country === OTHER
        ? state.otherCountry.trim()
        : (PHONE_COUNTRIES.find((c) => c.code === state.country)?.name ?? state.country);
    if (!country) return { ok: false, error: 'Enter the country name.' };
    // Never one country's prices under another's name when that other has its own.
    if (own.length > 0 && options.list?.country !== state.country)
      return { ok: false, error: 'Choose which price this is for (B2B or B2C).' };
    return {
      ok: true,
      cubicle: {
        country,
        segment: options.list?.country === state.country ? options.list.segment : null,
        colours: picturedColours(quote.rows, options.choices),
      },
      terms: cleanTerms(state.terms.join('\n')),
      // Typed as a cubicle quotation, so it goes to the Cubicle project when won.
      productTypes: (products.data ?? [])
        .filter((t) => t.key.includes('CUBICLE') && !t.archived)
        .map((t) => t.key),
    };
  };

  return {
    state,
    setState,
    quote,
    setQuote,
    options,
    lists,
    own,
    apply,
    chooseCountry,
    body,
    loading: prices.isPending,
    failed: prices.isError,
    retry: () => void prices.refetch(),
  };
}

type Cubicle = ReturnType<typeof useCubicle>;

/** Where the quotation is for: the country, then B2B or B2C when it has both. */
export function CubicleMarket({ cubicle, disabled }: { cubicle: Cubicle; disabled?: boolean }) {
  const { state, own, lists } = cubicle;
  if (cubicle.loading) return <Text muted>Loading price lists…</Text>;
  if (cubicle.failed)
    return (
      <View style={{ gap: space[2] }}>
        <Text muted>Could not load the price lists.</Text>
        <Button title="Retry" variant="outline" onPress={cubicle.retry} />
      </View>
    );
  return (
    <View style={{ gap: space[2] }} pointerEvents={disabled ? 'none' : 'auto'}>
      <Text variant="caption" muted>Country</Text>
      <View style={styles.chips}>
        {[...PHONE_COUNTRIES, { code: OTHER, name: 'Other…' }].map((c) => (
          <Chip
            key={c.code}
            label={c.name}
            active={state.country === c.code}
            onPress={() => cubicle.chooseCountry(c.code)}
          />
        ))}
      </View>
      {state.country === OTHER ? (
        <TextInput
          value={state.otherCountry}
          onChangeText={(otherCountry) => cubicle.setState({ ...state, otherCountry })}
          placeholder="Country name"
          placeholderTextColor={colors.placeholder}
          style={styles.input}
          accessibilityLabel="Country name"
        />
      ) : null}
      <Text variant="caption" muted>
        {own.length > 0 ? 'Price for' : 'No price list here. Start from'}
      </Text>
      <View style={styles.chips}>
        {(own.length > 0 ? own : lists).map((l) => (
          <Chip
            key={l.id}
            label={own.length > 0 ? (l.segment ?? l.name) : l.name}
            active={state.listId === l.id}
            onPress={() => cubicle.apply(l)}
          />
        ))}
        {own.length === 0 ? (
          <Chip label="Blank" active={!state.listId} onPress={() => cubicle.apply(null)} />
        ) : null}
      </View>
    </View>
  );
}

/** The terms as rows: each can be changed or removed, and more added. */
export function CubicleTerms({ cubicle, disabled }: { cubicle: Cubicle; disabled?: boolean }) {
  const { state } = cubicle;
  const [open, setOpen] = useState(false);
  const set = (terms: string[]) => cubicle.setState({ ...state, terms });
  return (
    <View style={{ gap: space[2] }}>
      <PressableScale
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.disclosure}
      >
        <Text variant="label" style={{ flex: 1 }}>Terms ({state.terms.length})</Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
      </PressableScale>
      {open ? (
        <>
          {state.terms.map((term, i) => (
            <View key={i} style={styles.row}>
              <TextInput
                value={term}
                onChangeText={(v) => set(state.terms.map((t, j) => (j === i ? v : t)))}
                editable={!disabled}
                multiline
                maxLength={500}
                style={[styles.input, { flex: 1 }]}
                accessibilityLabel={`Term ${i + 1}`}
              />
              <Remove
                label={`Remove term ${i + 1}`}
                disabled={disabled}
                onPress={() => set(state.terms.filter((_, j) => j !== i))}
              />
            </View>
          ))}
          <Button title="Add term" variant="outline" disabled={disabled} onPress={() => set([...state.terms, ''])} />
        </>
      ) : null}
    </View>
  );
}

/** Thickness, extras, choices and one-off fields of a line. */
export function LineChoices({
  row,
  number,
  options,
  onChange,
  onCopy,
  disabled,
}: {
  row: QuoteRow;
  number: number;
  options: CubicleOptions;
  onChange: (patch: Partial<QuoteRow>) => void;
  onCopy: () => void;
  disabled?: boolean;
}) {
  const extras = adjustmentsFor(row, options).filter((a) => a.mm === null);
  const shown = row.panel ? options.choices.filter((c) => !row.hidden?.includes(c.id)) : [];
  const removed = row.panel ? options.choices.filter((c) => row.hidden?.includes(c.id)) : [];
  const fields = row.fields ?? [];
  const setField = (id: string, patch: Partial<(typeof fields)[number]>) =>
    onChange({ fields: fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  return (
    <View style={{ gap: space[2] }} pointerEvents={disabled ? 'none' : 'auto'}>
      {row.panel ? (
        <>
          <Text variant="caption" muted>Thickness (mm)</Text>
          <View style={styles.chips}>
            {thicknessesFor(row, options).map((mm) => (
              <Chip
                key={mm}
                label={`${mm}`}
                active={Number(row.mm || STANDARD_MM) === mm}
                onPress={() => onChange(withThickness(row, String(mm), options))}
              />
            ))}
            <TextInput
              value={row.mm ?? ''}
              onChangeText={(v) => onChange(withThickness(row, v, options))}
              keyboardType="number-pad"
              placeholder="Other"
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { width: 90 }]}
              accessibilityLabel={`Item ${number} thickness in mm`}
            />
          </View>
        </>
      ) : null}
      {extras.length > 0 ? (
        <View style={styles.chips}>
          {extras.map((a) => {
            const on = row.extras?.includes(a.id) ?? false;
            return (
              <Chip
                key={a.id}
                label={`${a.label} (${a.amount > 0 ? '+' : '−'}${formatINR(Math.abs(a.amount))})`}
                active={on}
                onPress={() => onChange(withExtra(row, a, !on))}
              />
            );
          })}
        </View>
      ) : null}
      {shown.map((c) => (
        <View key={c.id} style={{ gap: space[1] }}>
          <Text variant="caption" muted>{c.name}</Text>
          <View style={styles.row}>
            <TextInput
              value={row.choices?.[c.id] ?? ''}
              onChangeText={(v) => onChange({ choices: { ...row.choices, [c.id]: v } })}
              maxLength={60}
              placeholder="Type or pick"
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { flex: 1 }]}
              accessibilityLabel={`Item ${number} ${c.name}`}
            />
            <Remove
              label={`Remove ${c.name} from item ${number}`}
              onPress={() => onChange({ hidden: [...(row.hidden ?? []), c.id] })}
            />
          </View>
          <View style={styles.chips}>
            {c.options.map((o) => (
              <Chip
                key={o.id}
                label={o.name ? `${o.code} · ${o.name}` : o.code}
                active={row.choices?.[c.id] === o.code}
                onPress={() => onChange({ choices: { ...row.choices, [c.id]: o.code } })}
              />
            ))}
          </View>
        </View>
      ))}
      {fields.map((f) => (
        <View key={f.id} style={styles.row}>
          <TextInput
            value={f.name}
            onChangeText={(name) => setField(f.id, { name })}
            maxLength={40}
            placeholder="Name"
            placeholderTextColor={colors.placeholder}
            style={[styles.input, { flex: 1 }]}
            accessibilityLabel={`Item ${number} field name`}
          />
          <TextInput
            value={f.value}
            onChangeText={(value) => setField(f.id, { value })}
            maxLength={60}
            placeholder="Value"
            placeholderTextColor={colors.placeholder}
            style={[styles.input, { flex: 1 }]}
            accessibilityLabel={`Item ${number} field value`}
          />
          <Remove
            label={`Remove field from item ${number}`}
            onPress={() => onChange({ fields: fields.filter((x) => x.id !== f.id) })}
          />
        </View>
      ))}
      <View style={styles.chips}>
        {removed.map((c) => (
          <Chip
            key={c.id}
            label={`+ ${c.name}`}
            active={false}
            onPress={() => onChange({ hidden: (row.hidden ?? []).filter((x) => x !== c.id) })}
          />
        ))}
        <Chip
          label="+ Add field"
          active={false}
          onPress={() =>
            onChange({
              fields: [...fields, { id: Math.random().toString(36).slice(2), name: '', value: '' }],
            })
          }
        />
        <Chip label="Copy line" active={false} onPress={onCopy} />
      </View>
    </View>
  );
}

/** Price list items by name only (the price fills in once picked), or a typed one. */
export function ItemSheet({
  visible,
  list,
  current,
  onClose,
  onPick,
  onCustom,
}: {
  visible: boolean;
  list: PriceListDto | null;
  current: string;
  onClose: () => void;
  onPick: (item: PriceListDto['items'][number]) => void;
  onCustom: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const query = text.trim().toLowerCase();
  const items = (list?.items ?? []).filter((i) => i.title.toLowerCase().includes(query));
  const done = (run: () => void) => {
    run();
    setText('');
  };
  return (
    <BottomSheet visible={visible} onClose={() => done(onClose)} title="Choose an item" subtitle={current || undefined}>
      <View style={{ gap: space[2] }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Search or type an item…"
          placeholderTextColor={colors.placeholder}
          style={styles.input}
          accessibilityLabel="Search items"
        />
        {text.trim() ? (
          <Button
            title={`Use “${text.trim()}” as a custom item`}
            variant="outline"
            onPress={() => done(() => onCustom(text.trim()))}
            fullWidth
          />
        ) : null}
        {items.map((i) => (
          <PressableScale
            key={i.id}
            onPress={() => done(() => onPick(i))}
            accessibilityRole="button"
            accessibilityLabel={i.title}
            style={styles.option}
          >
            <Text color={i.title === current ? colors.primary : colors.foreground}>{i.title}</Text>
          </PressableScale>
        ))}
      </View>
    </BottomSheet>
  );
}

function Remove({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.remove}
    >
      <Feather name="x" size={18} color={colors.destructive} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  remove: { minWidth: 32, minHeight: hit, alignItems: 'center', justifyContent: 'center' },
  disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: hit },
  option: {
    minHeight: hit,
    justifyContent: 'center',
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
