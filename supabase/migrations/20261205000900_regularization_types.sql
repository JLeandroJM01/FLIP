-- FLIP — movimientos de regularización (SPEC 1.15, sección 4).
-- Suben (ajuste_entrada) o bajan (ajuste_salida) el saldo de una cuenta para que cuadre con el banco.
-- No son gasto ni ingreso. Van en su propia migración: un valor nuevo de un enum no se puede usar
-- en la misma transacción en la que se agrega.
alter type public.tx_type add value if not exists 'ajuste_entrada';
alter type public.tx_type add value if not exists 'ajuste_salida';
