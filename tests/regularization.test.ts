import { describe, expect, it } from "vitest";
import { accountBalances, currentCardDue, regularizationFor, monthlySummary, type BalanceTx } from "@/lib/finance";

describe("regularización de saldos", () => {
  it("si FLIP tiene menos que el banco → ajuste de entrada por la diferencia", () => {
    expect(regularizationFor(300.64, 380.29)).toEqual({ type: "ajuste_entrada", amount: 79.65 });
  });
  it("tarjeta: más usado en el banco → ajuste de salida (el saldo negativo baja)", () => {
    expect(regularizationFor(-5766.75, -5780.49)).toEqual({ type: "ajuste_salida", amount: 13.74 });
  });
  it("si ya cuadra no hace nada", () => {
    expect(regularizationFor(300.45, 300.45)).toBeNull();
  });
  it("los ajustes mueven el saldo pero no son gasto ni ingreso", () => {
    const acc = { id: "a", currency: "PEN" as const, openingBalance: 100, openingBalanceAt: "2026-12-01T00:00:00Z" };
    const tx = (type: BalanceTx["type"], amount: number): BalanceTx => ({
      type, status: "confirmado", occurredAt: "2026-12-05T10:00:00Z", amount, currency: "PEN", amountPen: amount, accountId: "a", counterpartAccountId: null,
    });
    expect(accountBalances([acc], [tx("ajuste_entrada", 79.65), tx("ajuste_salida", 10)]).get("a")).toBe(169.65);
    const summary = monthlySummary({
      transactions: [
        { type: "ajuste_entrada", status: "confirmado", amountPen: 79.65, categoryId: null, paidInCash: false },
        { type: "ajuste_salida", status: "confirmado", amountPen: 13.74, categoryId: null, paidInCash: false },
      ],
      cashTotalsBefore: { withdrawals: 0, cashExpenses: 0 },
      cashCategoryId: null,
    });
    expect(summary.spending).toBe(0);
    expect(summary.income).toBe(0);
  });
});

describe("vencimiento de la tarjeta corrido por el banco", () => {
  it("5 dic 2026 es sábado: el estado de cuenta vence el lunes 7", () => {
    expect(currentCardDue("2026-12-05", 5, ["2026-12-07"])).toEqual({ due: "2026-12-07", nominal: "2026-12-05" });
    expect(currentCardDue("2026-12-06", 5, ["2026-12-07"])).toEqual({ due: "2026-12-07", nominal: "2026-12-05" });
  });
  it("pasado el vencimiento, toca el siguiente 5", () => {
    expect(currentCardDue("2026-12-08", 5, ["2026-12-07"])).toEqual({ due: "2027-01-05", nominal: "2027-01-05" });
  });
  it("sin estado de cuenta, el día 5", () => {
    expect(currentCardDue("2026-11-20", 5)).toEqual({ due: "2026-12-05", nominal: "2026-12-05" });
  });
});
