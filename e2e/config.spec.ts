import { expect, test } from "@playwright/test";
import { VIEWPORTS } from "../playwright.config";

// La clave viene de CONFIG_PIN (.env.local), nunca escrita en el repositorio.
const PIN = process.env.CONFIG_PIN!;

test.describe.configure({ mode: "serial" });

test("Configuración: clave, pausa con cola y reanudar", async ({ page }) => {
  test.skip(!PIN, "Falta CONFIG_PIN en .env.local");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/configuracion");
  await expect(page.getByText("Sección protegida")).toBeVisible();

  await page.getByLabel("Clave").fill("000000");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Clave incorrecta")).toBeVisible();

  await page.getByLabel("Clave").fill(PIN);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Lectura automática de correos: activa")).toBeVisible();

  await page.getByRole("button", { name: "Pausar lectura automática" }).click();
  await expect(page.getByText("Lectura automática de correos: en pausa")).toBeVisible();
  await expect(page.getByRole("link", { name: /Lectura de correos en pausa/ })).toBeVisible();
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.screenshot({ path: `e2e/screenshots/configuracion-${vp.name}.png`, fullPage: true });
  }

  await page.getByRole("button", { name: "Reanudar lectura automática" }).click();
  await expect(page.getByText("Lectura automática de correos: activa")).toBeVisible();
  await expect(page.getByRole("link", { name: /Lectura de correos en pausa/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Bloquear" }).click();
  await expect(page.getByText("Sección protegida")).toBeVisible();
});
