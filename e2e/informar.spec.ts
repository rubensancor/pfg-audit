import { expect, test, type Locator } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';

// Opens «Informar del problema» (or as it is called there) from where it is and gives its menu.
async function informar(desde: Locator, nombre = 'Informar del problema') {
  await desde.getByRole('button', { name: nombre }).or(desde.getByRole('menuitem', { name: nombre })).click();
  const menu = desde.page().getByRole('menu', { name: nombre });
  await expect(menu).toBeVisible();
  return menu;
}

// Once filled in: the menu asks the server for the entorno when it opens.
async function parametros(enlace: Locator) {
  await expect(enlace).toHaveAttribute('href', /^https:/);
  return new URL((await enlace.getAttribute('href'))!).searchParams;
}

test('desde la ayuda, el enlace de GitHub abre el formulario de problemas con la versión y el sistema rellenos', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ayuda' }).click();
  const menu = await informar(page.getByRole('menu', { name: 'Ayuda' }), 'Informar de un error');

  const github = menu.getByRole('menuitem', { name: /Abrir un issue en GitHub/ });
  await expect(github).toHaveAttribute('href', /^https:\/\/github\.com\/rubensancor\/pfg-audit\/issues\/new\?template=problema\.yml&/);
  const p = await parametros(github);
  expect(p.get('version')).toMatch(/^\d+\.\d+\.\d+$/);
  expect(p.get('agy')).toBe('1.5.18');
  expect(p.get('sistema')).toBeTruthy();
  expect(p.get('antigravity')).toBe('listo');
  expect(p.get('causa')).toBe('ninguna');
  await expect(menu.getByRole('menuitem', { name: /Escribir un correo/ })).toHaveAttribute('href', /^mailto:/);
  await expect(menu.getByRole('menuitem', { name: /Copiar los datos/ })).toBeVisible();
});

test('un fallo del modelo en el chat deja informar de él: causa y paso en GitHub, el error completo al copiar', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const error = 'Antigravity ha fallado: algo inesperado.';
  await page.route('**/api/memorias/*/hilos/*/mensajes', (r) => r.fulfill({ status: 502, json: { error, causa: 'otro' } }));
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: `informar-${Date.now()}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await crearPdf([[['Texto.']]])) });
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });
  await chat.getByRole('button', { name: 'Hilo nuevo', exact: true }).click();
  await chat.getByLabel('Mensaje').fill('¿Qué dice?');
  await chat.getByRole('button', { name: 'Enviar' }).click();

  const aviso = chat.getByRole('alert');
  await expect(aviso).toContainText(error);
  const menu = await informar(aviso);
  const p = await parametros(menu.getByRole('menuitem', { name: /Abrir un issue en GitHub/ }));
  expect([p.get('causa'), p.get('paso')]).toEqual(['otro', 'chat']);
  expect([...p.values()].join(' ')).not.toContain('inesperado');

  await menu.getByRole('menuitem', { name: /Copiar el error/ }).click();
  await expect(menu).toContainText('Copiado');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(error);
});

test.describe('la primera vez', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('si Antigravity no se puede comprobar, la bienvenida deja informar del problema con el paso de la bienvenida', async ({ page }) => {
    await page.route('**/api/antigravity', (r) => r.fulfill({ json: { estado: 'error', detalle: 'agy: fallo de red' } }));
    await page.goto('/');
    const ventana = page.getByRole('dialog', { name: 'Bienvenida' });
    await ventana.getByRole('button', { name: 'Empezar', exact: true }).click();
    await ventana.getByRole('button', { name: 'Saltar el recorrido' }).click();

    const menu = await informar(ventana);
    expect((await parametros(menu.getByRole('menuitem', { name: /Abrir un issue en GitHub/ }))).get('paso')).toBe('bienvenida');
  });
});
