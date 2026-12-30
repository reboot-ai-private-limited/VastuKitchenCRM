'use client';

import {
  SECTIONS,
  SECTION_META,
  STAFF_ROLES,
  type PermissionMatrix,
  type StaffRole,
} from '@vastu/contracts';
import { ROLE_LABEL } from '@/lib/hr';

/** What each team is there to do. What they can open comes from the live grid, so it stays true. */
const JOB: Record<StaffRole, string> = {
  ADMIN: 'Everything',
  HR: 'Staff, leave, salary',
  SALES: 'Win the lead, hand over at the end',
  DESIGNER: 'Design and get it approved',
  TECHNICIAN: 'Fix complaints on site',
  OFFICE: 'Buy material and receive it',
  ESTIMATION: 'Estimate and final BOQ',
  MEASUREMENT: 'Measurements',
  PRODUCTION: 'Cut list, hardware, appliance and stone lists',
  WORKER: 'HR-managed worker without CRM access',
  FACTORY: 'Factory steps, internal moves, gate pass',
  DISPATCH: 'Deliver to site',
  ACCOUNTS: 'Clear payment',
  INSTALLATION: 'Fit on site',
  PROJECT_ENGINEER: 'Project planning and project work',
  INVENTORY_MANAGER: 'Inventory, warehouse and goods movement',
};

/** Development only: who does what, next to what the grid lets them open. */
export function RoleGuide({ matrix }: { matrix: PermissionMatrix }) {
  return (
    <details className="border-t">
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">
        Role guide <span className="text-muted-foreground font-normal">(development only)</span>
      </summary>
      <div className="overflow-x-auto px-4 pb-4">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground text-left text-xs">
            <tr className="border-b">
              <th className="py-1 pr-3 font-medium">Team</th>
              <th className="py-1 pr-3 font-medium">Job</th>
              <th className="py-1 font-medium">Can open (* = can only view)</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {STAFF_ROLES.map((role) => (
              <tr key={role} className="align-top">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium whitespace-nowrap">
                  {ROLE_LABEL[role]}
                </th>
                <td className="py-1.5 pr-3">{JOB[role]}</td>
                <td className="text-muted-foreground py-1.5">
                  {role === 'ADMIN'
                    ? 'Everything'
                    : SECTIONS.filter((s) => matrix[role][s].level !== 'NONE')
                        .map(
                          (s) =>
                            SECTION_META[s].label + (matrix[role][s].level === 'VIEW' ? '*' : ''),
                        )
                        .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
