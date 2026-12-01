import { StructureError } from './structure.js';
import type { ComponentCalc, ComponentDef } from './types.js';

/**
 * A person's own rules: each override replaces one component's calculation, by code. An
 * override for a code the template no longer has is an error, so it is never silently dropped.
 */
export function applyOverrides(components: ComponentDef[], overrides: Readonly<Record<string, ComponentCalc>>): ComponentDef[] {
  const codes = new Set(components.map((c) => c.code));
  for (const code of Object.keys(overrides))
    if (!codes.has(code)) throw new StructureError(`The personal rule for ${code} no longer matches a component of the template`);
  return components.map((c) => (overrides[c.code] ? { ...c, calc: overrides[c.code]! } : c));
}
