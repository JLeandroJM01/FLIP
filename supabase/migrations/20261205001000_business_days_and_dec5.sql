-- FLIP — días hábiles de Luz del Sur y datos reales del 5 dic 2026 (SPEC 1.15).

-- Feriados nacionales del Perú 2026–2029 (fijos, jueves y viernes santo). Si el 5 o el 20 caen
-- sábado, domingo o feriado, Luz del Sur paga el día hábil ANTERIOR. Lista editable.
insert into public.settings (key, value) values ('holidays', '["2026-01-01", "2026-04-02", "2026-04-03", "2026-05-01", "2026-06-07", "2026-06-29", "2026-07-23", "2026-07-28", "2026-07-29", "2026-08-06", "2026-08-30", "2026-10-08", "2026-11-01", "2026-12-08", "2026-12-09", "2026-12-25", "2027-01-01", "2027-03-25", "2027-03-26", "2027-05-01", "2027-06-07", "2027-06-29", "2027-07-23", "2027-07-28", "2027-07-29", "2027-08-06", "2027-08-30", "2027-10-08", "2027-11-01", "2027-12-08", "2027-12-09", "2027-12-25", "2028-01-01", "2028-04-13", "2028-04-14", "2028-05-01", "2028-06-07", "2028-06-29", "2028-07-23", "2028-07-28", "2028-07-29", "2028-08-06", "2028-08-30", "2028-10-08", "2028-11-01", "2028-12-08", "2028-12-09", "2028-12-25", "2029-01-01", "2029-03-29", "2029-03-30", "2029-05-01", "2029-06-07", "2029-06-29", "2029-07-23", "2029-07-28", "2029-07-29", "2029-08-06", "2029-08-30", "2029-10-08", "2029-11-01", "2029-12-08", "2029-12-09", "2029-12-25"]')
  on conflict (key) do update set value = excluded.value, updated_at = now();

-- La gratificación llega con el sueldo del 5 (no el 15).
update public.settings set value = jsonb_set(value, '{gratificacion_day}', '5'), updated_at = now() where key = 'income_calendar';

-- ───────── Datos del usuario al 5 dic 2026 (en una base vacía, nada de esto hace cambios) ─────────

-- El prepago del crédito Yape (S/ 1,660.38) salió de la cuenta de ahorros, no de la corriente.
update public.transactions
  set account_id = (select id from public.accounts where last4 = '6060')
  where id = 'e78bf2f8-9d5f-4de6-8490-70f7585a3d8f' and type = 'pago_deuda';

-- Sábado 5 dic → el sueldo se pagó el viernes 4: S/ 2,120.48 (quincena del 21 nov al 5 dic).
update public.transactions
  set occurred_at = '2026-12-04 09:00:00-05', amount = 2120.48, amount_pen = 2120.48,
      note = 'Luz del Sur · sueldo del 21 nov al 5 dic (real)'
  where id = '9edbf3cc-f259-44e4-9f8d-7eed85385200' and type = 'ingreso';
update public.income_events
  set expected_date = '2026-12-04', expected_amount = 2120.48, note = 'quincena'
  where id = 'f600c9d2-4c8a-4907-98a0-6d8be951aec6';

-- Gratificación de diciembre: S/ 1,986.44, junto con el sueldo del 4 dic.
with acc as (
  select (value ->> 'ingreso')::uuid as id from public.settings where key = 'default_accounts'
), tx as (
  insert into public.transactions (occurred_at, amount, currency, amount_pen, account_id, type, category_id, merchant, note, source, status)
  select '2026-12-04 09:00:00-05', 1986.44, 'PEN', 1986.44, acc.id, 'ingreso',
         (select id from public.categories where kind = 'ingreso' and name = 'Gratificación'),
         'Luz del Sur', 'Luz del Sur · gratificación de diciembre (real)', 'recurrente', 'confirmado'
  from acc
  where exists (select 1 from public.accounts a where a.id = acc.id)
    and not exists (select 1 from public.income_events where kind = 'gratificacion' and expected_date in ('2026-12-04', '2026-12-05', '2026-12-15'))
  returning id
)
insert into public.income_events (kind, expected_date, expected_amount, actual_transaction_id, note)
select 'gratificacion', '2026-12-04', 1986.44, tx.id, 'Gratificación de diciembre' from tx;

