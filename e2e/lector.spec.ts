import { expect, test } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';

test('cargar un PDF muestra su primera página en el lector', async ({ page }) => {
  const nombre = `memoria-${Date.now()}.pdf`;
  const pdf = await crearPdf([[['Texto de la primera página.']], [['Texto de la segunda página.']]]);

  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer: Buffer.from(pdf) });

  await expect(page.getByRole('button', { name: nombre })).toBeVisible();
  await expect(page.getByText('Página 1 de 2')).toBeVisible();
  await expect(page.getByText('Texto de la primera página.')).toBeVisible();

  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByText('Texto de la segunda página.')).toBeVisible();
});
