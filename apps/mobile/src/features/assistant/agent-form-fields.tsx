import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  LEAD_PRODUCTS_OF_INTEREST,
  LEAD_SOURCES,
  PHONE_COUNTRIES,
  STOCK_UNITS,
  type AssistantFormOptionDto,
  type AssistantFormRequestDto,
  type LeadProductOfInterest,
  type LeadSource,
  type PhoneDialCode,
  type StockUnit,
} from '@vastu/contracts';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PhoneField } from '@/components/ui/phone-field';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { PRODUCT_LABEL, SOURCE_LABEL } from '@/features/leads/lead-meta';

export interface MobileAgentFormDraft {
  name: string;
  phone: string;
  phoneDial: PhoneDialCode | undefined;
  altPhone: string;
  email: string;
  city: string;
  notes: string;
  source: LeadSource | '';
  productsOfInterest: LeadProductOfInterest[];
  projectMode: 'lead' | 'customer';
  leadId: string;
  customerId: string;
  siteAddress: string;
  value: string;
  projectId: string;
  description: string;
  title: string;
  dueOn: string;
  assigneeIds: string[];
  unit: StockUnit;
  category: string;
  openingQuantity: string;
  minLevel: string;
}

export function buildMobileFormDraft(form: AssistantFormRequestDto): MobileAgentFormDraft {
  const v = form.initialValues ?? {};
  const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  const numStr = (k: string) =>
    typeof v[k] === 'number' && Number.isFinite(v[k]) ? String(v[k]) : '';
  const customerId = str('customerId');
  const leadId = str('leadId');
  const rawDial = str('phoneDial');
  const phoneDial = PHONE_COUNTRIES.find((c) => c.dial === rawDial)?.dial;

  return {
    name: str('name'),
    phone: str('phone'),
    phoneDial,
    altPhone: str('altPhone'),
    email: str('email'),
    city: str('city'),
    notes: str('notes'),
    source: (LEAD_SOURCES.includes(str('source') as LeadSource) ? str('source') : '') as
      | LeadSource
      | '',
    productsOfInterest: Array.isArray(v['productsOfInterest'])
      ? (v['productsOfInterest'] as LeadProductOfInterest[])
      : [],
    projectMode: customerId && !leadId ? 'customer' : 'lead',
    leadId,
    customerId,
    siteAddress: str('siteAddress'),
    value: numStr('value'),
    projectId: str('projectId'),
    description: str('description'),
    title: str('title'),
    dueOn: str('dueOn'),
    assigneeIds: Array.isArray(v['assigneeIds']) ? (v['assigneeIds'] as string[]) : [],
    unit: (STOCK_UNITS.includes(str('unit') as StockUnit) ? str('unit') : 'pcs') as StockUnit,
    category: str('category'),
    openingQuantity: numStr('openingQuantity') || '0',
    minLevel: numStr('minLevel') || '0',
  };
}

