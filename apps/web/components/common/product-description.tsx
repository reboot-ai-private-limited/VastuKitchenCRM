import { Textarea } from '@/components/ui/textarea';

export function ProductDescription({
  index,
  value,
  disabled,
  onChange,
}: {
  index: number;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="mt-2 block text-xs font-medium">
      Product description <span className="text-muted-foreground font-normal">(optional)</span>
      <Textarea
        aria-label={`Product description (optional) for item ${index + 1}`}
        placeholder="Add specifications, finish or other details…"
        className="mt-1 min-h-24 resize-y border-foreground/25 bg-background text-sm font-normal leading-5 whitespace-pre-wrap"
        rows={3}
        maxLength={1000}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
