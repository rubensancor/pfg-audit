import { expect, test, type Page } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';

test('cargar un PDF muestra su primera página en el lector', async ({ page }) => {
  const nombre = `memoria-${Date.now()}.pdf`;
  const pdf = await crearPdf([[['Texto de la primera página.']], [['Texto de la segunda página.']]]);

  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer: Buffer.from(pdf) });

  await expect(page.getByRole('listitem').filter({ hasText: nombre })).toBeVisible();
  await expect(page.getByText('Página 1 de 2')).toBeVisible();
  await expect(page.getByText('Texto de la primera página.')).toBeVisible();

  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByText('Texto de la segunda página.')).toBeVisible();
});

async function cargarEnLector(page: Page, paginas: string[][][]) {
  const nombre = `memoria-${Date.now()}-${Math.random()}.pdf`;
  await page.goto('/');
  const buffer = Buffer.from(await crearPdf(paginas));
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer });
  return nombre;
}

test('una memoria sin texto se rechaza y el lector explica por qué', async ({ page }) => {
  await cargarEnLector(page, [[], []]);

  await expect(page.getByRole('alert')).toContainText('Ninguna página tiene texto');
});

test('el lector avisa de qué páginas no tienen texto', async ({ page }) => {
  await cargarEnLector(page, [[['Introducción.']], [], [['Resultados.']], []]);

  await expect(page.getByRole('status')).toContainText('Páginas sin texto: 2, 4');
});

test('borrar una memoria la quita de la lista y cierra el lector', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Datos del estudiante.']]]);
  const enLista = page.getByRole('listitem').filter({ hasText: nombre });
  await expect(page.getByText('Datos del estudiante.')).toBeVisible();
  await expect(enLista).toHaveCount(1);

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: `Borrar ${nombre}` }).click();

  await expect(enLista).toHaveCount(0);
  await expect(page.getByText('Datos del estudiante.')).toHaveCount(0);
});
