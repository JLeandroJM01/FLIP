// Días hábiles (pedido del usuario, dic 2026): Luz del Sur paga el día hábil ANTERIOR si la
// fecha de pago cae sábado, domingo o feriado (p. ej. sábado 5 dic 2026 → viernes 4).
// Los feriados viven en settings.holidays (editables), no en el código.

const toDate = (iso: string) => new Date(`${iso}T12:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);

export function isBusinessDay(iso: string, holidays: ReadonlySet<string> | readonly string[] = []): boolean {
  const day = toDate(iso).getUTCDay();
  const set = holidays instanceof Set ? holidays : new Set(holidays);
  return day !== 0 && day !== 6 && !set.has(iso);
}

/** La fecha misma si es hábil; si no, el día hábil anterior. */
export function businessDayOnOrBefore(iso: string, holidays: readonly string[] = []): string {
  const set = new Set(holidays);
  const d = toDate(iso);
  while (!isBusinessDay(toIso(d), set)) d.setUTCDate(d.getUTCDate() - 1);
  return toIso(d);
}
