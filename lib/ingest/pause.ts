import "server-only";
// Pausa de la lectura de correos (pedido del usuario): mientras está en pausa, los correos se
// guardan (el Apps Script los marca como enviados) pero quedan en cola, sin registrarse.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type DB = SupabaseClient<Database>;
export type IngestState = { paused: boolean; since: string | null };

export async function getIngestState(db: DB): Promise<IngestState> {
  const { data } = await db.from("settings").select("value").eq("key", "ingest").maybeSingle();
  const v = (data?.value ?? {}) as { paused?: boolean; since?: string | null };
  return { paused: !!v.paused, since: v.since ?? null };
}

export async function setIngestPaused(db: DB, paused: boolean) {
  await db.from("settings").upsert({
    key: "ingest",
    value: { paused, since: paused ? new Date().toISOString() : null },
    updated_at: new Date().toISOString(),
  });
}

export async function countQueued(db: DB): Promise<number> {
  const { count } = await db.from("raw_emails").select("id", { count: "exact", head: true }).eq("parse_status", "pendiente");
  return count ?? 0;
}
