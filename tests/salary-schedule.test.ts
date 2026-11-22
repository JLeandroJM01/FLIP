// Montos de la sección 9.5 del SPEC.
import { describe, expect, it } from "vitest";
import { DEFAULT_AFP_RATES, salaryPaymentsOn, type SalaryProfile } from "@/lib/finance";

const profile: SalaryProfile = {
  startDate: "2026-10-26",
  endDate: null,
  monthlyGross: 4785,
  paySchedule: [{ day: 20, share: 0.5 }, { day: 5, share: 0.5, month_offset: 1 }],
  afpRates: DEFAULT_AFP_RATES,
};
// settings.monthly_tax_estimate (SPEC 9: 2026 ~S/ 100 retenidos en diciembre; 2027 ~S/ 340/mes)
const TAX: Record<string, number> = { "2026": 0, "2026-12": 100, "2027": 339.77 };
const tax = (ym: string) => TAX[ym] ?? TAX[ym.slice(0, 4)] ?? 0;
const on = (date: string, p = profile) => salaryPaymentsOn(date, p, tax);

describe("sueldo automático (SPEC 9.5)", () => {
  it("5 nov 2026: los 6 días de octubre = 4,785 × 6/30 − AFP = S/ 832.88", () => {
    expect(on("2026-11-05")).toEqual([{ date: "2026-11-05", covers: "2026-10", part: "parcial", amount: 832.88 }]);
  });
  it("20 oct 2026: todavía no trabajaba → nada", () => {
    expect(on("2026-10-20")).toEqual([]);
  });
  it("20 nov 2026: adelanto del 50% del bruto = S/ 2,392.50", () => {
    expect(on("2026-11-20")).toEqual([{ date: "2026-11-20", covers: "2026-11", part: "adelanto", amount: 2392.5 }]);
  });
  it("5 dic 2026: resto de noviembre = 4,785 − 2,392.50 − 620.61 = S/ 1,771.89", () => {
    expect(on("2026-12-05")[0]).toMatchObject({ covers: "2026-11", part: "resto", amount: 1771.89 });
  });
  it("5 ene 2027: resto de diciembre con la retención de diciembre (~S/ 100)", () => {
    expect(on("2027-01-05")[0]).toMatchObject({ covers: "2026-12", amount: 1671.89 });
  });
  it("5 feb 2027: resto de enero con el impuesto de 2027 (~S/ 339.77)", () => {
    expect(on("2027-02-05")[0]).toMatchObject({ covers: "2027-01", amount: 1432.12 });
  });
  it("un día que no es de pago → nada", () => {
    expect(on("2026-11-06")).toEqual([]);
  });
  it("pago único el 20: bruto − AFP − impuesto", () => {
    const single = { ...profile, paySchedule: [{ day: 20, share: 1 }] };
    expect(on("2027-03-20", single)[0]).toMatchObject({ part: "unico", covers: "2027-03", amount: 3824.62 });
  });
  it("la diferencia del último pago real se aplica a los siguientes del mismo tipo", () => {
    const adjusted = salaryPaymentsOn("2027-02-05", profile, tax, (part) => (part === "resto" ? -2.13 : 0));
    expect(adjusted[0].amount).toBe(1429.99);
  });
});

describe("sueldo real de Luz del Sur (nov 2026): el 5 adelanto, el 20 el resto; AFP 11.37%", () => {
  const real: SalaryProfile = {
    ...profile,
    paySchedule: [{ day: 5, share: 0.5 }, { day: 20, share: 0.5 }],
    afpRates: { aporte: 0.1, seguro: 0.0137, comision: 0 },
  };
  it("noviembre: 2,392.50 + 1,848.45 = 4,240.95 (lo mismo que llegó: 2,394.63 + 1,846.32)", () => {
    const a = salaryPaymentsOn("2026-11-05", real, tax)[0];
    const b = salaryPaymentsOn("2026-11-20", real, tax)[0];
    expect(a).toMatchObject({ part: "adelanto", covers: "2026-11", amount: 2392.5 });
    expect(b).toMatchObject({ part: "resto", covers: "2026-11", amount: 1848.45 });
    expect(Math.round((a.amount + b.amount) * 100) / 100).toBe(4240.95);
  });
  it("los días de octubre no se pagan (la fecha de pago es anterior al ingreso)", () => {
    expect(salaryPaymentsOn("2026-10-20", real, tax)).toEqual([]);
  });
  it("con la diferencia real (+2.13 / −2.13): 5 dic = 2,394.63 y 20 dic = 1,746.32 (con la retención de diciembre)", () => {
    const adj = (part: string) => (part === "adelanto" ? 2.13 : part === "resto" ? -2.13 : 0);
    expect(salaryPaymentsOn("2026-12-05", real, tax, adj)[0].amount).toBe(2394.63);
    expect(salaryPaymentsOn("2026-12-20", real, tax, adj)[0].amount).toBe(1746.32);
  });
});
