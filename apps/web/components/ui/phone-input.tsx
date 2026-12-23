'use client';

import { PHONE_COUNTRIES, joinPhone, splitPhone, type PhoneDialCode } from '@vastu/contracts';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface PhoneInputProps {
  id?: string;
  value: string;
  defaultDial?: PhoneDialCode;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

/** Country-code picker (the Countries list) + local mobile digits. */
export function PhoneInput({
  id,
  value,
  defaultDial,
  onChange,
  disabled,
  autoFocus,
  autoComplete = 'off',
  className,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: PhoneInputProps) {
  const parsed = splitPhone(value);
  const [pickedDial, setPickedDial] = useState<PhoneDialCode>(
    value.trim() ? parsed.dial : (defaultDial ?? parsed.dial),
  );
  const dial = value.trim() ? parsed.dial : pickedDial;
  const setDial = setPickedDial;

  const country = PHONE_COUNTRIES.find((c) => c.dial === dial) ?? PHONE_COUNTRIES[0]!;
  const local = value.trim() ? parsed.local : '';

  function handleDialChange(nextDial: PhoneDialCode) {
    const nextCountry = PHONE_COUNTRIES.find((c) => c.dial === nextDial) ?? PHONE_COUNTRIES[0]!;
    setDial(nextDial);
    const trimmed = local.slice(0, nextCountry.digits);
    onChange(joinPhone(nextDial, trimmed));
  }

  function handleLocalChange(raw: string) {
    const trimmed = raw.trim();
    if (PHONE_COUNTRIES.some((c) => trimmed.startsWith(c.dial))) {
      const next = splitPhone(trimmed);
      setDial(next.dial);
      onChange(joinPhone(next.dial, next.local));
      return;
    }
    const digits = raw.replace(/\D/g, '').slice(0, country.digits);
    onChange(joinPhone(dial, digits));
  }

  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      <Select
        value={dial}
        onValueChange={(v) => handleDialChange(v as PhoneDialCode)}
        disabled={disabled}
      >
        <SelectTrigger className="w-[6.5rem] shrink-0 tabular" aria-label="Country code">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PHONE_COUNTRIES.filter((c) => !c.archived || c.dial === dial).map((c) => (
            <SelectItem key={c.code} value={c.dial}>
              {c.code} {c.dial}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        id={id}
        inputMode="tel"
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        disabled={disabled}
        maxLength={country.digits + 6}
        placeholder={country.placeholder}
        value={local}
        onChange={(e) => handleLocalChange(e.target.value)}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className="tabular min-w-36 flex-1"
      />
    </div>
  );
}
