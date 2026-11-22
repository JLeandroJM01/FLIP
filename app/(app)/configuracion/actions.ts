"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/app/(app)/actions";
import { requireUser } from "@/lib/auth";
import { checkPin, isConfigUnlocked, lockConfig, unlockConfig } from "@/lib/config-lock";
import { setIngestPaused } from "@/lib/ingest/pause";
import { processPendingEmails } from "@/lib/ingest/process";

export async function unlock(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const pin = String(fd.get("pin") ?? "").trim();
  if (!checkPin(pin)) {
    await new Promise((r) => setTimeout(r, 800)); // frena intentos seguidos
    return { ok: false, message: "Clave incorrecta" };
  }
  await unlockConfig();
  redirect("/configuracion");
}

export async function lock() {
  await lockConfig();
  redirect("/configuracion");
}

/** Pausar o reanudar la lectura automática. Al reanudar, procesa la cola en orden. */
export async function setPaused(paused: boolean): Promise<ActionState> {
  const { supabase } = await requireUser();
  if (!(await isConfigUnlocked())) return { ok: false, message: "La sección está bloqueada: vuelve a poner la clave" };
  await setIngestPaused(supabase, paused);
  let message = paused ? "Lectura de correos en pausa: lo que llegue queda en cola" : "Lectura reanudada";
  if (!paused) {
    const r = await processPendingEmails(supabase, { ignorePause: true, limit: 500 });
    message += ` · ${r.processed} correos de la cola procesados (${r.ok} registrados, ${r.ignored} ignorados, ${r.unknown + r.errors} por revisar)`;
  }
  revalidatePath("/", "layout");
  return { ok: true, message };
}
