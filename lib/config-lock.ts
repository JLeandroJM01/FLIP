import "server-only";
// Candado de la sección Configuración (pedido del usuario): una clave numérica en CONFIG_PIN
// (variable de entorno, nunca en el código). Al acertarla se guarda una cookie firmada por 15 min.
// Es una capa extra sobre el login de Google, no una protección fuerte (6 dígitos).
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "flip_cfg";
const TTL_MS = 15 * 60 * 1000;

function key() {
  const pin = process.env.CONFIG_PIN;
  if (!pin) return null;
  return `${pin}:${process.env.CRON_SECRET ?? process.env.INGEST_SECRET ?? "flip"}`;
}

const sign = (value: string, k: string) => createHmac("sha256", k).update(value).digest("hex");

export function configPinIsSet() {
  return !!process.env.CONFIG_PIN;
}

export function checkPin(pin: string): boolean {
  const expected = process.env.CONFIG_PIN;
  if (!expected) return false;
  const a = Buffer.from(pin);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function unlockConfig() {
  const k = key();
  if (!k) return;
  const exp = String(Date.now() + TTL_MS);
  (await cookies()).set(COOKIE, `${exp}.${sign(exp, k)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: TTL_MS / 1000,
  });
}

export async function lockConfig() {
  (await cookies()).delete(COOKIE);
}

export async function isConfigUnlocked(): Promise<boolean> {
  const k = key();
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!k || !raw) return false;
  const [exp, mac] = raw.split(".");
  if (!exp || !mac || Number(exp) < Date.now()) return false;
  const expected = Buffer.from(sign(exp, k), "hex");
  const given = Buffer.from(mac, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
