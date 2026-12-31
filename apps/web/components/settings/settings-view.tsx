'use client';

import { Save } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { useAuth } from '@/lib/auth';
import { PermissionsGrid } from './permissions-grid';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useResetSetting, useSaveSettings, useSettings } from '@/lib/api/settings';
import {
  changedValues,
  currentFieldValue,
  settingsSections,
  settingErrorsFromApi,
  validateDraft,
  type Draft,
} from '@/lib/settings';
import { SettingField } from './setting-field';
import { TodoMasterEditor } from './todo-master-editor';
import { CountriesEditor } from './countries-editor';
import { DailyReportPanel } from './daily-report-panel';
import { ProductTypesEditor } from './product-types-editor';
import { ProjectTypesEditor } from './project-types-editor';
import { BrochureMasterEditor } from './brochure-master';
import { PriceListsEditor } from './price-lists-editor';
import { cn } from '@/lib/utils';

const PERMISSIONS = 'permissions';
const PRODUCT_TYPES = 'product-types';
const COUNTRIES = 'countries';
const PROJECT_TYPES = 'project-types';
const PRICE_LISTS = 'price-lists';

/** A copy of `obj` without `key`. */
function without<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

/** Scroll to the first field with a problem and put the cursor there. */
function focusField(key: string) {
  const el = document.getElementById(`setting-${key}`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.focus({ preventScroll: true });
}

export function SettingsView() {
  const { user } = useAuth();
  // The matrix is the Admin's alone, even if Settings is opened up to others.
  const isAdmin = user?.role === 'ADMIN';
  const q = useSettings();
  const save = useSaveSettings();
  const reset = useResetSetting();
  const router = useRouter();
  const search = useSearchParams();
  const [draft, setDraft] = useState<Draft>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [resetting, setResetting] = useState<string | null>(null);
  const list = useMemo(() => q.data ?? [], [q.data]);

  const sections = useMemo(() => settingsSections(list), [list]);
  const nav = [
    ...sections.map((x) => ({ id: x.id, label: x.label })),
    ...(isAdmin
      ? [
          { id: PRODUCT_TYPES, label: 'Product types' },
          { id: COUNTRIES, label: 'Countries' },
          { id: PROJECT_TYPES, label: 'Project types' },
          { id: 'brochure-master', label: 'Brochure Master' },
          { id: PRICE_LISTS, label: 'Cubicle price lists' },
          { id: PERMISSIONS, label: 'Roles and permissions' },
        ]
      : []),
  ];
  const asked = search.get('section');
  const current = nav.find((n) => n.id === asked)?.id ?? nav[0]?.id ?? '';
  const go = (id: string) => router.replace(`/settings?section=${id}`, { scroll: false });
  const section = sections.find((x) => x.id === current);
  const hasTabs = isAdmin && current === 'production';
  const masterTab = hasTabs && search.get('tab') === 'master';

  /** Show the section holding a setting, then put the cursor in it (the page shows one at a time). */
  const reveal = (key: string) => {
    const id = sections.find((x) => x.items.some((i) => i.key === key))?.id;
    if (id && id !== current) go(id);
    setTimeout(() => focusField(key), 60);
  };

  const changes = useMemo(() => changedValues(list, draft), [list, draft]);
  const clientErrors = useMemo(() => validateDraft(list, draft), [list, draft]);
  const errors = { ...serverErrors, ...clientErrors };
  const dirty = Object.keys(changes).length > 0;
  const blocked = Object.keys(clientErrors).length > 0;

  // Unsaved edits are the one thing a settings page must not lose silently.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (key: string, value: string | boolean) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setServerErrors((e) => without(e, key));
    setBanner(null);
  };

  function submit() {
    setBanner(null);
    const first = Object.keys(clientErrors)[0];
    if (first) return reveal(first);
    save.mutate(changes, {
      onSuccess: () => {
        setDraft({});
        setServerErrors({});
        toast.success('Settings saved');
      },
      onError: (e) => {
        const byKey = e instanceof ApiError ? settingErrorsFromApi(e.fieldErrors) : {};
        setServerErrors(byKey);
        const key = Object.keys(byKey)[0];
        if (key) {
          setBanner('Nothing was saved. Fix the marked setting and save again.');
          // Wait a frame so the error message is in the DOM before we scroll to it.
          reveal(key);
        } else
          setBanner(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      },
    });
  }

  function resetOne(key: string) {
    setResetting(key);
    reset.mutate(key, {
      onSuccess: () => {
        setDraft((d) => without(d, key));
        setServerErrors((e) => without(e, key));
        toast.success('Back to the default');
      },
      onError: (e) =>
        toast.error(e instanceof ApiError ? e.message : 'Couldn’t reset that setting.'),
      onSettled: () => setResetting(null),
    });
  }

  return (
    <PageBody>
      <PageHeader
        title="Settings"
        description="Changes apply straight away. Everything saves together or not at all."
        actions={
          <>
            {user?.role === 'ADMIN' && (
              <Button variant="outline" asChild>
                <Link href="/audit-log">Audit log</Link>
              </Button>
            )}
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft({});
                  setServerErrors({});
                  setBanner(null);
                }}
                disabled={save.isPending}
              >
                Discard
              </Button>
            )}
            <Button onClick={submit} disabled={!dirty || save.isPending || blocked}>
              <Save />{' '}
              {save.isPending
                ? 'Saving…'
                : dirty
                  ? `Save ${Object.keys(changes).length} ${Object.keys(changes).length === 1 ? 'change' : 'changes'}`
                  : 'Save'}
            </Button>
          </>
        }
      />

      {banner && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {banner}
        </p>
      )}

      {q.isPending ? (
        <div className="space-y-4" aria-hidden>
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      ) : q.isError ? (
        <div className="bg-card shadow-card rounded-xl border">
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </div>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-[13rem_minmax(0,1fr)]">
          <nav
            aria-label="Settings"
            className="flex gap-1 overflow-x-auto md:sticky md:top-4 md:flex-col"
          >
            {nav.map((n) => {
              // A dot on a section that holds unsaved edits, since only one is shown at a time.
              const unsaved = sections
                .find((x) => x.id === n.id)
                ?.items.some((i) => i.key in changes);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => go(n.id)}
                  aria-current={n.id === current ? 'page' : undefined}
                  className={cn(
                    'flex shrink-0 items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors',
                    n.id === current
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                  )}
                >
                  {n.label}
                  {unsaved && (
                    <span className="bg-warning size-2 rounded-full" aria-label="Unsaved changes" />
                  )}
                </button>
              );
            })}
          </nav>
          <div className="min-w-0">
            {hasTabs && (
              <div role="tablist" aria-label="Production" className="mb-4 flex gap-4 border-b">
                {[
                  { id: 'settings', label: 'Settings' },
                  { id: 'master', label: 'Production to-do' },
                ].map((t) => {
                  const on = (t.id === 'master') === masterTab;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() =>
                        router.replace(`/settings?section=production&tab=${t.id}`, { scroll: false })
                      }
                      className={cn(
                        '-mb-px border-b-2 px-1 pb-2 text-sm font-medium',
                        on
                          ? 'border-primary text-foreground'
                          : 'text-muted-foreground border-transparent',
                      )}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}
            {masterTab ? null : current === PRODUCT_TYPES && isAdmin ? (
              <ProductTypesEditor />
            ) : current === COUNTRIES && isAdmin ? (
              <CountriesEditor />
            ) : current === PROJECT_TYPES && isAdmin ? (
              <ProjectTypesEditor />
            ) : current === 'brochure-master' && isAdmin ? (
              <BrochureMasterEditor />
            ) : current === PRICE_LISTS && isAdmin ? (
              <PriceListsEditor />
            ) : current === PERMISSIONS && isAdmin ? (
              <PermissionsGrid />
            ) : (
              section && (
                <section
                  aria-labelledby={`group-${section.id}`}
                  className="bg-card shadow-card overflow-hidden rounded-xl border"
                >
                  <h2
                    id={`group-${section.id}`}
                    className="bg-muted/70 border-b px-4 py-2.5 text-sm font-semibold"
                  >
                    {section.label}
                  </h2>
                  <div className="divide-y">
                    {section.items.map((s) => (
                      <SettingField
                        key={s.key}
                        setting={s}
                        value={currentFieldValue(s, draft)}
                        error={errors[s.key]}
                        edited={s.key in changes}
                        resetting={resetting === s.key}
                        onChange={(v) => edit(s.key, v)}
                        onReset={() => resetOne(s.key)}
                      />
                    ))}
                  </div>
                </section>
              )
            )}
            {/* Locked means the reader is not a Super admin, who alone may see the message. */}
            {current === 'reports' && section && !section.items[0]?.locked && <DailyReportPanel />}
            {/* Stays mounted so switching sections does not drop unsaved edits. */}
            {isAdmin && (
              <div hidden={!masterTab}>
                <TodoMasterEditor />
              </div>
            )}
          </div>
        </div>
      )}
    </PageBody>
  );
}