-- Walter: le pagó S/ 1,000 y Walter le debía S/ 110 que no estaban registrados → quedan S/ 890.
update public.debts
  set balance = 890, notes = 'Sin interés. 4 dic 2026: pagó S/ 1,000 y se descontaron S/ 110 que Walter le debía'
  where kind = 'personal' and name = 'Walter' and balance = 1000;

-- Tarjeta: pagó el mínimo del estado de cuenta que vence el lunes 7 dic (el 5 cayó sábado).
-- Falta pagar S/ 1,702.58 + US$ 355. Consumido S/ 5,780.49 de S/ 6,750 (disponible S/ 969.51).
update public.settings
  set value = coalesce((select jsonb_agg(x) from jsonb_array_elements(value) x where x ->> 'due' not in ('2026-12-05', '2026-12-07')), '[]'::jsonb)
           || '[{"due": "2026-12-07", "pen": 1702.58, "usd": 355, "min_pen": 0, "min_usd": 0, "source": "estado de cuenta (mínimo pagado)"}]'::jsonb,
      updated_at = now()
  where key = 'card_statements';
update public.debts set balance = 5780.49, notes = 'Consumido al 5 dic 2026 (S/ 3,297.42 + US$ 699.85). Pagar el total cada día 5'
  where kind = 'tarjeta' and external_op_id is null and balance > 0;

-- Regularización: lo que falte para que cada saldo quede igual al de la app del BCP a las 15:15 del
-- 5 dic 2026 (ahorros S/ 380.29, corriente S/ 300.45, tarjeta S/ 5,780.49 usados). Mismas reglas
-- que lib/finance/balances.ts; los movimientos que lleguen después se suman normalmente.
with target(last4, real) as (
  values ('6060', 380.29::numeric), ('2046', 300.45::numeric), ('6129', -5780.49::numeric)
), flip as (
  select a.id, a.currency, t.real,
         a.opening_balance + coalesce(sum(
           (case
              when x.account_id = a.id and x.type in ('gasto', 'retiro_efectivo', 'pago_deuda', 'transferencia', 'pago_tarjeta', 'ajuste_salida') then -1
              when x.account_id = a.id and x.type in ('ingreso', 'reembolso', 'ajuste_entrada') then 1
              else 0
            end
            + case when x.counterpart_account_id = a.id and x.type in ('transferencia', 'pago_tarjeta', 'retiro_efectivo') then 1 else 0 end)
           * case when x.currency = a.currency then x.amount when a.currency = 'PEN' then x.amount_pen else 0 end
         ), 0) as balance
  from public.accounts a
  join target t on t.last4 = a.last4
  left join public.transactions x
    on (x.account_id = a.id or x.counterpart_account_id = a.id)
   and x.status = 'confirmado'
   and x.occurred_at >= a.opening_balance_at
   and x.occurred_at <= '2026-12-05 15:15:00-05'
  where a.opening_balance is not null
  group by a.id, a.currency, t.real, a.opening_balance
)
insert into public.transactions (occurred_at, amount, currency, amount_pen, account_id, type, note, source, status)
select '2026-12-05 15:15:00-05', abs(real - balance), currency, abs(real - balance), id,
       (case when real > balance then 'ajuste_entrada' else 'ajuste_salida' end)::public.tx_type,
       'Regularización: saldo real al 5 dic 2026 (app del BCP)', 'manual', 'confirmado'
from flip
where abs(real - balance) >= 0.01
  and not exists (select 1 from public.transactions r where r.account_id = flip.id and r.note = 'Regularización: saldo real al 5 dic 2026 (app del BCP)');
