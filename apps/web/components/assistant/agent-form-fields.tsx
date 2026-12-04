'use client';

import {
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
import { Check, Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ProductInterestPicker } from '@/components/leads/product-interest-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SOURCE_LABEL } from '@/lib/leads';
import { cn } from '@/lib/utils';

export interface AgentFormDraft {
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
  listName: string;
  assigneeIds: string[];
  unit: StockUnit | '';
  category: string;
  openingQuantity: string;
  minLevel: string;
}

export function buildInitialFormDraft(form: AssistantFormRequestDto): AgentFormDraft {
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
    listName: str('listName'),
    assigneeIds: Array.isArray(v['assigneeIds']) ? (v['assigneeIds'] as string[]) : [],
    unit: (STOCK_UNITS.includes(str('unit') as StockUnit) ? str('unit') : 'pcs') as StockUnit | '',
    category: str('category'),
    openingQuantity: numStr('openingQuantity') || '0',
    minLevel: numStr('minLevel') || '0',
  };
}

function FieldError({
  id,
  error,
  duplicateLeadId,
}: {
  id: string;
  error?: string;
  duplicateLeadId?: string | null;
}) {
  if (!error) return null;
  return (
    <p id={id} className="text-danger text-xs">
      {error}{' '}
      {duplicateLeadId && (
        <Link href={`/leads/${duplicateLeadId}`} className="underline">
          Open lead
        </Link>
      )}
    </p>
  );
}

