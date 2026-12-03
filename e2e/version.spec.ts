import { expect, test, type Page } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';
import paquete from '../package.json' with { type: 'json' };

const ULTIMA = 'https://api.github.com/repos/rubensancor/pfg-audit/releases/latest';
const [mayor] = paquete.version.split('.').map(Number);
const NUEVA = `${mayor + 1}.0.0`;
const NOTAS = `https://github.com/rubensancor/pfg-audit/releases/tag/v${NUEVA}`;

// The latest version published on GitHub, as its API answers ('sin red': no answer); returns once the tab has handled it.
async function publicada(page: Page, version: string | 'sin red') {
  await page.route(ULTIMA, (r) =>
    version === 'sin red' ? r.abort('internetdisconnected') : r.fulfill({ json: { tag_name: `v${version}`, html_url: NOTAS } }),
  );
  const respondida = version === 'sin red' ? page.waitForEvent('requestfailed', (r) => r.url() === ULTIMA) : page.waitForResponse(ULTIMA);
  await page.goto('/');
  await respondida;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const pastilla = (page: Page) => page.getByRole('button', { name: 'Hay una versión nueva' });

async function abrirAviso(page: Page) {
  await pastilla(page).click();
  const aviso = page.getByRole('dialog', { name: 'Versión nueva' });
  await expect(aviso).toBeVisible();
  return aviso;
}

async function cargarMemoria(page: Page) {
  const pdf = Buffer.from(await crearPdf([[['Texto.']]]));
  await page.locator('input[type=file]').setInputFiles({ name: `version-${Date.now()}.pdf`, mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByRole('button', { name: 'Modo defensa', exact: true })).toBeVisible();
}

test('con una versión mayor publicada, avisa con un enlace a lo que cambia y deja actualizar', async ({ page }) => {
  await publicada(page, NUEVA);

  const aviso = await abrirAviso(page);

  await expect(aviso).toContainText(`Hay una versión nueva: ${NUEVA}`);
  await expect(aviso).toContainText(`Tienes la ${paquete.version}.`);
  await expect(aviso.getByRole('link', { name: 'Ver qué cambia' })).toHaveAttribute('href', NOTAS);
  await expect(aviso.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
});

test('con la misma versión o una menor publicada, no avisa', async ({ page }) => {
  for (const version of [paquete.version.replace(/-.*/, ''), '0.0.0']) {
    await publicada(page, version);
    await expect(pastilla(page)).toHaveCount(0);
    await page.unrouteAll();
  }
});

test('sin red, no avisa', async ({ page }) => {
  await publicada(page, 'sin red');

  await expect(pastilla(page)).toHaveCount(0);
});

test('en el modo defensa, «Actualizar» no se ofrece', async ({ page }) => {
  await publicada(page, NUEVA);
  await cargarMemoria(page);
  await page.getByRole('button', { name: 'Modo defensa', exact: true }).click();

  const aviso = await abrirAviso(page);

  await expect(aviso.getByRole('button', { name: 'Actualizar' })).toBeDisabled();
  await expect(aviso).toContainText('Podrás actualizar cuando acabe la defensa.');
});

test('con el agente respondiendo, «Actualizar» no se ofrece', async ({ page }) => {
  await publicada(page, NUEVA);
  await cargarMemoria(page);
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });
  await chat.getByRole('button', { name: 'Hilo nuevo', exact: true }).click();
  // The double answers this one slowly.
  await chat.getByLabel('Mensaje').fill('Contesta despacio');
  await chat.getByRole('button', { name: 'Enviar' }).click();

  const aviso = await abrirAviso(page);

  await expect(aviso.getByRole('button', { name: 'Actualizar' })).toBeDisabled();
  await expect(aviso).toContainText('Podrás actualizar cuando el agente acabe de responder.');
});

test('si actualizar falla, lo dice y deja informar del problema', async ({ page }) => {
  // On the shared server another test's agent may be answering, which turns «Actualizar» off and makes the server
  // refuse it: here the server is free and its update fails.
  await page.route('**/api/version', async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), ocupado: false } }));
  await page.route('**/api/actualizar', (r) => r.fulfill({ status: 500, json: { error: 'No se ha podido actualizar: sin espacio.' } }));
  await publicada(page, NUEVA);
  const aviso = await abrirAviso(page);

  await aviso.getByRole('button', { name: 'Actualizar' }).click();

  const fallo = aviso.getByRole('alert');
  await expect(fallo).toContainText('No se ha podido actualizar: sin espacio.');
  await expect(fallo.getByRole('button', { name: 'Informar del problema' })).toBeVisible();
  await expect(aviso.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
});