function OptionPickerList({
  label,
  options,
  selectedId,
  onPick,
  placeholder,
}: {
  label: string;
  options: AssistantFormOptionDto[];
  selectedId: string;
  onPick: (opt: AssistantFormOptionDto | null) => void;
  placeholder: string;
}) {
  const [search, setSearch] = useState('');
  const chosen = options.find((o) => o.id === selectedId) ?? null;

  if (chosen) {
    return (
      <View style={styles.fieldGroup}>
        <Text variant="label" color={colors.inkDeep}>
          {label}
        </Text>
        <View style={styles.selectedRow}>
          <View style={styles.selectedInfo}>
            <Text variant="label">{chosen.label}</Text>
            {chosen.sublabel ? (
              <Text variant="caption" muted>
                {chosen.sublabel}
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" onPress={() => onPick(null)} style={styles.changeBtn}>
            <Text variant="caption" color={colors.primary}>
              Change
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const q = search.trim().toLowerCase();
  const filtered = q
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(q) || (o.sublabel?.toLowerCase().includes(q) ?? false),
      )
    : options;

  return (
    <View style={styles.fieldGroup}>
      <Input label={label} placeholder={placeholder} value={search} onChangeText={setSearch} />
      <View style={styles.optionBox}>
        {filtered.length === 0 ? (
          <Text variant="caption" muted style={styles.emptyOption}>
            No matches found.
          </Text>
        ) : (
          filtered.slice(0, 8).map((o) => (
            <Pressable
              key={o.id}
              accessibilityRole="button"
              onPress={() => onPick(o)}
              style={styles.optionRow}
            >
              <Text style={styles.optionLabel} numberOfLines={1}>
                {o.label}
              </Text>
              {o.sublabel ? (
                <Text variant="caption" muted>
                  {o.sublabel}
                </Text>
              ) : null}
            </Pressable>
          ))
        )}
      </View>
    </View>
  );
}

export function MobileAgentFormFields({
  form,
  draft,
  setField,
  errors,
}: {
  form: AssistantFormRequestDto;
  draft: MobileAgentFormDraft;
  setField: <K extends keyof MobileAgentFormDraft>(key: K, val: MobileAgentFormDraft[K]) => void;
  errors: Record<string, string>;
}) {
  const projects = form.options?.projects ?? [];
  const leads = form.options?.leads ?? [];
  const customers = form.options?.customers ?? [];
  const staff = form.options?.staff ?? [];

  switch (form.kind) {
    case 'CREATE_LEAD':
      return (
        <View style={styles.stack}>
          <Input
            label="Name *"
            placeholder="Customer full name"
            value={draft.name}
            onChangeText={(v) => setField('name', v)}
          />
          {errors['name'] ? <Text variant="caption" color={colors.destructive}>{errors['name']}</Text> : null}

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Phone *
            </Text>
            <PhoneField
              defaultDial={draft.phoneDial}
              value={draft.phone}
              onChangeText={(v) => setField('phone', v)}
            />
            {errors['phone'] ? <Text variant="caption" color={colors.destructive}>{errors['phone']}</Text> : null}
          </View>

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Source *
            </Text>
            <View style={styles.chipWrap}>
              {LEAD_SOURCES.map((s) => (
                <Chip
                  key={s}
                  label={SOURCE_LABEL[s]}
                  active={draft.source === s}
                  onPress={() => setField('source', s)}
                />
              ))}
            </View>
            {errors['source'] ? <Text variant="caption" color={colors.destructive}>{errors['source']}</Text> : null}
          </View>

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Products of interest
            </Text>
            <View style={styles.chipWrap}>
              {LEAD_PRODUCTS_OF_INTEREST.map((p) => {
                const active = draft.productsOfInterest.includes(p);
                return (
                  <Chip
                    key={p}
                    label={PRODUCT_LABEL[p]}
                    active={active}
                    onPress={() =>
                      setField(
                        'productsOfInterest',
                        active
                          ? draft.productsOfInterest.filter((x) => x !== p)
                          : [...draft.productsOfInterest, p],
                      )
                    }
                  />
                );
              })}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Alternate phone
            </Text>
            <PhoneField
              accessibilityLabel="Alternate mobile number"
              value={draft.altPhone}
              onChangeText={(v) => setField('altPhone', v)}
            />
            {errors['altPhone'] ? <Text variant="caption" color={colors.destructive}>{errors['altPhone']}</Text> : null}
          </View>

          <Input
            label="Email"
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="name@example.com"
            value={draft.email}
            onChangeText={(v) => setField('email', v)}
          />
          {errors['email'] ? <Text variant="caption" color={colors.destructive}>{errors['email']}</Text> : null}

          <Input label="City" placeholder="City or area" value={draft.city} onChangeText={(v) => setField('city', v)} />
          <Input
            label="Notes"
            multiline
            placeholder="Requirements or remarks"
            value={draft.notes}
            onChangeText={(v) => setField('notes', v)}
          />
        </View>
      );

    case 'CREATE_PROJECT':
      return (
        <View style={styles.stack}>
          <View style={styles.chipWrap}>
            <Chip
              label="From a lead"
              active={draft.projectMode === 'lead'}
              onPress={() => setField('projectMode', 'lead')}
            />
            <Chip
              label="Existing customer"
              active={draft.projectMode === 'customer'}
              onPress={() => setField('projectMode', 'customer')}
            />
          </View>

          {draft.projectMode === 'lead' ? (
            <OptionPickerList
              label="Lead *"
              options={leads}
              selectedId={draft.leadId}
              placeholder="Search leads…"
              onPick={(opt) => {
                setField('leadId', opt?.id ?? '');
                if (opt && !draft.name.trim()) setField('name', `${opt.label}’s project`);
              }}
            />
          ) : (
            <OptionPickerList
              label="Customer *"
              options={customers}
              selectedId={draft.customerId}
              placeholder="Search customers…"
              onPick={(opt) => {
                setField('customerId', opt?.id ?? '');
                if (opt && !draft.name.trim()) setField('name', `${opt.label}’s project`);
              }}
            />
          )}
          {errors['leadId'] || errors['customerId'] ? (
            <Text variant="caption" color={colors.destructive}>
              {errors['leadId'] ?? errors['customerId']}
            </Text>
          ) : null}

          <Input
            label="Project name *"
            placeholder="e.g. Sharma’s Kitchen"
            value={draft.name}
            onChangeText={(v) => setField('name', v)}
          />
          {errors['name'] ? <Text variant="caption" color={colors.destructive}>{errors['name']}</Text> : null}

          <Input
            label="Site address"
            placeholder="Optional address"
            value={draft.siteAddress}
            onChangeText={(v) => setField('siteAddress', v)}
          />
          <Input
            label="Value in ₹"
            keyboardType="number-pad"
            placeholder="Optional order value"
            value={draft.value}
            onChangeText={(v) => setField('value', v)}
          />
          {errors['value'] ? <Text variant="caption" color={colors.destructive}>{errors['value']}</Text> : null}
        </View>
      );

    case 'RAISE_COMPLAINT':
      return (
        <View style={styles.stack}>
          <OptionPickerList
            label="Project *"
            options={projects}
            selectedId={draft.projectId}
            placeholder="Search projects…"
            onPick={(opt) => setField('projectId', opt?.id ?? '')}
          />
          {errors['projectId'] ? <Text variant="caption" color={colors.destructive}>{errors['projectId']}</Text> : null}

          <Input
            label="What is the problem? *"
            multiline
            placeholder="Describe the issue…"
            value={draft.description}
            onChangeText={(v) => setField('description', v)}
          />
          {errors['description'] ? (
            <Text variant="caption" color={colors.destructive}>
              {errors['description']}
            </Text>
          ) : null}
        </View>
      );

    case 'CREATE_TODO':
      return (
        <View style={styles.stack}>
          <OptionPickerList
            label="Project *"
            options={projects}
            selectedId={draft.projectId}
            placeholder="Search projects…"
            onPick={(opt) => setField('projectId', opt?.id ?? '')}
          />
          {errors['projectId'] ? <Text variant="caption" color={colors.destructive}>{errors['projectId']}</Text> : null}

          <Input
            label="To-do title *"
            placeholder="What needs to be done?"
            value={draft.title}
            onChangeText={(v) => setField('title', v)}
          />
          {errors['title'] ? <Text variant="caption" color={colors.destructive}>{errors['title']}</Text> : null}

          <Input
            label="Due date (YYYY-MM-DD)"
            placeholder="e.g. 2026-12-15"
            value={draft.dueOn}
            onChangeText={(v) => setField('dueOn', v)}
          />
          {errors['dueOn'] ? <Text variant="caption" color={colors.destructive}>{errors['dueOn']}</Text> : null}

          {staff.length > 0 ? (
            <View style={styles.fieldGroup}>
              <Text variant="label" color={colors.inkDeep}>
                Assign to
              </Text>
              <View style={styles.chipWrap}>
                {staff.slice(0, 12).map((u) => {
                  const active = draft.assigneeIds.includes(u.id);
                  return (
                    <Chip
                      key={u.id}
                      label={u.label}
                      active={active}
                      onPress={() =>
                        setField(
                          'assigneeIds',
                          active
                            ? draft.assigneeIds.filter((id) => id !== u.id)
                            : [...draft.assigneeIds, u.id],
                        )
                      }
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          <Input
            label="Notes"
            multiline
            placeholder="Optional details"
            value={draft.notes}
            onChangeText={(v) => setField('notes', v)}
          />
        </View>
      );

    case 'CREATE_CUSTOMER':
      return (
        <View style={styles.stack}>
          <Input
            label="Name *"
            placeholder="Customer name"
            value={draft.name}
            onChangeText={(v) => setField('name', v)}
          />
          {errors['name'] ? <Text variant="caption" color={colors.destructive}>{errors['name']}</Text> : null}

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Phone *
            </Text>
            <PhoneField
              defaultDial={draft.phoneDial}
              value={draft.phone}
              onChangeText={(v) => setField('phone', v)}
            />
            {errors['phone'] ? <Text variant="caption" color={colors.destructive}>{errors['phone']}</Text> : null}
          </View>

          <Input label="City" placeholder="Optional city" value={draft.city} onChangeText={(v) => setField('city', v)} />
        </View>
      );

    case 'CREATE_STOCK_ITEM':
      return (
        <View style={styles.stack}>
          <Input
            label="Item name *"
            placeholder="e.g. Soft-close hinge"
            value={draft.name}
            onChangeText={(v) => setField('name', v)}
          />
          {errors['name'] ? <Text variant="caption" color={colors.destructive}>{errors['name']}</Text> : null}

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Unit *
            </Text>
            <View style={styles.chipWrap}>
              {STOCK_UNITS.map((u) => (
                <Chip key={u} label={u} active={draft.unit === u} onPress={() => setField('unit', u)} />
              ))}
            </View>
          </View>

          <Input
            label="Category"
            placeholder="e.g. Hardware"
            value={draft.category}
            onChangeText={(v) => setField('category', v)}
          />
          <View style={styles.row2}>
            <View style={styles.col}>
              <Input
                label="Opening qty"
                keyboardType="decimal-pad"
                value={draft.openingQuantity}
                onChangeText={(v) => setField('openingQuantity', v)}
              />
            </View>
            <View style={styles.col}>
              <Input
                label="Min alert level"
                keyboardType="decimal-pad"
                value={draft.minLevel}
                onChangeText={(v) => setField('minLevel', v)}
              />
            </View>
          </View>
        </View>
      );

    case 'CREATE_STAFF_DRAFT':
      return (
        <View style={styles.stack}>
          <Input
            label="Full name *"
            placeholder="Staff member name"
            value={draft.name}
            onChangeText={(v) => setField('name', v)}
          />
          {errors['name'] ? <Text variant="caption" color={colors.destructive}>{errors['name']}</Text> : null}

          <View style={styles.fieldGroup}>
            <Text variant="label" color={colors.inkDeep}>
              Phone *
            </Text>
            <PhoneField
              defaultDial={draft.phoneDial}
              value={draft.phone}
              onChangeText={(v) => setField('phone', v)}
            />
            {errors['phone'] ? <Text variant="caption" color={colors.destructive}>{errors['phone']}</Text> : null}
          </View>
        </View>
      );
  }
}

const styles = StyleSheet.create({
  stack: { gap: space[3] },
  fieldGroup: { gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  selectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
  },
  selectedInfo: { flex: 1 },
  changeBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  optionBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: space[3],
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  optionLabel: { flex: 1 },
  emptyOption: { padding: space[3], textAlign: 'center' },
  row2: { flexDirection: 'row', gap: space[2] },
  col: { flex: 1 },
});