function OptionSearchPicker({
  options,
  selectedId,
  onPick,
  placeholder,
  emptyText,
  disabled,
}: {
  options: AssistantFormOptionDto[];
  selectedId: string;
  onPick: (opt: AssistantFormOptionDto | null) => void;
  placeholder: string;
  emptyText: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const chosen = options.find((o) => o.id === selectedId) ?? null;

  if (chosen) {
    return (
      <div className="bg-secondary flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm">
        <span className="min-w-0 truncate">
          <span className="font-medium">{chosen.label}</span>
          {chosen.sublabel && (
            <span className="text-muted-foreground tabular"> · {chosen.sublabel}</span>
          )}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => onPick(null)}
        >
          Change
        </Button>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(q) || (o.sublabel?.toLowerCase().includes(q) ?? false),
      )
    : options;

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
          aria-hidden
        />
        <Input
          aria-label={placeholder}
          placeholder={placeholder}
          disabled={disabled}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-8"
        />
      </div>
      <ul className="max-h-40 divide-y overflow-y-auto rounded-lg border">
        {filtered.length === 0 ? (
          <li className="text-muted-foreground p-3 text-center text-xs">{emptyText}</li>
        ) : (
          filtered.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(o)}
                className="hover:bg-primary-soft/50 focus-visible:bg-primary-soft/50 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs outline-none"
              >
                <span className="truncate font-medium">{o.label}</span>
                {o.sublabel && (
                  <span className="text-muted-foreground tabular shrink-0">{o.sublabel}</span>
                )}
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

export function AgentFormFields({
  form,
  draft,
  setField,
  errors,
  duplicateLeadId,
  disabled,
}: {
  form: AssistantFormRequestDto;
  draft: AgentFormDraft;
  setField: <K extends keyof AgentFormDraft>(key: K, val: AgentFormDraft[K]) => void;
  errors: Record<string, string>;
  duplicateLeadId: string | null;
  disabled: boolean;
}) {
  const uid = form.id;
  const projects = form.options?.projects ?? [];
  const leads = form.options?.leads ?? [];
  const customers = form.options?.customers ?? [];
  const staff = form.options?.staff ?? [];

  switch (form.kind) {
    case 'CREATE_LEAD':
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-name`}>Name *</Label>
              <Input
                id={`${uid}-name`}
                disabled={disabled}
                maxLength={120}
                value={draft.name}
                onChange={(e) => setField('name', e.target.value)}
                aria-invalid={Boolean(errors['name'])}
              />
              <FieldError id={`${uid}-name-err`} error={errors['name']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-source`}>Source *</Label>
              <Select
                value={draft.source}
                disabled={disabled}
                onValueChange={(v) => setField('source', v as LeadSource)}
              >
                <SelectTrigger id={`${uid}-source`} className="w-full" aria-invalid={Boolean(errors['source'])}>
                  <SelectValue placeholder="Where did this lead come from?" />
                </SelectTrigger>
                <SelectContent>
                  {LEAD_SOURCES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {SOURCE_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id={`${uid}-source-err`} error={errors['source']} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-phone`}>Phone *</Label>
              <PhoneInput
                id={`${uid}-phone`}
                disabled={disabled}
                defaultDial={draft.phoneDial}
                value={draft.phone}
                onChange={(v) => setField('phone', v)}
                aria-invalid={Boolean(errors['phone'])}
              />
              <FieldError
                id={`${uid}-phone-err`}
                error={errors['phone']}
                duplicateLeadId={duplicateLeadId}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-altPhone`}>Alternate phone</Label>
              <PhoneInput
                id={`${uid}-altPhone`}
                disabled={disabled}
                value={draft.altPhone}
                onChange={(v) => setField('altPhone', v)}
                aria-invalid={Boolean(errors['altPhone'])}
              />
              <FieldError id={`${uid}-altPhone-err`} error={errors['altPhone']} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-products`}>Product of interest</Label>
            <ProductInterestPicker
              id={`${uid}-products`}
              value={draft.productsOfInterest}
              onChange={(v) => setField('productsOfInterest', v)}
              disabled={disabled}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-email`}>Email</Label>
              <Input
                id={`${uid}-email`}
                type="email"
                disabled={disabled}
                value={draft.email}
                onChange={(e) => setField('email', e.target.value)}
                aria-invalid={Boolean(errors['email'])}
              />
              <FieldError id={`${uid}-email-err`} error={errors['email']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-city`}>City</Label>
              <Input
                id={`${uid}-city`}
                disabled={disabled}
                maxLength={500}
                value={draft.city}
                onChange={(e) => setField('city', e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-notes`}>Notes</Label>
            <Textarea
              id={`${uid}-notes`}
              rows={2}
              disabled={disabled}
              maxLength={2000}
              value={draft.notes}
              onChange={(e) => setField('notes', e.target.value)}
            />
          </div>
        </div>
      );

    case 'CREATE_PROJECT':
      return (
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Customer source"
            className="bg-card inline-flex w-fit rounded-lg border p-0.5"
          >
            {(['lead', 'customer'] as const).map((m) => (
              <Button
                key={m}
                type="button"
                role="tab"
                aria-selected={draft.projectMode === m}
                variant={draft.projectMode === m ? 'secondary' : 'ghost'}
                size="sm"
                disabled={disabled}
                onClick={() => setField('projectMode', m)}
              >
                {m === 'lead' ? 'From a lead' : 'Existing customer'}
              </Button>
            ))}
          </div>

          {draft.projectMode === 'lead' ? (
            <OptionSearchPicker
              options={leads}
              selectedId={draft.leadId}
              disabled={disabled}
              placeholder="Filter leads by name or phone…"
              emptyText="No matching leads found."
              onPick={(opt) => {
                setField('leadId', opt?.id ?? '');
                if (opt && !draft.name.trim()) setField('name', `${opt.label}’s project`);
              }}
            />
          ) : (
            <OptionSearchPicker
              options={customers}
              selectedId={draft.customerId}
              disabled={disabled}
              placeholder="Filter customers by name or phone…"
              emptyText="No matching customers found."
              onPick={(opt) => {
                setField('customerId', opt?.id ?? '');
                if (opt && !draft.name.trim()) setField('name', `${opt.label}’s project`);
              }}
            />
          )}
          <FieldError id={`${uid}-who-err`} error={errors['customerId'] ?? errors['leadId']} />

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-pname`}>Project name *</Label>
            <Input
              id={`${uid}-pname`}
              disabled={disabled}
              maxLength={160}
              value={draft.name}
              onChange={(e) => setField('name', e.target.value)}
              aria-invalid={Boolean(errors['name'])}
            />
            <FieldError id={`${uid}-pname-err`} error={errors['name']} />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-site`}>Site address</Label>
              <Input
                id={`${uid}-site`}
                disabled={disabled}
                maxLength={500}
                value={draft.siteAddress}
                onChange={(e) => setField('siteAddress', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-value`}>Value in ₹</Label>
              <Input
                id={`${uid}-value`}
                inputMode="numeric"
                disabled={disabled}
                value={draft.value}
                onChange={(e) => setField('value', e.target.value)}
                aria-invalid={Boolean(errors['value'])}
              />
              <FieldError id={`${uid}-val-err`} error={errors['value']} />
            </div>
          </div>
        </div>
      );

    case 'RAISE_COMPLAINT':
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-proj`}>Project *</Label>
            <Select
              value={draft.projectId}
              disabled={disabled}
              onValueChange={(v) => setField('projectId', v)}
            >
              <SelectTrigger id={`${uid}-proj`} className="w-full" aria-invalid={Boolean(errors['projectId'])}>
                <SelectValue placeholder="Which project is it about?" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                    {p.sublabel ? ` · ${p.sublabel}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError id={`${uid}-proj-err`} error={errors['projectId']} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-desc`}>What is the problem? *</Label>
            <Textarea
              id={`${uid}-desc`}
              rows={3}
              disabled={disabled}
              maxLength={2000}
              value={draft.description}
              onChange={(e) => setField('description', e.target.value)}
              aria-invalid={Boolean(errors['description'])}
            />
            <FieldError id={`${uid}-desc-err`} error={errors['description']} />
          </div>
        </div>
      );

    case 'CREATE_TODO':
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-tproj`}>Project *</Label>
              <Select
                value={draft.projectId}
                disabled={disabled}
                onValueChange={(v) => setField('projectId', v)}
              >
                <SelectTrigger id={`${uid}-tproj`} className="w-full" aria-invalid={Boolean(errors['projectId'])}>
                  <SelectValue placeholder="Choose a project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id={`${uid}-tproj-err`} error={errors['projectId']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-due`}>Due date</Label>
              <Input
                id={`${uid}-due`}
                type="date"
                disabled={disabled}
                value={draft.dueOn}
                onChange={(e) => setField('dueOn', e.target.value)}
              />
              <FieldError id={`${uid}-due-err`} error={errors['dueOn']} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-title`}>To-do title *</Label>
            <Input
              id={`${uid}-title`}
              disabled={disabled}
              maxLength={200}
              value={draft.title}
              onChange={(e) => setField('title', e.target.value)}
              aria-invalid={Boolean(errors['title'])}
            />
            <FieldError id={`${uid}-title-err`} error={errors['title']} />
          </div>

          {staff.length > 0 && (
            <div className="space-y-1.5">
              <Label>Assign to</Label>
              <div className="flex flex-wrap gap-1.5">
                {staff.slice(0, 14).map((person) => {
                  const active = draft.assigneeIds.includes(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      onClick={() =>
                        setField(
                          'assigneeIds',
                          active
                            ? draft.assigneeIds.filter((id) => id !== person.id)
                            : [...draft.assigneeIds, person.id],
                        )
                      }
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'bg-background hover:bg-secondary text-foreground',
                      )}
                    >
                      {active && <Check className="size-3" aria-hidden />}
                      {person.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-tnotes`}>Notes</Label>
            <Textarea
              id={`${uid}-tnotes`}
              rows={2}
              disabled={disabled}
              maxLength={5000}
              value={draft.notes}
              onChange={(e) => setField('notes', e.target.value)}
            />
          </div>
        </div>
      );

    case 'CREATE_CUSTOMER':
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-cname`}>Name *</Label>
              <Input
                id={`${uid}-cname`}
                disabled={disabled}
                maxLength={120}
                value={draft.name}
                onChange={(e) => setField('name', e.target.value)}
                aria-invalid={Boolean(errors['name'])}
              />
              <FieldError id={`${uid}-cname-err`} error={errors['name']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-ccity`}>City</Label>
              <Input
                id={`${uid}-ccity`}
                disabled={disabled}
                maxLength={120}
                value={draft.city}
                onChange={(e) => setField('city', e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-cphone`}>Phone *</Label>
            <PhoneInput
              id={`${uid}-cphone`}
              disabled={disabled}
              defaultDial={draft.phoneDial}
              value={draft.phone}
              onChange={(v) => setField('phone', v)}
              aria-invalid={Boolean(errors['phone'])}
            />
            <FieldError id={`${uid}-cphone-err`} error={errors['phone']} />
          </div>
        </div>
      );

    case 'CREATE_STOCK_ITEM':
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-sname`}>Item name *</Label>
              <Input
                id={`${uid}-sname`}
                disabled={disabled}
                maxLength={120}
                value={draft.name}
                onChange={(e) => setField('name', e.target.value)}
                aria-invalid={Boolean(errors['name'])}
              />
              <FieldError id={`${uid}-sname-err`} error={errors['name']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-sunit`}>Unit *</Label>
              <Select
                value={draft.unit}
                disabled={disabled}
                onValueChange={(v) => setField('unit', v as StockUnit)}
              >
                <SelectTrigger id={`${uid}-sunit`} className="w-full" aria-invalid={Boolean(errors['unit'])}>
                  <SelectValue placeholder="Choose unit" />
                </SelectTrigger>
                <SelectContent>
                  {STOCK_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id={`${uid}-sunit-err`} error={errors['unit']} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-scat`}>Category</Label>
              <Input
                id={`${uid}-scat`}
                disabled={disabled}
                maxLength={60}
                value={draft.category}
                onChange={(e) => setField('category', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-sopen`}>Opening qty</Label>
              <Input
                id={`${uid}-sopen`}
                inputMode="decimal"
                disabled={disabled}
                value={draft.openingQuantity}
                onChange={(e) => setField('openingQuantity', e.target.value)}
              />
              <FieldError id={`${uid}-sopen-err`} error={errors['openingQuantity']} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-smin`}>Min alert level</Label>
              <Input
                id={`${uid}-smin`}
                inputMode="decimal"
                disabled={disabled}
                value={draft.minLevel}
                onChange={(e) => setField('minLevel', e.target.value)}
              />
              <FieldError id={`${uid}-smin-err`} error={errors['minLevel']} />
            </div>
          </div>
        </div>
      );

    case 'CREATE_STAFF_DRAFT':
      return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-ename`}>Full name *</Label>
            <Input
              id={`${uid}-ename`}
              disabled={disabled}
              maxLength={120}
              value={draft.name}
              onChange={(e) => setField('name', e.target.value)}
              aria-invalid={Boolean(errors['name'])}
            />
            <FieldError id={`${uid}-ename-err`} error={errors['name']} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-ephone`}>Phone *</Label>
            <PhoneInput
              id={`${uid}-ephone`}
              disabled={disabled}
              defaultDial={draft.phoneDial}
              value={draft.phone}
              onChange={(v) => setField('phone', v)}
              aria-invalid={Boolean(errors['phone'])}
            />
            <FieldError id={`${uid}-ephone-err`} error={errors['phone']} />
          </div>
        </div>
      );
  }
}
