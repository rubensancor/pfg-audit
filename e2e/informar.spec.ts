import { expect, test, type Locator, type Page } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';
import paquete from '../package.json' with { type: 'json' };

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

// Opens a new memoria and a hilo on it, and sends a message whose answer the test gives.
async function enviarConRespuesta(page: Page, respuesta: { status: number; json: object }) {
  await page.route('**/api/memorias/*/hilos/*/mensajes', (r) => r.fulfill(respuesta));
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: `informar-${Date.now()}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await crearPdf([[['Texto.']]])) });
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });
  await chat.getByRole('button', { name: 'Hilo nuevo', exact: true }).click();
  await chat.getByLabel('Mensaje').fill('Dame preguntas sobre esta página');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  return chat;
}

test('desde la ayuda, el enlace de GitHub abre el formulario de problemas con la versión y el sistema rellenos', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ayuda' }).click();
  const menu = await informar(page.getByRole('menu', { name: 'Ayuda' }), 'Informar de un error');

  const github = menu.getByRole('menuitem', { name: /Abrir un issue en GitHub/ });
  await expect(github).toHaveAttribute('href', /^https:\/\/github\.com\/rubensancor\/pfg-audit\/issues\/new\?template=problema\.yml&/);
  const p = await parametros(github);
  expect(p.get('version')).toBe(paquete.version);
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
  const chat = await enviarConRespuesta(page, { status: 502, json: { error, causa: 'otro' } });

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

test('si fallan las preguntas pedidas en el chat, su respuesta deja informar del fallo con el paso de las preguntas', async ({ page }) => {
  const aviso = 'No he podido proponer preguntas sobre la página 1: Antigravity no ha podido conectarse.';
  const chat = await enviarConRespuesta(page, { status: 201, json: { rol: 'chat', partes: [aviso], fallo: { causa: 'red', detalle: 'UNAVAILABLE' } } });

  const respuesta = chat.getByRole('listitem').filter({ hasText: aviso });
  const menu = await informar(respuesta);
  const p = await parametros(menu.getByRole('menuitem', { name: /Abrir un issue en GitHub/ }));
  expect([p.get('causa'), p.get('paso')]).toEqual(['red', 'preguntas']);
});

test('un fallo de cuota no deja informar: el responsable no puede hacer nada', async ({ page }) => {
  const error = 'Se ha agotado la cuota de Antigravity: espera a que se renueve y reinténtalo.';
  const chat = await enviarConRespuesta(page, { status: 502, json: { error, causa: 'cuota', detalle: 'RESOURCE_EXHAUSTED' } });

  await expect(chat.getByRole('alert')).toContainText(error);
  await expect(chat.getByRole('button', { name: 'Informar del problema' })).toHaveCount(0);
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
