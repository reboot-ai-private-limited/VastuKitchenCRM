'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { roleLabel, STAFF_ROLES } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
import { NotFoundView } from '@/components/common/not-found-view';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useCreateLetter, useDeleteLetter, useIssueLetter, useLetters, useLetterTemplates } from '@/lib/api/hr-letters';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { useSettings } from '@/lib/api/settings';
import { businessDate, formatDate } from '@/lib/format';
import { fillLetter } from '@/lib/hr-letters';
import { Panel } from '../ui/primitives';

const select = 'bg-background h-9 w-full rounded-md border px-2 text-sm';
const crumb = (label: string) => (
  <p className="text-muted-foreground mb-3 text-xs print:hidden">
    <Link href="/hr/documents" className="text-primary">
      HR Documents
    </Link>{' '}
    › {label}
  </p>
);

/** The letter on paper: company, wording, signatory. Shown only when printing. */
function Paper({ company, text }: { company: string; text: string }) {
  return (
    <article className="print-sheet bg-card hidden rounded-xl border p-8 text-sm leading-relaxed whitespace-pre-wrap print:block">
      <p className="mb-6 border-b pb-3 text-lg font-semibold">{company}</p>
      {text}
      <p className="mt-12">Authorised signatory</p>
    </article>
  );
}

/** `/hr/documents/new` (prototype 10.1): template, employee and effective date; then the wording. */
export function GenerateLetter() {
  const router = useRouter();
  const reg = useEmployeeRegister();
  const templates = useLetterTemplates();
  const settings = useSettings();
  const create = useCreateLetter();
  const [userId, setUserId] = useState(useSearchParams().get('employee') ?? '');
  const [templateId, setTemplateId] = useState('');
  const [date, setDate] = useState(businessDate());
  const [newRole, setNewRole] = useState('');
  const [gross, setGross] = useState('');
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const person = reg.data?.rows.find((r) => r.userId === userId);
  const active = (templates.data ?? []).filter((t) => t.active);
  const template = active.find((t) => t.id === templateId);
  const company = settings.data?.find((s) => s.key === 'company.name')?.value;
  const companyName = typeof company === 'string' ? company : '';
  const key = `${userId}:${templateId}:${date}:${newRole}:${gross}`;
  const fillText = (): string => {
    if (!template) return '';
    if (edited[key] !== undefined) return edited[key];
    const d = (v: string | null | undefined) => (v ? formatDate(v) : null);
    return fillLetter(template.body, {
      employee_name: person?.name,
      employee_code: person?.employeeCode,
      role: person?.designation,
      department: person?.department,
      company: companyName,
      joining_date: d(person?.joiningDate),
      confirmation_date: d(person?.confirmedOn),
      last_working_day: d(person?.lastWorkingDay),
      effective_date: d(date),
      reporting_manager: person?.reportingManager,
      new_role: newRole,
      new_monthly_gross: gross.trim() ? `₹${gross.trim()}` : null,
    });
  };
  const text = fillText();

  function save(issue: boolean) {
    if (!person || !template) return;
    setError(null);
    create.mutate(
      { templateId: template.id, userId: person.userId, effectiveDate: date, text, issue },
      {
        onSuccess: (l) => {
          toast.success(issue ? 'Letter issued' : 'Saved as a draft');
          router.push(`/hr/documents/${l.id}`);
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : 'Something went wrong.'),
      },
    );
  }

  const needs = template?.body ?? '';
  return (
    <PageBody>
      <div>
        {crumb('Generate HR letter')}
        <PageHeader title="Generate HR letter" description="Select a template, employee and effective date." />
      </div>
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel className="space-y-3 p-4 print:hidden">
          <div className="space-y-1.5">
            <Label htmlFor="gl-template">Template</Label>
            <select id="gl-template" className={select} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Choose…</option>
              {active.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gl-person">Employee</Label>
            <select id="gl-person" className={select} value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Choose…</option>
              {reg.data?.rows.map((r) => (
                <option key={r.userId} value={r.userId}>{r.employeeCode ? `${r.employeeCode} · ` : ''}{r.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gl-date">Effective date</Label>
            <Input id="gl-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          {(needs.includes('{{new_role}}') || needs.includes('{{new_designation}}')) && (
            <div className="space-y-1.5">
              <Label htmlFor="gl-role">New role</Label>
              <select id="gl-role" className={select} value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                <option value="">Choose…</option>
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={roleLabel(r)}>{roleLabel(r)}</option>
                ))}
              </select>
            </div>
          )}
          {needs.includes('{{new_monthly_gross}}') && (
            <div className="space-y-1.5">
              <Label htmlFor="gl-gross">New monthly gross (₹)</Label>
              <Input id="gl-gross" inputMode="numeric" value={gross} onChange={(e) => setGross(e.target.value)} />
            </div>
          )}
          <p className="text-muted-foreground text-xs">Blanks (________) are details not in the HR profile; fill them in the text. Changing the choices above rewrites the text.</p>
        </Panel>
        {person && template ? (
          <div className="space-y-3">
            <Textarea aria-label="Letter text" rows={16} className="print:hidden" value={text} onChange={(e) => setEdited((m) => ({ ...m, [key]: e.target.value }))} />
            {error && <p role="alert" className="text-danger text-sm">{error}</p>}
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button variant="outline" disabled={create.isPending} onClick={() => save(false)}>Save as draft</Button>
              <Button disabled={create.isPending} onClick={() => save(true)}>Issue letter</Button>
              <span className="text-muted-foreground self-center text-xs">An issued letter cannot be changed. Issue a new one instead.</span>
            </div>
            <Paper company={companyName} text={text} />
          </div>
        ) : (
          <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm print:hidden">Choose a template and an employee to see the letter.</p>
        )}
      </div>
    </PageBody>
  );
}

