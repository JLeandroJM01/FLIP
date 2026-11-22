import { Lock, MailCheck, MailWarning } from "lucide-react";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { configPinIsSet, isConfigUnlocked } from "@/lib/config-lock";
import { formatShortDate, formatTime } from "@/lib/format";
import { getIngestState } from "@/lib/ingest/pause";
import { lock } from "./actions";
import { PauseToggle, PinForm } from "./forms";

export const metadata: Metadata = { title: "Configuración · FLIP" };

export default async function ConfigPage() {
  const { supabase } = await requireUser();
  const unlocked = await isConfigUnlocked();

  if (!configPinIsSet() || !unlocked) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-6 lg:p-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Configuración</h1>
        </header>
        <Card>
          <CardHeader>
            <Lock className="size-6 text-primary" />
            <CardTitle>Sección protegida</CardTitle>
            <CardDescription>
              {configPinIsSet() ? "Ingresa tu clave para ver la cola de correos y pausar la lectura automática." : "Falta configurar la variable CONFIG_PIN en Vercel."}
            </CardDescription>
          </CardHeader>
          {configPinIsSet() && (
            <CardContent>
              <PinForm />
            </CardContent>
          )}
        </Card>
      </div>
    );
  }

  const [state, { data: queue }] = await Promise.all([
    getIngestState(supabase),
    supabase.from("raw_emails").select("id, subject, from_address, received_at").eq("parse_status", "pendiente").order("received_at").limit(200),
  ]);
  const queued = queue ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Configuración</h1>
        <form action={lock}>
          <Button type="submit" variant="ghost" size="touch">
            <Lock /> Bloquear
          </Button>
        </form>
      </header>

      <Card>
        <CardHeader>
          {state.paused ? <MailWarning className="size-6 text-amber-400" /> : <MailCheck className="size-6 text-primary" />}
          <CardTitle>Lectura automática de correos: {state.paused ? "en pausa" : "activa"}</CardTitle>
          <CardDescription>
            {state.paused
              ? `En pausa desde: ${state.since ? `${formatShortDate(state.since)}, ${formatTime(state.since)}` : "—"}. Los correos que llegan quedan en cola, sin registrarse, hasta que la reanudes; al reanudar se procesan en orden.`
              : "Cada correo del BCP o de Yape se registra solo unos minutos después de llegar. Al pausar, los nuevos quedan en cola."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PauseToggle paused={state.paused} />
        </CardContent>
      </Card>

      <section className="space-y-2">
        <h2 className="font-medium">Correos en cola ({queued.length})</h2>
        {queued.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hay correos en cola.</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {queued.map((e) => (
              <li key={e.id} className="px-4 py-3 text-sm">
                <p className="truncate font-medium">{e.subject?.replace(/ - Servicio de Notificaciones BCP$/, "")}</p>
                <p className="text-xs text-muted-foreground">
                  {e.received_at && `${formatShortDate(e.received_at)} · ${formatTime(e.received_at)} · `}
                  {e.from_address?.match(/<([^>]+)>/)?.[1] ?? e.from_address}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
