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
    expect(on("2026-11-05")).toEqual([{ date: "2026-11-05", nominalDate: "2026-11-05", covers: "2026-10", part: "parcial", amount: 832.88 }]);
  });
  it("20 oct 2026: todavía no trabajaba → nada", () => {
    expect(on("2026-10-20")).toEqual([]);
  });
  it("20 nov 2026: adelanto del 50% del bruto = S/ 2,392.50", () => {
    expect(on("2026-11-20")).toEqual([{ date: "2026-11-20", nominalDate: "2026-11-20", covers: "2026-11", part: "adelanto", amount: 2392.5 }]);
  });
  it("5 dic 2026 (sábado) se paga el viernes 4: resto de noviembre = 4,785 − 2,392.50 − 620.61 = S/ 1,771.89", () => {
    expect(on("2026-12-05")).toEqual([]);
    expect(on("2026-12-04")[0]).toMatchObject({ nominalDate: "2026-12-05", covers: "2026-11", part: "resto", amount: 1771.89 });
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
    // 20 mar 2027 es sábado → viernes 19
    expect(on("2027-03-19", single)[0]).toMatchObject({ part: "unico", covers: "2027-03", amount: 3824.62 });
  });
  it("la diferencia del último pago real se aplica a los siguientes del mismo tipo", () => {
    const adjusted = salaryPaymentsOn("2027-02-05", profile, tax, (part) => (part === "resto" ? -2.13 : 0));
    expect(adjusted[0].amount).toBe(1429.99);
  });
});

describe("sueldo real de Luz del Sur: quincenas el 5 y el 20; AFP 11.37%", () => {
  const real: SalaryProfile = {
    ...profile,
    paySchedule: [{ day: 5, share: 0.5 }, { day: 20, share: 0.5 }],
    afpRates: { aporte: 0.1, seguro: 0.0137, comision: 0 },
  };
  it("noviembre: 2,120.48 + 2,120.47 = 4,240.95 (bruto − AFP)", () => {
    const a = salaryPaymentsOn("2026-11-05", real, tax)[0];
    const b = salaryPaymentsOn("2026-11-20", real, tax)[0];
    expect(a).toMatchObject({ part: "quincena", covers: "2026-11", amount: 2120.48, period: { from: "2026-10-21", to: "2026-11-05" } });
    expect(b).toMatchObject({ part: "resto", covers: "2026-11", amount: 2120.47, period: { from: "2026-11-06", to: "2026-11-20" } });
    expect(Math.round((a.amount + b.amount) * 100) / 100).toBe(4240.95);
  });
  it("los días de octubre no se pagan (la fecha de pago es anterior al ingreso)", () => {
    expect(salaryPaymentsOn("2026-10-20", real, tax)).toEqual([]);
  });
  it("sábado 5 dic 2026 → viernes 4: S/ 2,120.48 del 21 nov al 5 dic", () => {
    expect(salaryPaymentsOn("2026-12-05", real, tax)).toEqual([]);
    expect(salaryPaymentsOn("2026-12-04", real, tax)[0]).toMatchObject({
      nominalDate: "2026-12-05",
      part: "quincena",
      amount: 2120.48,
      period: { from: "2026-11-21", to: "2026-12-05" },
    });
  });
  it("domingo 20 dic 2026 → viernes 18: el resto lleva la retención de diciembre (~S/ 100)", () => {
    expect(salaryPaymentsOn("2026-12-20", real, tax)).toEqual([]);
    expect(salaryPaymentsOn("2026-12-18", real, tax)[0]).toMatchObject({ part: "resto", amount: 2020.47 });
  });
  it("un feriado también corre el pago al día hábil anterior", () => {
    const withHoliday = { ...real, holidays: ["2027-01-05"] };
    expect(salaryPaymentsOn("2027-01-05", withHoliday, tax)).toEqual([]);
    expect(salaryPaymentsOn("2027-01-04", withHoliday, tax)[0]).toMatchObject({ nominalDate: "2027-01-05", amount: 2120.48 });
  });
  it("la diferencia real de cada parte se aplica a la siguiente del mismo tipo", () => {
    const adj = (part: string) => (part === "quincena" ? 0.5 : part === "resto" ? -0.5 : 0);
    expect(salaryPaymentsOn("2027-02-05", real, tax, adj)[0].amount).toBe(2120.98);
  });
});
