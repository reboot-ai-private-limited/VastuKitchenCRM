/** Pure rules for gate passes on the phone. No React Native imports, so they can be tested. */
import { gateKey } from '@vastu/contracts';
import type { CreateGatePassBodyDto, GateLineDto, PermissionRow } from '@vastu/contracts';

export interface GateAccess {
  /** May open gate passes at all. */
  view: boolean;
  /** May make a pass, mark it gone out or cancel it. */
  edit: boolean;
}

/**
 * From the person's row: the Admin always; Factory only for the team lead (the staff of the team
 * do not handle passes); everyone else by the Gate pass section. The API checks the same.
 */
export function gateAccess(
  user: { role: string; isLead?: boolean | undefined } | null | undefined,
  perms: PermissionRow | undefined,
): GateAccess {
  if (!user || user.role === 'CUSTOMER') return { view: false, edit: false };
  if (user.role === 'ADMIN') return { view: true, edit: true };
  if (user.role === 'FACTORY' && !user.isLead) return { view: false, edit: false };
  const level = perms?.gatePass.level ?? 'NONE';
  return { view: level !== 'NONE', edit: level === 'EDIT' };
}

export interface ExtraItem {
  label: string;
  quantity: string;
}

export interface PassForm {
  /** Quantity typed per BOQ product (variant id). */
  now: Record<string, string>;
  others: ExtraItem[];
  carrierName: string;
  carrierPhone: string;
  vehicleNo: string;
  siteAddress: string;
  note: string;
}

export type PassParsed = { ok: true; body: CreateGatePassBodyDto } | { ok: false; problem: string | null };

const num = (t: string | undefined) => {
  const n = Number((t ?? '').trim());
  return t && t.trim() !== '' && Number.isFinite(n) ? n : 0;
};

/** The form as the server wants it, or why it cannot be sent yet (null: just not filled in). */
export function parsePass(lines: readonly GateLineDto[], f: PassForm): PassParsed {
  const items: CreateGatePassBodyDto['items'] = [];
  for (const l of lines.filter((x) => x.left > 0)) {
    const quantity = num(f.now[gateKey(l)]);
    if (quantity <= 0) continue;
    if (quantity > l.left) return { ok: false, problem: `Only ${l.left} of ${l.label} left.` };
    items.push({ variantId: l.variantId, ...(l.cutLength ? { cutLength: l.cutLength } : {}), ...(l.cutWidth ? { cutWidth: l.cutWidth } : {}), quantity });
  }
  for (const o of f.others) {
    const quantity = num(o.quantity);
    if (o.label.trim() && quantity > 0) items.push({ label: o.label.trim(), quantity });
  }
  if (items.length === 0) return { ok: false, problem: null };
  if (!f.carrierName.trim()) return { ok: false, problem: null };
  const opt = (k: 'carrierPhone' | 'vehicleNo' | 'siteAddress' | 'note') =>
    f[k].trim() ? { [k]: f[k].trim() } : {};
  return {
    ok: true,
    body: {
      items,
      carrierName: f.carrierName.trim(),
      ...opt('carrierPhone'),
      ...opt('vehicleNo'),
      ...opt('siteAddress'),
      ...opt('note'),
    },
  };
}

/** "All that is left" for every product with something left. */
export const allLeft = (lines: readonly GateLineDto[]): Record<string, string> =>
  Object.fromEntries(lines.filter((l) => l.left > 0).map((l) => [gateKey(l), String(l.left)]));
