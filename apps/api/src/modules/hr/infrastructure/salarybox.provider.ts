import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessDate.js';
import type { BiometricProviderPort, EnrolOutcome, ProviderDevice, ProviderPunch } from '../domain/ports.js';

/** SalaryBox wants an explicit offset and no fraction of a second. */
const stamp = (at: Date) => at.toISOString().replace(/\.\d{3}Z$/, '+00:00');

/**
 * SalaryBox Customer API (https://docs.salarybox.in). The key acts as the Admin who made it, so it
 * stays on the server. Devices are added and removed in the SalaryBox app, not here.
 */
export class SalaryBoxProvider implements BiometricProviderPort {
  readonly name = 'SALARYBOX' as const;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  configured(): boolean {
    return !!this.apiKey;
  }

  private async call<T>(method: 'GET' | 'POST' | 'PUT', path: string, query: Record<string, string | number> = {}, body?: unknown): Promise<T> {
    if (!this.apiKey) throw AppError.unavailable('The biometric service is not connected yet. Add the SalaryBox API key on the server.');
    const url = new URL(`${this.baseUrl.replace(/\/$/, '')}${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers: {
          Authorization: `Api-Key ${this.apiKey}`,
          'Client-Platform': 'vastu-hr',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw AppError.unavailable('Could not reach SalaryBox. Try again in a moment.');
    }
    const json = (await res.json().catch(() => ({}))) as { message?: string } & Record<string, unknown>;
    if (res.status === 401) throw AppError.unavailable('SalaryBox did not accept the API key.');
    if (res.status === 403) throw AppError.unavailable(json.message ?? 'SalaryBox says there is no active plan.');
    if (!res.ok) throw AppError.badRequest(json.message ?? `SalaryBox refused the request (${res.status}).`);
    return json as T;
  }

  /** Every page of a list endpoint. */
  private async pages<T>(path: string, query: Record<string, string | number> = {}): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page < 200; page++) {
      const r = await this.call<{ data: T[]; next: string | null }>('GET', path, { ...query, page, page_size: 500 });
      out.push(...r.data);
      if (!r.next) break;
    }
    return out;
  }

  async listDevices(): Promise<ProviderDevice[]> {
    const rows = await this.pages<{ serial_number: string; device_name: string | null; model_name: string | null; last_active: string | null }>(
      '/attendance/biometric/device',
    );
    return rows.map((d) => ({
      serial: d.serial_number,
      name: d.device_name,
      model: d.model_name,
      lastActive: d.last_active ? new Date(d.last_active) : null,
    }));
  }

  async listStaff() {
    const rows = await this.pages<{ salarybox_id: string; name: string; phone_number: string | null }>('/staff/');
    return rows.map((r) => ({
      providerStaffId: r.salarybox_id,
      name: r.name,
      phoneLast4: r.phone_number ? r.phone_number.slice(-4) : null,
    }));
  }

  async listDeviceStaff(serial: string) {
    const rows = await this.pages<{ salarybox_id: string; name: string; biometric_employee_id: string }>(
      '/attendance/biometric/staff',
      { serial_number: serial },
    );
    return rows.map((r) => ({ providerStaffId: r.salarybox_id, name: r.name, biometricId: r.biometric_employee_id }));
  }

  async ensureStaff(person: { name: string; phone: string; employeeCode: string | null }): Promise<string> {
    const digits = person.phone.replace(/\D/g, '').slice(-10);
    // The directory masks all but the last four digits, so match on those and then on the name.
    const found = await this.pages<{ salarybox_id: string; name: string; phone_number: string }>('/staff/', {
      phone_number: digits.slice(-4),
    });
    const mine = found.filter(
      (s) => s.phone_number.slice(-4) === digits.slice(-4) && s.name.trim().toLowerCase() === person.name.trim().toLowerCase(),
    );
    if (mine.length === 1) return mine[0]!.salarybox_id;
    if (mine.length > 1) throw AppError.conflict('More than one person at SalaryBox matches this name and number. Link them there first.');
    const created = await this.call<{ data: { salarybox_id: string } }>('POST', '/staff/', {}, {
      name: person.name,
      phone_number: digits,
      dial_code: '91',
      ...(person.employeeCode ? { employee_id: person.employeeCode } : {}),
      notify_staff: false,
    });
    return created.data.salarybox_id;
  }

  async listPunches(from: string, to: string): Promise<ProviderPunch[]> {
    const out: ProviderPunch[] = [];
    // The API answers for at most 60 days at a time.
    for (let start = from; start <= to; start = addDays(start, 60)) {
      const end = addDays(start, 59) < to ? addDays(start, 59) : to;
      const days = await this.pages<{ date: string; employees: Array<{ salarybox_id: string; punches: Array<{ type: string; time: string; address?: string | null }> }> }>(
        '/attendance/time-entry',
        { start_date: start, end_date: end },
      );
      for (const day of days)
        for (const e of day.employees)
          for (const p of e.punches) {
            const kind = p.type === 'IN' ? 'IN' : p.type === 'OUT' ? 'OUT' : 'OTHER';
            // A machine punch carries "Biometric-<serial>" where an app punch carries a street address.
            const deviceSerial = /^Biometric-(.+)$/.exec(p.address ?? '')?.[1] ?? null;
            out.push({ providerStaffId: e.salarybox_id, at: new Date(p.time), kind, deviceSerial, time: p.time });
          }
    }
    return out;
  }

  async addPunch(p: { providerStaffId: string; date: string; type: 'IN' | 'OUT'; at: Date }) {
    await this.call('POST', '/attendance/time-entry', {}, {
      salarybox_id: p.providerStaffId,
      date: p.date,
      type: p.type,
      timestamp: stamp(p.at),
    });
  }

  async movePunch(p: { providerStaffId: string; date: string; type: 'IN' | 'OUT'; time: string; at: Date }) {
    await this.call('PUT', '/attendance/time-entry', {}, {
      salarybox_id: p.providerStaffId,
      date: p.date,
      type: p.type,
      time: p.time,
      new_timestamp: stamp(p.at),
    });
  }

  async enrol(serial: string, providerStaffIds: string[]) {
    const r = await this.call<{
      data: { entries: Array<{ salarybox_id: string; biometric_employee_id: string; result: EnrolOutcome }> };
    }>('POST', '/attendance/biometric/staff', { serial_number: serial }, { staff: providerStaffIds.map((salarybox_id) => ({ salarybox_id })) });
    return r.data.entries.map((e) => ({
      providerStaffId: e.salarybox_id,
      biometricId: e.biometric_employee_id,
      result: e.result,
    }));
  }
}

/** Used until a provider is configured: every read says so plainly. */
export class NoBiometricProvider implements BiometricProviderPort {
  readonly name = 'NONE' as const;
  configured() {
    return false;
  }
  private off(): never {
    throw AppError.unavailable('No biometric service is connected. Set SALARYBOX_API_KEY on the server.');
  }
  listDevices(): never {
    return this.off();
  }
  listStaff(): never {
    return this.off();
  }
  listDeviceStaff(): never {
    return this.off();
  }
  ensureStaff(): never {
    return this.off();
  }
  listPunches(): never {
    return this.off();
  }
  enrol(): never {
    return this.off();
  }
  addPunch(): never {
    return this.off();
  }
  movePunch(): never {
    return this.off();
  }
}
