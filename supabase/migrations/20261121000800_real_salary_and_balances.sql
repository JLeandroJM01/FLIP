-- FLIP — ajustes con datos reales del usuario (21 nov 2026, SPEC 1.14).

-- AFP real (boletas de nov 2026): 2,394.63 + 1,846.32 = 4,240.95 = 4,785 − 11.37%.
-- La comisión no se descuenta del sueldo (comisión mixta, sobre el fondo).
update public.settings set value = '{"aporte": 0.10, "seguro": 0.0137, "comision": 0}', updated_at = now() where key = 'afp_rates';

-- Pagos de Luz del Sur: el 5 (lo trabajado del 21 al 5, adelanto) y el 20 (del 6 al 20, el resto con descuentos).
update public.income_profile
  set afp_commission_type = 'mixta',
      pay_schedule = '[{"day": 5, "share": 0.5}, {"day": 20, "share": 0.5}]'
  where employer = 'Luz del Sur' and end_date is null;

-- Pausa de la lectura de correos (sección Configuración).
insert into public.settings (key, value) values ('ingest', '{"paused": false, "since": null}') on conflict (key) do nothing;

-- Sueldo real del 20 nov (el estimado era 2,392.50) y etiquetas del modelo nuevo.
update public.transactions
  set amount = 1846.32, amount_pen = 1846.32, note = 'Sueldo: resto de noviembre de 2026 (real)'
  where id = 'e6255eaf-a192-4323-ae18-6db805578ba3' and amount = 2392.50;
update public.income_events set note = 'adelanto', expected_amount = 2392.50 where id = 'a6927424-d181-4056-97fa-df24c63f3939';
update public.income_events set note = 'resto', expected_amount = 1848.45 where id = '1809da4e-486b-4df4-ab6c-ec59e193b65d';

-- Recargas del Metropolitano registradas a mano que también llegaron por correo (se releen del correo).
update public.transactions
  set status = 'anulado', note = 'Duplicado: la recarga llegó por correo de Yape'
  where id in ('970c3b88-54d7-4adf-94a0-220fc2689036', '61016389-b43d-40ea-9f80-e54673a1d442') and source = 'manual';

-- Saldos reales del 21 nov 2026 (app del BCP) y efectivo en mano.
update public.accounts set opening_balance = 446.32, opening_balance_at = now() where last4 = '2046';
update public.accounts set opening_balance = 82.46, opening_balance_at = now() where last4 = '6060';
update public.accounts set opening_balance = 0.56, opening_balance_at = now() where last4 = '8175';
update public.accounts set opening_balance = 1.05, opening_balance_at = now() where name = 'CTS soles' and opening_balance is not null;
update public.accounts set opening_balance = 20, opening_balance_at = now() where type = 'billetera' and name = 'Efectivo' and opening_balance is null;
-- Visa: "consumido" S/ 6,510.13 de S/ 6,750 (disponible S/ 239.87).
update public.accounts set opening_balance = -6510.13, opening_balance_at = now() where last4 = '6129';
update public.debts set balance = 6510.13, notes = 'Consumido al 21 nov 2026 (S/ 3,655.45 + US$ 809.15). Pagar el total cada día 5'
  where kind = 'tarjeta' and external_op_id is null and balance > 0;

-- Estado de cuenta del 5 dic 2026: total S/ 2,202.58 + US$ 478.96; mínimo S/ 0 + US$ 122.53.
update public.settings
  set value = coalesce((select jsonb_agg(x) from jsonb_array_elements(value) x where x ->> 'due' <> '2026-12-05'), '[]'::jsonb)
           || '[{"due": "2026-12-05", "pen": 2202.58, "usd": 478.96, "min_pen": 0, "min_usd": 122.53, "source": "estado de cuenta"}]'::jsonb,
      updated_at = now()
  where key = 'card_statements';
