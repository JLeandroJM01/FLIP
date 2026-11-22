"use client";

import { Lock, Pause, Play } from "lucide-react";
import { useActionState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/app/(app)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setPaused, unlock } from "./actions";

export function PinForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(unlock, { ok: false });
  return (
    <form action={action} className="max-w-xs space-y-3">
      <Label htmlFor="pin">Clave</Label>
      <Input id="pin" name="pin" type="password" inputMode="numeric" autoComplete="off" autoFocus className="tabular h-11 text-lg tracking-widest" />
      {state.message && !state.ok && <p className="text-sm text-destructive">{state.message}</p>}
      <Button type="submit" size="touch" className="w-full" disabled={pending}>
        <Lock /> {pending ? "Verificando…" : "Entrar"}
      </Button>
    </form>
  );
}

export function PauseToggle({ paused }: { paused: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="touch"
      variant={paused ? "default" : "secondary"}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const r = await setPaused(!paused);
          if (r.ok) toast.success(r.message ?? "Listo");
          else toast.error(r.message ?? "No se pudo");
        })
      }
    >
      {paused ? <Play /> : <Pause />}
      {pending ? "Procesando…" : paused ? "Reanudar lectura automática" : "Pausar lectura automática"}
    </Button>
  );
}
