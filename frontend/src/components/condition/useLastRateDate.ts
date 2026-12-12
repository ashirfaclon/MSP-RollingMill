'use client';

/**
 * LSM / RMS running hours come from the logbook production sheet, which can stop before the ERP: the last day in the
 * 31 days before `from` that has both production and hours, when `need` (the Actual rate card's last entry — the user,
 * 30 Oct 2026). Moved here from the CA costing (CaCosting.tsx), gone with the CA inputs (12 Dec 2026).
 */
import { useApi, type FormRunningRateReport } from '@/services/hsmApi';
import { addDays } from '@/services/hsmProduction';

export function useLastRateDate(mill: 'lsm' | 'rms', need: boolean, from: string | null | undefined): string | null {
  const url = need && from ? `/api/${mill}/running-rate?from=${addDays(from, -31)}&to=${addDays(from, -1)}&grain=day` : null;
  const s = useApi<FormRunningRateReport>(url);
  const rows = url && s.dataUrl === url ? s.data?.rows ?? [] : [];
  return [...rows].reverse().find((r) => r.rateTph != null)?.key ?? null;
}
