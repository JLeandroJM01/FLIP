// Pagos del sueldo de Luz del Sur por día (SPEC 9 y 9.5).
//   - Quincenas (real desde dic 2026): pagos del mismo mes (sin month_offset). Los primeros pagan su
//     parte de lo ganado menos la AFP (5 dic 2026: 50% × 4,240.95 = 2,120.48) y el último, el resto
//     (lo ganado − quincenas − AFP − impuesto del mes). El 5 paga del 21 al 5 y el 20 del 6 al 20.
//   - Adelanto + resto (default anterior del SPEC, con month_offset): el adelanto es share × bruto sin
//     descuentos y el resto, lo ganado − adelantos − descuentos.
//   - Un solo pago: el mes completo con descuentos.
//   - Si la fecha cae sábado, domingo o feriado, se paga el día hábil ANTERIOR.
// Un mes incompleto (el de ingreso) se paga proporcional, sin adelanto, y solo si la fecha de pago
// es posterior al ingreso (los días de octubre 2026 no se pagaron).

import { afpTotalRate, type AfpRates } from "./afp";
import { businessDayOnOrBefore } from "./business-days";
import { round2 } from "./money";

export type PayItem = { day: number; share: number; month_offset?: number };

export type SalaryProfile = {
  startDate: string; // YYYY-MM-DD
  endDate: string | null;
  monthlyGross: number;
  paySchedule: PayItem[];
  afpRates: AfpRates;
  /** Feriados (YYYY-MM-DD) para correr el pago al día hábil anterior. */
  holidays?: string[];
};

export type SalaryPayment = {
  date: string; // YYYY-MM-DD (hora de Lima), ya corrido al día hábil
  /** Fecha nominal (el 5, el 20…) antes de correrla por fin de semana o feriado. */
  nominalDate: string;
  covers: string; // YYYY-MM del mes que se paga
  part: "adelanto" | "resto" | "parcial" | "unico" | "quincena";
  amount: number;
  /** Quincenas: días que paga (p. ej. del 21 nov al 5 dic). */
  period?: { from: string; to: string };
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Días trabajados en el mes (convención de 30 días para un mes completo). */
function worked(profile: SalaryProfile, y: number, m: number): { full: boolean; days: number } {
  const first = iso(y, m, 1);
  const last = iso(y, m, daysIn(y, m));
  const from = profile.startDate > first ? profile.startDate : first;
  const to = profile.endDate && profile.endDate < last ? profile.endDate : last;
  if (to < from) return { full: false, days: 0 };
  const full = from === first && to === last;
  const days = full ? 30 : Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  return { full, days };
}

/**
 * Pagos que caen en `date`. `monthlyTax(YYYY-MM)` = impuesto de quinta estimado del mes
 * (settings.monthly_tax_estimate); `adjustment(part)` = diferencia que mostró el último pago real de
 * ese tipo frente a la fórmula (la boleta real ajusta los siguientes sin perder los cambios de impuesto).
 */
export function salaryPaymentsOn(
  date: string,
  profile: SalaryProfile,
  monthlyTax: (ym: string) => number,
  adjustment: (part: SalaryPayment["part"]) => number = () => 0,
): SalaryPayment[] {
  const [y, m] = date.split("-").map(Number);
  const items = profile.paySchedule.map((p) => ({ ...p, offset: p.month_offset ?? 0 }));
  // Orden cronológico de los pagos de un mismo mes: primero por mes de pago, luego por día.
  const ordered = [...items].sort((a, b) => a.offset - b.offset || a.day - b.day);
  const last = ordered.at(-1)!;
  const advanceShare = ordered.slice(0, -1).reduce((s, p) => s + p.share, 0);
  const quincenas = items.length > 1 && items.every((p) => p.offset === 0);
  const payments: SalaryPayment[] = [];

  for (const item of items) {
    // ¿Este pago, corrido al día hábil anterior, cae en `date`? (siempre queda dentro del mismo mes)
    const nominalDate = `${y}-${pad(m)}-${pad(Math.min(item.day, daysIn(y, m)))}`;
    if (businessDayOnOrBefore(nominalDate, profile.holidays) !== date || date < profile.startDate) continue;
    const cy = m - item.offset < 1 ? y - 1 : y;
    const cm = ((m - item.offset - 1 + 12) % 12) + 1;
    const covers = `${cy}-${pad(cm)}`;
    const { full, days } = worked(profile, cy, cm);
    if (days === 0) continue;

    const earned = full ? profile.monthlyGross : (profile.monthlyGross * days) / 30;
    const deductions = round2(earned * afpTotalRate(profile.afpRates)) + monthlyTax(covers);
    const isLast = item.day === last.day && item.offset === last.offset;
    const base = { date, nominalDate, covers };

    if (items.length === 1) {
      payments.push({ ...base, part: "unico", amount: round2(item.share * (earned - deductions) + adjustment("unico")) });
    } else if (quincenas) {
      const afp = round2(earned * afpTotalRate(profile.afpRates));
      const quincena = (share: number) => round2(share * (earned - afp));
      const period = salaryPeriod(nominalDate, profile.paySchedule);
      if (!isLast) {
        payments.push({ ...base, period, part: "quincena", amount: round2(quincena(item.share) + adjustment("quincena")) });
      } else {
        // El último completa el mes (así la suma no pierde céntimos por redondeo) y lleva el impuesto.
        const paid = ordered.slice(0, -1).reduce((s, p) => s + quincena(p.share), 0);
        payments.push({ ...base, period, part: "resto", amount: round2(earned - paid - deductions + adjustment("resto")) });
      }
    } else if (!isLast) {
      if (!full) continue; // en el mes de ingreso no hay adelanto
      payments.push({ ...base, part: "adelanto", amount: round2(item.share * profile.monthlyGross + adjustment("adelanto")) });
    } else if (!full) {
      payments.push({ ...base, part: "parcial", amount: round2(earned - deductions) });
    } else {
      payments.push({
        ...base,
        part: "resto",
        amount: round2(earned - advanceShare * profile.monthlyGross - deductions + adjustment("resto")),
      });
    }
  }
  return payments;
}

/** Período que paga cada quincena: del día siguiente al pago anterior hasta el día de pago (p. ej. "del 21 nov al 5 dic"). */
export function salaryPeriod(nominalDate: string, schedule: PayItem[]): { from: string; to: string } {
  const [y, m, d] = nominalDate.split("-").map(Number);
  const days = [...new Set(schedule.map((p) => p.day))].sort((a, b) => a - b);
  const i = days.indexOf(d);
  if (i < 0 || days.length < 2) return { from: `${y}-${pad(m)}-01`, to: nominalDate };
  const prevDay = i > 0 ? days[i - 1] : days.at(-1)!;
  const [py, pm] = i > 0 ? [y, m] : m === 1 ? [y - 1, 12] : [y, m - 1];
  const from = new Date(Date.UTC(py, pm - 1, prevDay + 1)).toISOString().slice(0, 10);
  return { from, to: nominalDate };
}
