import { expect, test, type Page } from '@playwright/test';

// As the first time: nothing remembered (the other tests start with the bienvenida passed).
test.use({ storageState: { cookies: [], origins: [] } });

const ventana = (page: Page) => page.getByRole('dialog', { name: 'Bienvenida' });

// The server's answers about Antigravity, set by the test; the tool asks again by itself while installing.
async function antigravityDePrueba(page: Page, inicial: string) {
  const a = { estado: inicial };
  await page.route('**/api/antigravity', (r) => r.fulfill({ json: a }));
  await page.route('**/api/antigravity/instalar', (r) => r.fulfill({ json: { estado: (a.estado = 'instalando') } }));
  return a;
}

test('la primera vez sale la ventana de bienvenida, que bloquea la herramienta; la segunda no', async ({ page }) => {
  await antigravityDePrueba(page, 'sin-sesion');
  await page.goto('/');
  await expect(ventana(page)).toBeVisible();
  await expect(ventana(page).getByRole('heading')).toHaveText('Te damos la bienvenida a PFG Audit');
  await expect(ventana(page).getByRole('list', { name: 'Paso 1 de 3' })).toBeVisible();
  // Modal: the bar behind it can't be used, and Escape doesn't close it.
  expect(await ventana(page).evaluate((d) => d.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(ventana(page)).toBeVisible();

  await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
  await ventana(page).getByRole('button', { name: 'Saltar el recorrido' }).click();
  await ventana(page).getByRole('button', { name: 'Lo haré más tarde' }).click();
  await expect(ventana(page)).toHaveCount(0);
  // Nothing under the bar pushes the tool down: the page itself doesn't scroll.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);

  await page.reload();
  await expect(page.getByRole('list', { name: 'Memorias abiertas' })).toBeAttached();
  await expect(ventana(page)).toHaveCount(0);
});

test('del recorrido, la ventana vuelve en Antigravity; «Lo haré más tarde» deja el aviso, que la reabre solo en Antigravity', async ({ page }) => {
  await antigravityDePrueba(page, 'sin-sesion');
  await page.goto('/');
  await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
  await expect(ventana(page).getByRole('list', { name: 'Paso 2 de 3' })).toBeVisible();
  await ventana(page).getByRole('button', { name: 'Empezar el recorrido' }).click();

  // The recorrido, over the memoria de ejemplo, with the window out of the way.
  const recorrido = page.getByRole('dialog', { name: 'Recorrido' });
  await expect(recorrido).toContainText('Paso 1 de 7');
  await expect(ventana(page)).toHaveCount(0);
  await recorrido.getByRole('button', { name: 'Saltar' }).click();

  await expect(ventana(page).getByRole('heading')).toHaveText('Conecta Antigravity');
  await expect(ventana(page).getByRole('list', { name: 'Paso 3 de 3' })).toBeVisible();
  await ventana(page).getByRole('button', { name: 'Lo haré más tarde' }).click();
  await expect(ventana(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Falta conectar Antigravity' }).click();
  await expect(ventana(page).getByRole('heading')).toHaveText('Conecta Antigravity');
  await expect(ventana(page).getByRole('list', { name: /Paso/ })).toHaveCount(0);
  await ventana(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(ventana(page)).toHaveCount(0);
});

test('sin agy, se instala al abrirse la ventana, sin llegar a Antigravity, y luego avanza sola hasta listo', async ({ page }) => {
  const antigravity = await antigravityDePrueba(page, 'no-instalado');
  const instalar = page.waitForRequest((r) => r.url().endsWith('/api/antigravity/instalar') && r.method() === 'POST');
  await page.goto('/');
  await expect(ventana(page).getByRole('heading')).toHaveText('Te damos la bienvenida a PFG Audit');
  await instalar;
  await expect(page.getByRole('button', { name: 'Instalando Antigravity…' })).toBeVisible();

  await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
  await ventana(page).getByRole('button', { name: 'Saltar el recorrido' }).click();
  const paso = ventana(page).locator('[aria-current="step"]');
  await expect(paso).toContainText('Instalar Antigravity');

  antigravity.estado = 'sin-sesion';
  await expect(paso).toContainText('Iniciar sesión con tu cuenta de Deusto');
  await expect(page.getByRole('button', { name: 'Falta conectar Antigravity' })).toBeVisible();
  const sesion = page.waitForRequest((r) => r.url().endsWith('/api/antigravity/sesion') && r.method() === 'POST');
  await paso.getByRole('button', { name: 'Iniciar sesión con tu cuenta de Deusto' }).click();
  await sesion;
  await expect(paso).toContainText('ventana de Antigravity');

  antigravity.estado = 'listo';
  await expect(ventana(page).getByRole('heading')).toHaveText('Antigravity está listo');
  await expect(ventana(page).locator('.pasos-antigravity .hecho')).toHaveCount(3);
  await ventana(page).getByRole('button', { name: 'Empezar a usar PFG Audit' }).click();
  await expect(ventana(page)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Antigravity está listo.' })).toBeVisible();
});

for (const [estado, paso, mensaje] of [
  ['sin-licencia', 'Comprobar tu licencia', 'no tiene licencia de Antigravity'],
  ['sin-modelo', 'Comprobar tu licencia', 'no tiene el modelo que usa la herramienta'],
  ['error', undefined, 'No se ha podido comprobar Antigravity'],
] as const) {
  test(`en ${estado}, la pantalla de Antigravity lo dice y deja volver a comprobar`, async ({ page }) => {
    const antigravity = await antigravityDePrueba(page, estado);
    await page.goto('/');
    await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
    await ventana(page).getByRole('button', { name: 'Saltar el recorrido' }).click();

    await expect(ventana(page).getByRole('status')).toContainText(mensaje);
    await expect(ventana(page).locator('[aria-current="step"]')).toHaveCount(paso ? 1 : 0);
    if (paso) await expect(ventana(page).locator('[aria-current="step"]')).toContainText(paso);

    antigravity.estado = 'listo';
    await ventana(page).getByRole('button', { name: 'Volver a comprobar' }).click();
    await expect(ventana(page).getByRole('heading')).toHaveText('Antigravity está listo');
  });
}
