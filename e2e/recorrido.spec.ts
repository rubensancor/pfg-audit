import { expect, test, type Page } from '@playwright/test';

const recorrido = (page: Page) => page.getByRole('dialog', { name: 'Recorrido' });
const siguiente = (page: Page) => recorrido(page).getByRole('button', { name: 'Siguiente' }).click();
const enLaPagina = (page: Page) => page.locator('.pagina');
const margen = (page: Page) => page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
const chat = (page: Page) => page.getByRole('complementary', { name: 'Chat con la memoria' });
const pestana = (page: Page) => page.getByRole('list', { name: 'Memorias abiertas' }).getByRole('listitem');
// The element the current step points at.
const ancla = (page: Page) => page.locator('[data-recorrido-actual]');

// Selects some text on the pages, once their text layer is there.
async function seleccionar(page: Page, texto: string) {
  await expect(enLaPagina(page).getByText(texto).first()).toBeVisible();
  await enLaPagina(page).getByText(texto).first().evaluate((el, texto) => {
    const nodo = el.firstChild!;
    const desde = nodo.textContent!.indexOf(texto);
    const rango = document.createRange();
    rango.setStart(nodo, desde);
    rango.setEnd(nodo, desde + texto.length);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(rango);
  }, texto);
}

// The whole recorrido on the memoria de ejemplo, doing what each step asks.
async function hacerElRecorrido(page: Page) {
  await expect(recorrido(page)).toContainText('Paso 1 de 7');
  await expect(pestana(page)).toHaveText(/Memoria de ejemplo/);
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'paginas');
  await seleccionar(page, 'Sistema de control');
  const barra = page.getByRole('toolbar', { name: 'Selección' });
  await expect(barra).toBeVisible();

  // Its buttons keep the selection, so the bar stays.
  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 2 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'barra');
  await barra.getByRole('button', { name: 'Preguntar al agente' }).click();
  // The message comes written.
  await expect(chat(page).getByRole('textbox', { name: 'Mensaje' })).toHaveValue(/preguntas/);
  const propuestas = margen(page).getByRole('article').filter({ has: page.getByRole('button', { name: 'Al guion' }) });
  const antes = await propuestas.count();
  await chat(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(chat(page).getByRole('log')).toContainText('Te propongo algunas');

  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 3 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'margen');
  expect(antes).toBeGreaterThan(0);
  await propuestas.first().getByRole('button', { name: 'Al guion' }).click();
  await expect(pestana(page)).toContainText('2');

  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 4 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'chat');
  await chat(page).getByRole('button', { name: 'Hilo nuevo' }).first().click();
  const mensaje = chat(page).getByRole('textbox', { name: 'Mensaje' });
  await expect(mensaje).not.toHaveValue('');
  await chat(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(chat(page).getByRole('log').getByRole('listitem')).toHaveCount(2);

  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 5 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'anotacion');
  await expect(ancla(page)).toBeVisible();

  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 6 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'defensa');
  await page.getByRole('button', { name: 'Modo defensa', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Modo defensa' })).toBeVisible();

  // It ends at the inicio, clicking the birrete, so the memoria isn't left open.
  await siguiente(page);
  await expect(recorrido(page)).toContainText('Paso 7 de 7');
  await expect(ancla(page)).toHaveAttribute('data-recorrido', 'inicio');
  await page.getByRole('button', { name: 'Inicio', exact: true }).click();
  await expect(recorrido(page)).toHaveCount(0);
  await expect(ancla(page)).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Memorias' })).toBeVisible();
}

const ventana = (page: Page) => page.getByRole('dialog', { name: 'Bienvenida' });

test.describe('la primera vez', () => {
  // Nothing remembered: the bienvenida opens, and the recorrido starts from it.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('el recorrido empieza desde la bienvenida, sobre la memoria de ejemplo, y funciona de principio a fin', async ({ page }) => {
    await page.goto('/');
    await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
    await ventana(page).getByRole('button', { name: 'Empezar el recorrido' }).click();
    await hacerElRecorrido(page);

    await ventana(page).getByRole('button', { name: 'Empezar a usar PFG Audit' }).click();
    await page.reload();
    await expect(pestana(page).first()).toBeVisible();
    await expect(recorrido(page)).toHaveCount(0);
    await expect(ventana(page)).toHaveCount(0);
  });

  for (const estado of ['no-instalado', 'sin-sesion'] as const) {
    test(`con Antigravity en ${estado}, el recorrido se puede hacer`, async ({ page }) => {
      await page.route('**/api/antigravity', (r) => r.fulfill({ json: { estado } }));
      await page.route('**/api/antigravity/instalar', (r) => r.fulfill({ json: { estado: 'instalando' } }));
      await page.goto('/');
      await ventana(page).getByRole('button', { name: 'Empezar', exact: true }).click();
      await ventana(page).getByRole('button', { name: 'Empezar el recorrido' }).click();

      await hacerElRecorrido(page);
    });
  }
});

test('«Saltar» cierra el recorrido', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ayuda' }).click();
  await page.getByRole('menu', { name: 'Ayuda' }).getByRole('menuitem', { name: 'Repetir el recorrido' }).click();
  await expect(recorrido(page)).toBeVisible();

  await recorrido(page).getByRole('button', { name: 'Saltar' }).click();
  await expect(recorrido(page)).toHaveCount(0);
  await expect(ancla(page)).toHaveCount(0);
});

test('el recorrido se repite desde el icono de ayuda, con la memoria de ejemplo como venía', async ({ page }) => {
  await page.goto('/');
  // The docente deletes the memoria de ejemplo, from the inicio.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('main').getByRole('button', { name: 'Borrar Memoria de ejemplo.pdf' }).click();
  await expect(page.getByRole('main').getByRole('button', { name: 'Borrar Memoria de ejemplo.pdf' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ayuda' }).click();
  await page.getByRole('menu', { name: 'Ayuda' }).getByRole('menuitem', { name: 'Repetir el recorrido' }).click();

  await expect(pestana(page)).toHaveText(/Memoria de ejemplo/);
  await hacerElRecorrido(page);
  // Repeated from the ayuda, it doesn't bring the bienvenida back.
  await expect(ventana(page)).toHaveCount(0);
});
