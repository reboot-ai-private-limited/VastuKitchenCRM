'use client';

import { PHONE_COUNTRIES } from '@vastu/contracts';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** The dial code a country's numbers start with. */
export const dialFor = (code: string) => PHONE_COUNTRIES.find((c) => c.code === code)?.dial;

export const countryName = (code: string) =>
  PHONE_COUNTRIES.find((c) => c.code === code)?.name ?? code;

export function CountrySelect({
  id,
  value,
  onChange,
  disabled,
}: {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PHONE_COUNTRIES.filter((c) => !c.archived || c.code === value).map((c) => (
          <SelectItem key={c.code} value={c.code}>
            {c.name} ({c.dial})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
