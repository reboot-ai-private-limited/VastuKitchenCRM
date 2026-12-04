'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PreviousJobDto, UpdateEmployeeProfileBodyDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { Field, type StepProps } from './field';
import { ErrorBanner, FormSection, StepFooter, useProfileSave } from './step-kit';

type Profile = Record<string, unknown>;

/** Step 2 (prototype 4.2.2): education and earlier jobs. All optional. */
export function StepEducation(props: StepProps) {
  const profile = useEmployeeProfile(props.userId);
  if (profile.isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;
  return <EducationForm key={profile.data?.updatedAt ?? 'new'} initial={(profile.data as Profile | undefined) ?? {}} {...props} />;
}

interface JobRow {
  employer: string;
  role: string;
  years: string;
}

function EducationForm({ initial, userId, next, back }: StepProps & { initial: Profile }) {
  const { save, busy, errors, banner, setBanner } = useProfileSave(userId);
  const text = (k: string) => String(initial[k] ?? '');
  const [qualification, setQualification] = useState(text('qualification'));
  const [course, setCourse] = useState(text('course'));
  const [year, setYear] = useState(text('passingYear'));
  const [skills, setSkills] = useState(text('skills'));
  const [jobs, setJobs] = useState<JobRow[]>(() =>
    ((initial['previousJobs'] as PreviousJobDto[] | undefined) ?? []).map((j) => ({ employer: j.employer, role: j.role ?? '', years: j.years === null ? '' : String(j.years) })),
  );
  const setJob = (i: number, patch: Partial<JobRow>) => setJobs((rows) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  async function persist(): Promise<boolean> {
    const filled = jobs.filter((j) => j.employer.trim() || j.role.trim() || j.years.trim());
    if (filled.some((j) => !j.employer.trim())) {
      setBanner('Each earlier job needs a company name.');
      return false;
    }
    if (filled.some((j) => j.years.trim() && !(Number(j.years) >= 0))) {
      setBanner('Years should be a number, like 2.5.');
      return false;
    }
    const body: UpdateEmployeeProfileBodyDto = {
      qualification: qualification.trim() || null,
      course: course.trim() || null,
      passingYear: year.trim() ? Number(year) : null,
      skills: skills.trim() || null,
      previousJobs: filled.map((j) => ({ employer: j.employer.trim(), role: j.role.trim(), years: j.years.trim() ? Number(j.years) : null })),
    };
    return save(body);
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void persist().then((ok) => {
          if (ok) {
            toast.success('Saved');
            next();
          }
        });
      }}
    >
      <ErrorBanner text={banner} />
      <FormSection title="Education">
        <Field id="ed-qualification" label="Highest qualification" error={errors['qualification']}>
          <Input id="ed-qualification" value={qualification} onChange={(e) => setQualification(e.target.value)} />
        </Field>
        <Field id="ed-course" label="Course / degree" error={errors['course']}>
          <Input id="ed-course" value={course} onChange={(e) => setCourse(e.target.value)} />
        </Field>
        <Field id="ed-year" label="Passing year" error={errors['passingYear']}>
          <Input id="ed-year" inputMode="numeric" maxLength={4} placeholder="e.g. 2019" value={year} onChange={(e) => setYear(e.target.value)} />
        </Field>
      </FormSection>

      <FormSection title="Earlier jobs" note="most recent first" cols={1}>
        {jobs.length === 0 && <p className="text-muted-foreground text-sm">No earlier job added. First job? Leave it empty.</p>}
        {jobs.map((j, i) => (
          <div key={i} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_7rem_auto]">
            <Field id={`ed-emp-${i}`} label="Previous company" error={errors[`previousJobs.${i}.employer`]}>
              <Input id={`ed-emp-${i}`} value={j.employer} onChange={(e) => setJob(i, { employer: e.target.value })} />
            </Field>
            <Field id={`ed-role-${i}`} label="Previous role">
              <Input id={`ed-role-${i}`} value={j.role} onChange={(e) => setJob(i, { role: e.target.value })} />
            </Field>
            <Field id={`ed-years-${i}`} label="Experience (years)">
              <Input id={`ed-years-${i}`} inputMode="decimal" placeholder="2.5" value={j.years} onChange={(e) => setJob(i, { years: e.target.value })} />
            </Field>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove earlier job ${i + 1}`} onClick={() => setJobs((rows) => rows.filter((_, n) => n !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setJobs((rows) => [...rows, { employer: '', role: '', years: '' }])}>
            <Plus /> Add an earlier job
          </Button>
          {jobs.some((j) => j.years.trim()) && (
            <span className="text-muted-foreground ml-3 text-xs">
              Total experience: {Math.round(jobs.reduce((n, j) => n + (Number(j.years) || 0), 0) * 10) / 10} years
            </span>
          )}
        </div>
      </FormSection>

      <FormSection title="Skills" cols={1}>
        <Field id="ed-skills" label="Skills / notes" error={errors['skills']}>
          <Textarea id="ed-skills" rows={3} value={skills} onChange={(e) => setSkills(e.target.value)} />
        </Field>
      </FormSection>

      <StepFooter
        busy={busy}
        back={back}
        onSaveDraft={() =>
          void persist().then((ok) => {
            if (ok) toast.success('Draft saved');
          })
        }
      />
    </form>
  );
}
