'use client';

import { Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { useSettings } from '@/lib/api/settings';
import { formatDate } from '@/lib/format';
import { fillLetter, LETTERS, type LetterId } from '@/lib/hr-letters';

/** HR Documents: pick a person and a letter, adjust the wording, print or save as PDF. */
export function LettersView() {
  const reg = useEmployeeRegister();
  const settings = useSettings();
  const [userId, setUserId] = useState('');
  const [letter, setLetter] = useState<LetterId>('offer');
  const [edited, setEdited] = useState<Record<string, string>>({});
  const person = reg.data?.rows.find((r) => r.userId === userId);
  const company = settings.data?.find((s) => s.key === 'company.name')?.value;
  const template = LETTERS.find((l) => l.id === letter)!;
  const key = `${userId}:${letter}`;
  const text = useMemo(() => {
    if (edited[key] !== undefined) return edited[key];
    const d = (v: string | null | undefined) => (v ? formatDate(v) : null);
    return fillLetter(template.body, {
      name: person?.name,
      designation: person?.designation,
      company: typeof company === 'string' ? company : null,
      joining: d(person?.joiningDate),
      code: person?.employeeCode,
      manager: person?.reportingManager,
      confirmed: d(person?.confirmedOn),
      lastDay: d(person?.lastWorkingDay),
    });
  }, [edited, key, template, person, company]);

  return (
    <PageBody>
      <PageHeader
        title="HR documents"
        description="Letters made from templates with the person's details filled in. Edit the wording, then print or save as PDF."
        actions={
          <Button disabled={!person} onClick={() => window.print()}>
            <Printer /> Print
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr] print:block">
        <div className="space-y-3 print:hidden">
          <div className="space-y-1.5">
            <Label htmlFor="letter-person">Person</Label>
            <select id="letter-person" className="bg-background h-9 w-full rounded-md border px-2 text-sm" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Choose…</option>
              {reg.data?.rows.map((r) => (
                <option key={r.userId} value={r.userId}>{r.name}{r.employeeCode ? ` (${r.employeeCode})` : ''}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="letter-kind">Letter</Label>
            <select id="letter-kind" className="bg-background h-9 w-full rounded-md border px-2 text-sm" value={letter} onChange={(e) => setLetter(e.target.value as LetterId)}>
              {LETTERS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </div>
          <p className="text-muted-foreground text-xs">Blanks (________) are details not in the HR profile yet; fill them in the text.</p>
        </div>
        {person ? (
          <div className="space-y-3">
            <Textarea aria-label="Letter text" rows={14} className="print:hidden" value={text} onChange={(e) => setEdited((m) => ({ ...m, [key]: e.target.value }))} />
            <article className="bg-card hidden rounded-xl border p-8 text-sm leading-relaxed whitespace-pre-wrap print:block print:border-0">
              <p className="mb-6 font-semibold">{typeof company === 'string' ? company : ''}</p>
              {text}
              <p className="mt-12">Authorised signatory</p>
            </article>
          </div>
        ) : (
          <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">Choose a person to see the letter.</p>
        )}
      </div>
    </PageBody>
  );
}
