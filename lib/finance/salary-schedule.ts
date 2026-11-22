// Pagos del sueldo por día (SPEC 9 y 9.5). Para cada mes que se paga, sus pagos van en orden
// cronológico: los primeros son adelantos (share × bruto, sin descuentos) y el último es el resto
// (lo ganado − adelantos − AFP − impuesto del mes).
//   - Luz del Sur (real, nov 2026): el 5 adelanto (del 21 al 5) y el 20 el resto (del 6 al 20), mismo mes.
//   - Default anterior del SPEC: el 20 adelanto y el 5 del mes siguiente el resto (month_offset 1).
//   - Un solo pago: el mes completo con descuentos.
// Un mes incompleto (el de ingreso) se paga proporcional, sin adelanto, y solo si la fecha de pago
// es posterior al ingreso (los días de octubre 2026 no se pagaron).

import { afpTotalRate, type AfpRates } from "./afp";
import { round2 } from "./money";

export type PayItem = { day: number; share: number; month_offset?: number };

export type SalaryProfile = {
  startDate: string; // YYYY-MM-DD
  endDate: string | null;
  monthlyGross: number;
  paySchedule: PayItem[];
  afpRates: AfpRates;
};

export type SalaryPayment = {
  date: string; // YYYY-MM-DD (hora de Lima)
  covers: string; // YYYY-MM del mes que se paga
  part: "adelanto" | "resto" | "parcial" | "unico";
  amount: number;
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
  const [y, m, d] = date.split("-").map(Number);
  const items = profile.paySchedule.map((p) => ({ ...p, offset: p.month_offset ?? 0 }));
  // Orden cronológico de los pagos de un mismo mes: primero por mes de pago, luego por día.
  const ordered = [...items].sort((a, b) => a.offset - b.offset || a.day - b.day);
  const last = ordered.at(-1)!;
  const advanceShare = ordered.slice(0, -1).reduce((s, p) => s + p.share, 0);
  const payments: SalaryPayment[] = [];

  for (const item of items) {
    if (item.day !== d || date < profile.startDate) continue;
    const cy = m - item.offset < 1 ? y - 1 : y;
    const cm = ((m - item.offset - 1 + 12) % 12) + 1;
    const covers = `${cy}-${pad(cm)}`;
    const { full, days } = worked(profile, cy, cm);
    if (days === 0) continue;

    const earned = full ? profile.monthlyGross : (profile.monthlyGross * days) / 30;
    const deductions = round2(earned * afpTotalRate(profile.afpRates)) + monthlyTax(covers);
    const isLast = item === items.find((i) => i.day === last.day && i.offset === last.offset);

    if (items.length === 1) {
      payments.push({ date, covers, part: "unico", amount: round2(item.share * (earned - deductions) + adjustment("unico")) });
    } else if (!isLast) {
      if (!full) continue; // en el mes de ingreso no hay adelanto
      payments.push({ date, covers, part: "adelanto", amount: round2(item.share * profile.monthlyGross + adjustment("adelanto")) });
    } else if (!full) {
      payments.push({ date, covers, part: "parcial", amount: round2(earned - deductions) });
    } else {
      payments.push({
        date,
        covers,
        part: "resto",
        amount: round2(earned - advanceShare * profile.monthlyGross - deductions + adjustment("resto")),
      });
    }
  }
  return payments;
}
