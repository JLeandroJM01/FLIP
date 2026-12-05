// Sueldo automático y tarea diaria contra el Supabase local (npm run test:db).
import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/cron/diario/route";
import { registerAutoDebits, registerIncomeEvents, registerSalaryPayments } from "@/lib/ingest/recurring";
import type { Database } from "@/lib/supabase/database.types";

const db = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

async function cleanup() {
  const { data } = await db.from("income_events").select("actual_transaction_id");
  await db.from("income_events").delete().not("id", "is", null);
  const ids = (data ?? []).map((e) => e.actual_transaction_id).filter(Boolean) as string[];
  if (ids.length) await db.from("transactions").delete().in("id", ids);
}
afterAll(cleanup);

describe("sueldo automático de Luz del Sur (SPEC 9.5): quincenas el 5 y el 20", () => {
  it("el 5 nov registra la quincena (50% de bruto − AFP) en la cuenta sueldo, una sola vez", async () => {
    await cleanup();
    expect(await registerSalaryPayments(db, "2026-11-05", 0)).toEqual({ registered: 1 });
    expect(await registerSalaryPayments(db, "2026-11-05", 0)).toEqual({ registered: 0 });
    const { data: tx } = await db
      .from("transactions")
      .select("amount_pen, type, source, status, merchant, note, account:accounts!transactions_account_id_fkey(name), category:categories(name)")
      .eq("source", "recurrente")
      .single();
    expect(tx).toMatchObject({ amount_pen: 2120.48, type: "ingreso", status: "confirmado", merchant: "Luz del Sur" });
    expect(tx!.note).toMatch(/^Luz del Sur · sueldo del 21 oct al 5 nov/);
    expect((tx!.account as { name: string }).name).toBe("Cuenta corriente soles");
    expect((tx!.category as { name: string }).name).toBe("Sueldo");
  });

  it("si el cron se salta días, los recupera (20 nov visto el 22): el resto completa los 4,240.95", async () => {
    expect(await registerSalaryPayments(db, "2026-11-22", 7)).toEqual({ registered: 1 });
    const { data } = await db.from("income_events").select("expected_date, expected_amount").eq("kind", "sueldo").order("expected_date");
    expect(data).toEqual([
      { expected_date: "2026-11-05", expected_amount: 2120.48 },
      { expected_date: "2026-11-20", expected_amount: 2120.47 },
    ]);
  });

  it("sábado 5 dic → se registra el viernes 4, con la diferencia del último pago real", async () => {
    const { data: events } = await db.from("income_events").select("expected_date, actual_transaction_id").eq("kind", "sueldo");
    for (const e of events ?? []) {
      const real = e.expected_date === "2026-11-05" ? 2120.98 : 2120.47; // la quincena real vino con +0.50
      await db.from("transactions").update({ amount: real, amount_pen: real }).eq("id", e.actual_transaction_id!);
    }
    expect(await registerSalaryPayments(db, "2026-12-05", 0)).toEqual({ registered: 0 }); // el sábado no se paga
    expect(await registerSalaryPayments(db, "2026-12-05", 1)).toEqual({ registered: 1 });
    const { data } = await db
      .from("income_events")
      .select("expected_amount, tx:transactions(occurred_at, note)")
      .eq("kind", "sueldo")
      .eq("expected_date", "2026-12-04")
      .single();
    expect(data?.expected_amount).toBe(2120.98);
    expect((data!.tx as unknown as { note: string }).note).toMatch(/^Luz del Sur · sueldo del 21 nov al 5 dic/);
  });
});

describe("GET /api/cron/diario", () => {
  it("sin el secreto de Vercel responde 401", async () => {
    const res = await GET(new NextRequest("http://localhost/api/cron/diario"));
    expect(res.status).toBe(401);
  });
});

describe("ingresos y cobros automáticos (SPEC 9 y 11)", () => {
  it("gratificación de diciembre con el sueldo del 5 (sábado → viernes 4): S/ 1,986.44, una sola vez", async () => {
    expect(await registerIncomeEvents(db, "2026-12-05", 1)).toEqual({ registered: 1 });
    expect(await registerIncomeEvents(db, "2026-12-05", 1)).toEqual({ registered: 0 });
    const { data } = await db
      .from("income_events")
      .select("kind, expected_amount, tx:transactions(note)")
      .eq("kind", "gratificacion")
      .eq("expected_date", "2026-12-04")
      .single();
    expect(data).toMatchObject({ kind: "gratificacion", expected_amount: 1986.44 });
    expect((data!.tx as unknown as { note: string }).note).toMatch(/^Luz del Sur · gratificación de diciembre/);
  });

  it("CTS de mayo 2027 va a la cuenta CTS (no líquida)", async () => {
    expect(await registerIncomeEvents(db, "2027-05-20", 0)).toEqual({ registered: 1 });
    const { data } = await db
      .from("income_events")
      .select("kind, tx:transactions(account:accounts!transactions_account_id_fkey(name))")
      .eq("expected_date", "2027-05-20")
      .single();
    expect((data!.tx as unknown as { account: { name: string } }).account.name).toBe("CTS soles");
  });

  it("la cuota del crédito Yape del 28 nov se cobra sola y baja el saldo", async () => {
    const { data: before } = await db.from("debts").select("id, balance, installments_paid, next_due_date").eq("name", "Crédito Yape").single();
    try {
      expect(await registerAutoDebits(db, "2026-11-28")).toEqual({ registered: 1 });
      expect(await registerAutoDebits(db, "2026-11-28")).toEqual({ registered: 0 });
      const { data: after } = await db.from("debts").select("balance, installments_paid, next_due_date").eq("id", before!.id).single();
      expect(after).toEqual({ balance: 1937.11, installments_paid: 2, next_due_date: "2026-12-28" }); // 9 cuotas: 1 pagada + la del 28 nov
    } finally {
      // restaurar siempre (aunque falle), para no ensuciar la base local de los tests e2e
      await db.from("debt_payments").delete().eq("debt_id", before!.id);
      await db.from("transactions").delete().eq("type", "pago_deuda").eq("source", "recurrente");
      await db.from("debts").update({ balance: before!.balance, installments_paid: before!.installments_paid, next_due_date: before!.next_due_date }).eq("id", before!.id);
    }
  });
});