/** `/hr/documents/[id]`: one saved letter; print it, issue a draft, or throw a draft away. */
export function LetterPage({ id }: { id: string }) {
  const router = useRouter();
  const q = useLetters();
  const settings = useSettings();
  const issue = useIssueLetter();
  const del = useDeleteLetter();
  const letter = q.data?.find((l) => l.id === id);
  const company = settings.data?.find((s) => s.key === 'company.name')?.value;

  if (q.isPending) return <Skeleton className="mx-auto h-[480px] max-w-[794px] rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!letter) return <NotFoundView />;
  const fail = (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Something went wrong.');
  return (
    <PageBody>
      <div className="mx-auto w-full max-w-[794px]">
        {crumb(letter.templateName)}
        <PageHeader
          title={letter.templateName}
          description={`${letter.employeeCode ? `${letter.employeeCode} · ` : ''}${letter.employeeName} · effective ${formatDate(letter.effectiveDate)} · ${letter.status === 'ISSUED' ? 'Issued' : 'Draft'}`}
          actions={
            <div className="flex gap-2 print:hidden">
              {letter.status === 'DRAFT' && (
                <>
                  <Button variant="ghost" className="text-danger" disabled={del.isPending} onClick={() => del.mutate(letter.id, { onSuccess: () => router.push('/hr/documents'), onError: fail })}>
                    Delete draft
                  </Button>
                  <Button disabled={issue.isPending} onClick={() => issue.mutate(letter.id, { onSuccess: () => toast.success('Letter issued'), onError: fail })}>
                    Issue letter
                  </Button>
                </>
              )}
              <Button variant="outline" onClick={() => window.print()}>
                <Printer /> Print or save as PDF
              </Button>
            </div>
          }
        />
        <Link href="/hr/documents" className="text-muted-foreground hover:text-foreground mt-2 inline-flex items-center gap-1 text-xs print:hidden">
          <ArrowLeft className="size-3.5" aria-hidden /> All letters
        </Link>
        <article className="print-sheet bg-card shadow-card mt-3 rounded-xl border p-8 text-sm leading-relaxed whitespace-pre-wrap">
          <p className="mb-6 border-b pb-3 text-lg font-semibold">{typeof company === 'string' ? company : ''}</p>
          {letter.text}
          <p className="mt-12">Authorised signatory</p>
          <p className="text-muted-foreground mt-1 text-xs">{typeof company === 'string' ? company : ''}</p>
        </article>
      </div>
    </PageBody>
  );
}
