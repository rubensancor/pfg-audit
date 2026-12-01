import { expect, test, type Page } from '@playwright/test';
import { crearPdf } from '../tests/pdf.ts';

test('cargar un PDF muestra su primera página en el lector', async ({ page }) => {
  const nombre = `memoria-${Date.now()}.pdf`;
  const pdf = await crearPdf([[['Texto de la primera página.']], [['Texto de la segunda página.']]]);

  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer: Buffer.from(pdf) });

  await expect(page.getByRole('listitem').filter({ hasText: nombre })).toBeVisible();
  await expect(campoPagina(page)).toHaveValue('1');
  await expect(page.getByText('/ 2')).toBeVisible();
  await expect(enLaPagina(page).getByText('Texto de la primera página.')).toBeVisible();

  await enLaPagina(page).nth(1).scrollIntoViewIfNeeded();
  await expect(enLaPagina(page).getByText('Texto de la segunda página.')).toBeVisible();
});

// The rendered pages themselves (their pdf.js text layer), not the preguntas in the margin.
const enLaPagina = (page: Page) => page.locator('.pagina');
// A page's group in the list of the memoria's preguntas.
const grupo = (page: Page, numero: number) =>
  page.getByRole('complementary', { name: 'Preguntas y anotaciones' }).getByRole('region', { name: `Página ${numero}`, exact: true });
// A filter of the preguntas by estado, whose name ends in its count.
const filtro = (page: Page, nombre: string) =>
  page.getByRole('group', { name: 'Filtrar el margen' }).getByRole('button', { name: new RegExp(`^${nombre} \\d+$`) });
const campoPagina = (page: Page) => page.getByRole('textbox', { name: 'Página', exact: true });
// The size's menu, in the pill over the pages.
async function ajustar(page: Page, opcion: 'Ajustar al ancho' | 'Ajustar al alto') {
  await page.getByRole('button', { name: /^\d+ %$/ }).click();
  await page.getByRole('menuitemradio', { name: opcion }).click();
}

async function irALaPagina(page: Page, numero: number) {
  await campoPagina(page).fill(String(numero));
  await campoPagina(page).press('Enter');
}

async function cargarEnLector(page: Page, paginas: string[][][]) {
  const nombre = `memoria-${Date.now()}-${Math.random()}.pdf`;
  await page.goto('/');
  const buffer = Buffer.from(await crearPdf(paginas));
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer });
  return nombre;
}

// A memoria arrives without preguntas (ADR 0004). This gives the one open with nombre a pregunta per page
// with text, quoting its first paragraph, as the docente would create it, and reloads the reader to show them.
async function conUnaPreguntaPorPagina(page: Page, nombre: string) {
  await expect(page.getByRole('listitem').filter({ hasText: nombre })).toBeVisible();
  const memorias: { id: string; nombre: string }[] = await (await page.request.get('/api/memorias')).json();
  const { id } = memorias.find((m) => m.nombre === nombre)!;
  const { paginas }: { paginas: { numero: number; parrafos: string[] }[] } = await (await page.request.get(`/api/memorias/${id}`)).json();
  for (const { numero, parrafos } of paginas.filter((p) => p.parrafos.length)) {
    const pregunta = { ambito: 'parrafo', pagina: numero, cita: parrafos[0], motivo: 'explicacion', formulacion: `¿Qué quiere decir la página ${numero}?` };
    expect((await page.request.post(`/api/memorias/${id}/preguntas`, { data: pregunta })).ok()).toBe(true);
  }
  await page.reload();
}

// Asks for preguntas on page numero of the memoria open with nombre, as the docente would in a hilo;
// the model double proposes one, «¿Qué dice «…»?», quoting the page's first characters.
async function conUnaPropuesta(page: Page, nombre: string, numero: number) {
  await expect(page.getByRole('listitem').filter({ hasText: nombre })).toBeVisible();
  const memorias: { id: string; nombre: string }[] = await (await page.request.get('/api/memorias')).json();
  const { id } = memorias.find((m) => m.nombre === nombre)!;
  return proponerEnUnHilo(page, id, numero);
}

// Asks for preguntas on page pagina in a hilo and deletes the hilo, so the propuestas are left on their own.
async function proponerEnUnHilo(page: Page, id: string, pagina: number): Promise<{ id: string }[]> {
  const hilo = await (await page.request.post(`/api/memorias/${id}/hilos`, { data: {} })).json();
  const res = await page.request.post(`/api/memorias/${id}/hilos/${hilo.id}/mensajes`, { data: { mensaje: 'Dame preguntas sobre esta página', pagina } });
  expect(res.ok()).toBe(true);
  expect((await page.request.delete(`/api/memorias/${id}/hilos/${hilo.id}`)).ok()).toBe(true);
  return (await res.json()).preguntas;
}

async function cargarConPreguntas(page: Page, paginas: string[][][]) {
  const nombre = await cargarEnLector(page, paginas);
  await conUnaPreguntaPorPagina(page, nombre);
  return nombre;
}

test('una memoria recién cargada no tiene preguntas y el margen explica cómo crearlas o pedirlas', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Texto de la primera página.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  await expect(margen).toContainText('Aún no hay preguntas');
  await expect(margen).toContainText('«Crear pregunta»');
  await expect(margen).toContainText('pídeselas al agente en un hilo');
  await expect(margen.getByRole('article')).toHaveCount(0);
  // The current page keeps its group, highlighted, even without preguntas.
  await expect(grupo(page, 1)).toHaveAttribute('aria-current', 'location');
  await expect(margen.getByText(/Generando|No se han podido generar/)).toHaveCount(0);
  await expect(margen.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);

  await conUnaPropuesta(page, nombre, 1);
  await page.reload();
  await expect(margen.getByRole('article')).toHaveCount(1);
  await expect(margen).not.toContainText('Aún no hay preguntas');
});

test('una memoria sin texto se rechaza y el lector explica por qué', async ({ page }) => {
  await cargarEnLector(page, [[], []]);

  await expect(page.getByRole('alert')).toContainText('Ninguna página tiene texto');
});

test('el lector avisa de qué páginas no tienen texto', async ({ page }) => {
  await cargarEnLector(page, [[['Introducción.']], [], [['Resultados.']], []]);

  await expect(page.getByRole('status').filter({ hasText: 'Páginas sin texto' })).toContainText('Páginas sin texto: 2, 4');
});

test('el lector dice si Antigravity está listo y deja volver a comprobarlo', async ({ page }) => {
  await page.goto('/');
  const estado = page.getByRole('status').filter({ hasText: 'Antigravity' });
  await expect(estado).toContainText('Antigravity está listo.');

  await estado.getByRole('button', { name: 'Volver a comprobar' }).click();

  await expect(estado).toContainText('Antigravity está listo.');
});

test('borrar una memoria la quita de la lista y cierra el lector', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Datos del estudiante.']]]);
  const enLista = page.getByRole('listitem').filter({ hasText: nombre });
  await expect(enLaPagina(page).getByText('Datos del estudiante.')).toBeVisible();
  await expect(enLista).toHaveCount(1);

  await page.getByRole('button', { name: 'Todas las memorias' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: `Borrar ${nombre}` }).click();

  await expect(enLista).toHaveCount(0);
  await expect(enLaPagina(page).getByText('Datos del estudiante.')).toHaveCount(0);
});

test('cerrar una pestaña no borra la memoria y se reabre desde «＋»', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Datos del estudiante.']]]);
  await expect(enLaPagina(page).getByText('Datos del estudiante.')).toBeVisible();

  await page.getByRole('button', { name: `Cerrar ${nombre}` }).click();
  await expect(enLaPagina(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Todas las memorias' }).click();
  await page.getByRole('dialog', { name: 'Todas las memorias' }).getByRole('button', { name: nombre }).filter({ hasNotText: 'Borrar' }).click();
  await expect(enLaPagina(page).getByText('Datos del estudiante.')).toBeVisible();
});

// The tab of the memoria with nombre in the top bar.
const pestana = (page: Page, nombre: string) =>
  page.getByRole('list', { name: 'Memorias abiertas' }).getByRole('listitem').filter({ hasText: nombre });
// The inicio view: all the memorias and the drop zone, headed «Memorias».
const inicio = (page: Page) => page.getByRole('heading', { name: 'Memorias', level: 2 });
const irAlInicio = (page: Page) => page.getByRole('button', { name: 'Inicio' }).click();
// The tab's own button, not its ×.
const irALaPestana = (page: Page, nombre: string) =>
  pestana(page, nombre).getByRole('button', { name: nombre }).filter({ hasNotText: '×' }).click();

// Loads two memorias, «Uno.» and then «Dos.», leaving both as tabs and the second one in view.
async function dosPestanas(page: Page) {
  const primera = await cargarEnLector(page, [[['Uno.']]]);
  await expect(enLaPagina(page).getByText('Uno.')).toBeVisible();
  const segunda = `memoria-${Date.now()}-${Math.random()}-b.pdf`;
  await page.locator('input[type=file]').setInputFiles({ name: segunda, mimeType: 'application/pdf', buffer: Buffer.from(await crearPdf([[['Dos.']]])) });
  await expect(enLaPagina(page).getByText('Dos.')).toBeVisible();
  return [primera, segunda];
}

test('las pestañas abiertas reaparecen al recargar', async ({ page }) => {
  const [primera, segunda] = await dosPestanas(page);

  await page.reload();

  await expect(pestana(page, primera)).toBeVisible();
  await expect(pestana(page, segunda)).toBeVisible();
  await expect(enLaPagina(page).getByText('Dos.')).toBeVisible();
});

test('sin memoria abierta se ven todas las memorias y la zona para soltar', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Uno.']]]);
  await page.getByRole('button', { name: `Cerrar ${nombre}` }).click();

  await expect(inicio(page)).toBeVisible();
  await expect(page.getByText('Suelta aquí el PDF de una memoria')).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: nombre })).toContainText('0 en el guion');
});

test('el icono «Inicio» muestra el inicio sin cerrar las pestañas, y ninguna queda como actual', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Uno.']]]);
  await expect(enLaPagina(page).getByText('Uno.')).toBeVisible();

  await irAlInicio(page);

  await expect(inicio(page)).toBeVisible();
  await expect(enLaPagina(page)).toHaveCount(0);
  await expect(pestana(page, nombre)).toBeVisible();
  await expect(pestana(page, nombre)).toHaveAttribute('aria-current', 'false');
});

test('desde el inicio, pulsar una pestaña vuelve a esa memoria como estaba', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Uno.']]]);
  await defensa(page).click();
  await expect(hoja(page)).toBeVisible();
  await irAlInicio(page);
  await expect(inicio(page)).toBeVisible();

  await irALaPestana(page, nombre);

  await expect(pestana(page, nombre)).toHaveAttribute('aria-current', 'true');
  await expect(defensa(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(inicio(page)).toHaveCount(0);
});

test('quien recarga estando en el inicio sigue en el inicio, con sus pestañas', async ({ page }) => {
  const [primera, segunda] = await dosPestanas(page);
  await irAlInicio(page);
  await expect(inicio(page)).toBeVisible();

  await page.reload();

  await expect(pestana(page, primera)).toBeVisible();
  await expect(pestana(page, segunda)).toBeVisible();
  await expect(inicio(page)).toBeVisible();
  await expect(enLaPagina(page)).toHaveCount(0);
});

test('cerrar una pestaña estando en el inicio deja el inicio', async ({ page }) => {
  const [primera, segunda] = await dosPestanas(page);
  await irAlInicio(page);

  await page.getByRole('button', { name: `Cerrar ${segunda}` }).click();

  await expect(pestana(page, segunda)).toHaveCount(0);
  await expect(pestana(page, primera)).toHaveAttribute('aria-current', 'false');
  await expect(inicio(page)).toBeVisible();
});

test('cerrar la pestaña que se está leyendo lleva a la última abierta', async ({ page }) => {
  const [primera, segunda] = await dosPestanas(page);
  await irAlInicio(page);
  await irALaPestana(page, primera);
  await expect(enLaPagina(page).getByText('Uno.')).toBeVisible();

  await page.getByRole('button', { name: `Cerrar ${primera}` }).click();

  await expect(pestana(page, segunda)).toHaveAttribute('aria-current', 'true');
  await expect(enLaPagina(page).getByText('Dos.')).toBeVisible();
});

test('soltar un PDF en cualquier parte de la ventana lo carga', async ({ page }) => {
  await page.goto('/');
  const bytes = [...(await crearPdf([[['Soltado.']]]))];
  const datos = await page.evaluateHandle((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], `soltada-${Date.now()}.pdf`, { type: 'application/pdf' }));
    return dt;
  }, bytes);

  await page.getByRole('status').filter({ hasText: 'Antigravity' }).dispatchEvent('drop', { dataTransfer: datos });

  await expect(enLaPagina(page).getByText('Soltado.')).toBeVisible();
});

// The server's answers about Antigravity, set by the test; the bienvenida asks again by itself.
async function antigravityDePrueba(page: Page, inicial: string) {
  const a = { estado: inicial };
  await page.route('**/api/antigravity', (r) => r.fulfill({ json: a }));
  await page.route('**/api/antigravity/instalar', (r) => r.fulfill({ json: { estado: (a.estado = 'instalando') } }));
  return a;
}

test('sin agy, la bienvenida lo instala, pide iniciar sesión al acabar y ve la sesión sola', async ({ page }) => {
  const antigravity = await antigravityDePrueba(page, 'no-instalado');
  await page.goto('/');
  const bienvenida = page.getByRole('region', { name: 'Bienvenida' });
  const paso = bienvenida.locator('[aria-current="step"]');

  await expect(paso).toHaveText('Preparando Antigravity…');
  await expect(bienvenida.getByRole('status')).toContainText('Instalando Antigravity');
  // The old warning is gone.
  await expect(page.getByText(/ejecuta agy|instálalo/i)).toHaveCount(0);

  antigravity.estado = 'sin-sesion';
  await expect(paso).toHaveText('Inicia sesión');
  const sesion = page.waitForRequest((r) => r.url().endsWith('/api/antigravity/sesion') && r.method() === 'POST');
  await bienvenida.getByRole('button', { name: 'Iniciar sesión con tu cuenta de Deusto' }).click();
  await sesion;
  await expect(bienvenida.getByRole('status')).toContainText('ventana de Antigravity');

  antigravity.estado = 'listo';
  await expect(paso).toHaveText('Listo');
  await expect(bienvenida.locator('.hecho')).toHaveText(['Preparando Antigravity…', 'Inicia sesión', 'Comprobando tu licencia']);
  await bienvenida.getByRole('button', { name: 'Cerrar' }).click();
  await expect(bienvenida).toBeHidden();
});

for (const [estado, paso, mensaje] of [
  ['sin-licencia', 'Comprobando tu licencia', 'no tiene licencia de Antigravity'],
  ['sin-modelo', 'Comprobando tu licencia', 'no tiene el modelo que usa la herramienta'],
  ['error', undefined, 'No se ha podido comprobar Antigravity'],
] as const) {
  test(`la bienvenida en ${estado} lo dice y deja volver a comprobar`, async ({ page }) => {
    const antigravity = await antigravityDePrueba(page, estado);
    await page.goto('/');
    const bienvenida = page.getByRole('region', { name: 'Bienvenida' });

    await expect(bienvenida.getByRole('status')).toContainText(mensaje);
    await expect(bienvenida.locator('[aria-current="step"]')).toHaveText(paso ? [paso] : []);

    antigravity.estado = 'listo';
    await bienvenida.getByRole('button', { name: 'Volver a comprobar' }).click();
    await expect(bienvenida.getByRole('status')).toContainText('Antigravity está listo');
  });
}

test('con Antigravity listo desde el principio, no sale la bienvenida', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('status').filter({ hasText: 'Antigravity está listo.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bienvenida' })).toHaveCount(0);
});

test('cada pregunta aparece en el grupo de su página, con su motivo, y el grupo actual sigue a la página', async ({ page }) => {
  await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  await expect(grupo(page, 1).getByRole('article')).toHaveText([/¿Qué quiere decir la página 1\?/]);
  await expect(grupo(page, 1).getByRole('article').getByText('Explicación')).toBeVisible();
  await expect(grupo(page, 2).getByRole('article')).toHaveText([/¿Qué quiere decir la página 2\?/]);
  await expect(grupo(page, 1)).toHaveAttribute('aria-current', 'location');
  await expect(margen.locator('[aria-current]')).toHaveCount(1);
  await expect(page.getByText('estás aquí')).toHaveCount(0);

  await enLaPagina(page).nth(1).scrollIntoViewIfNeeded();
  await expect(grupo(page, 2)).toHaveAttribute('aria-current', 'location');
  await expect(grupo(page, 2)).toBeInViewport();
  await expect(grupo(page, 1)).not.toHaveAttribute('aria-current');
  await expect(margen.locator('[aria-current]')).toHaveCount(1);
});

test('mover la lista de preguntas a mano la deja quieta hasta el siguiente scroll de la página', async ({ page }) => {
  const paginas = Array.from({ length: 10 }, (_, i) => [[`Texto de la página ${i + 1}.`]]);
  await cargarConPreguntas(page, paginas);
  const lista = page.locator('.margen .lista');
  await expect(grupo(page, 10).getByRole('article')).toHaveCount(1);

  await irALaPagina(page, 5);
  await expect(grupo(page, 5).getByRole('heading')).toBeInViewport();
  const antes = await lista.evaluate((el) => el.scrollTop);
  await lista.hover();
  await page.mouse.wheel(0, -100);
  await expect.poll(() => lista.evaluate((el) => el.scrollTop)).toBeLessThan(antes);
  const movida = await lista.evaluate((el) => el.scrollTop);

  // A selection changes the page without scrolling it.
  await enLaPagina(page).getByText('Texto de la página 6.').evaluate((el) => {
    const rango = document.createRange();
    rango.selectNodeContents(el);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(rango);
  });
  await expect(grupo(page, 6)).toHaveAttribute('aria-current', 'location');
  await page.waitForTimeout(300);
  expect(await lista.evaluate((el) => el.scrollTop)).toBe(movida);

  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await irALaPagina(page, 8);
  await expect(grupo(page, 8)).toHaveAttribute('aria-current', 'location');
  await expect(grupo(page, 8).getByRole('heading')).toBeInViewport();
});

test('pulsar una pregunta lleva a su cita en la página', async ({ page }) => {
  await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']], [['Tres.']]]);
  await expect(grupo(page, 2).getByRole('article')).toHaveCount(1);

  await grupo(page, 2).getByText('¿Qué quiere decir la página 2?').click();

  await expect(campoPagina(page)).toHaveValue('2');
  await expect(enLaPagina(page).nth(1).locator('.marca')).toBeInViewport();
});

test('la cita de una pregunta se resalta en su página, aunque cruce un guion de fin de línea', async ({ page }) => {
  await cargarConPreguntas(page, [[['Los resultados con el algo-', 'ritmo propuesto mejoran.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  await expect(margen.getByText('¿Qué quiere decir la página 1?')).toBeVisible();

  // A band per line, each over its line's words.
  const bandas = enLaPagina(page).locator('.marca rect');
  await expect(bandas).toHaveCount(2);
  for (const [i, linea] of ['Los resultados con el algo-', 'ritmo propuesto mejoran.'].entries()) {
    const banda = (await bandas.nth(i).boundingBox())!;
    const palabras = (await enLaPagina(page).getByText(linea).boundingBox())!;
    for (const lado of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(banda[lado] - palabras[lado])).toBeLessThan(4);
  }
});

test('arrastrar la selección fuera de las palabras la deja en la letra más cercana, no al final de la página', async ({ page }) => {
  const [primera, segunda] = ['Primera línea del primer párrafo, larga de verdad.', 'Segunda línea del primer párrafo, larga también.'];
  await cargarEnLector(page, [[[primera, segunda, 'Tercera línea del primer párrafo.'], ['Segundo párrafo.'], ['Tercer párrafo.']]]);
  const caja = async (texto: string) => (await enLaPagina(page).getByText(texto).boundingBox())!;
  const [uno, dos, tres, siguiente] = [await caja(primera), await caja(segunda), await caja('Tercera línea'), await caja('Segundo párrafo.')];
  const pagina = (await enLaPagina(page).boundingBox())!;
  const seleccion = () => page.evaluate(() => document.getSelection()!.toString());
  async function arrastrar(x: number, y: number) {
    // Pressing on a selection would drag its text instead.
    await page.evaluate(() => document.getSelection()!.removeAllRanges());
    await page.mouse.move(uno.x + 1, uno.y + uno.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  }

  // To the right margin, beside the second line: up to the end of that line.
  await arrastrar(pagina.x + pagina.width - 8, dos.y + dos.height / 2);
  await expect.poll(seleccion).toMatch(/también\.$/);
  expect(await seleccion()).not.toContain('Tercera');

  // Into the blank under the paragraph, nearer its last line: up to that line, not into the next paragraph.
  await arrastrar(tres.x + 40, tres.y + tres.height + (siguiente.y - tres.y - tres.height) / 4);
  await expect.poll(seleccion).toContain('Tercera');
  expect(await seleccion()).not.toContain('Segundo párrafo');
});

// The class, not the colour: the colour is the stylesheet's, the motivo is what the docente reads.
test('el resaltado de una cita lleva el motivo de su pregunta y distingue la pregunta en el guion', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Texto de la primera página.']]]);
  await conUnaPropuesta(page, nombre, 1);
  await page.reload();
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const resaltado = enLaPagina(page).locator('.marca');
  await expect(resaltado).toHaveClass(/\bm-explicacion\b/);
  await expect(resaltado).not.toHaveClass(/\ben-guion\b/);

  await margen.getByRole('button', { name: 'Al guion' }).click();
  await expect(resaltado).toHaveClass(/\bm-explicacion\b/);
  await expect(resaltado).toHaveClass(/\ben-guion\b/);
});

test('el margen no lleva leyenda de motivos: cada pregunta ya nombra el suyo', async ({ page }) => {
  await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  await expect(margen.getByRole('article')).toHaveCount(2);
  await expect(margen.getByRole('list', { name: 'Motivos' })).toHaveCount(0);
  await expect(margen.locator('article .motivo.m-explicacion .punto')).toHaveCount(2);
  await expect(margen.getByRole('article').locator('.motivo')).toHaveText(['Explicación', 'Explicación']);
});

test('una propuesta va al guion o se descarta, una descartada vuelve al guion, y la portada cuenta las del guion', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Texto de la primera página.']]]);
  await conUnaPropuesta(page, nombre, 1);
  await page.reload();
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const enLista = page.getByRole('listitem').filter({ hasText: nombre });
  const pregunta = margen.getByRole('article');
  await expect(pregunta).toContainText('Propuesta');
  await expect(enLista).toContainText('0 en el guion');
  await expect(pregunta.getByRole('button', { name: /Al guion|Descartar|Borrar/ })).toHaveText(['Al guion', 'Descartar']);

  await pregunta.getByRole('button', { name: 'Al guion' }).click();
  await expect(pregunta).toContainText('En el guion');
  await expect(enLista).toContainText('1 en el guion');
  // Come from a propuesta, it is discarded, not deleted.
  await expect(pregunta.getByRole('button', { name: /Al guion|Descartar|Borrar/ })).toHaveText(['Descartar']);

  await pregunta.getByRole('button', { name: 'Editar' }).click();
  await pregunta.getByLabel('Formulación').fill('¿Qué significa esa frase?');
  await pregunta.getByRole('button', { name: 'Añadir repregunta' }).click();
  await pregunta.getByLabel('Repregunta 1').fill('¿Y en tu caso?');
  await pregunta.getByRole('button', { name: 'Guardar' }).click();
  await expect(pregunta.getByText('¿Qué significa esa frase?')).toBeVisible();
  await expect(pregunta.getByRole('list', { name: 'Repreguntas' })).toHaveText('¿Y en tu caso?');

  await pregunta.getByRole('button', { name: 'Descartar' }).click();
  await expect(enLista).toContainText('0 en el guion');
  await expect(pregunta).toHaveCount(0);
  await filtro(page, 'Descartadas').click();
  await expect(pregunta).toContainText('¿Qué significa esa frase?');
  await expect(pregunta.getByRole('button', { name: /Al guion|Descartar|Borrar/ })).toHaveText(['Al guion']);

  await pregunta.getByRole('button', { name: 'Al guion' }).click();
  await expect(pregunta).toHaveCount(0);
  await expect(enLista).toContainText('1 en el guion');
  await filtro(page, 'En el guion').click();
  await expect(pregunta).toContainText('¿Qué significa esa frase?');
});

test('una pregunta propia nace en el guion, sin elegirla, y se borra', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Texto de la primera página.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const enLista = page.getByRole('listitem').filter({ hasText: nombre });
  const pregunta = margen.getByRole('article');
  await expect(pregunta).toContainText('Propia');
  await expect(pregunta).toContainText('En el guion');
  await expect(enLista).toContainText('1 en el guion');
  await expect(pregunta.getByRole('button', { name: /Al guion|Descartar|Borrar/ })).toHaveText(['Borrar']);

  await pregunta.getByRole('button', { name: 'Borrar' }).click();
  await expect(pregunta).toHaveCount(0);
  await expect(enLista).toContainText('0 en el guion');
  await page.reload();
  await expect(margen.getByRole('article')).toHaveCount(0);
});

test('el docente pide un borrador de formulación y contexto, lo descarta, y otro lo edita y lo guarda', async ({ page }) => {
  await cargarConPreguntas(page, [[['Texto de la primera página.']]]);
  const pregunta = page.getByRole('complementary', { name: 'Preguntas y anotaciones' }).getByRole('article');
  await expect(pregunta).toContainText('¿Qué quiere decir la página 1?');

  await pregunta.getByRole('button', { name: 'Editar' }).click();
  await expect(pregunta.getByLabel('Contexto')).toHaveValue('');
  await pregunta.getByLabel('Formulación').fill('¿Qué explica la página 1?');
  await pregunta.getByRole('button', { name: 'Pedir un borrador' }).click();
  await expect(pregunta.getByLabel('Formulación')).toHaveValue('Borrador: ¿qué quiere decir la página 1?');
  await expect(pregunta.getByLabel('Contexto')).toHaveValue('Sin hilo: en la página 1 lo explicas [p. 1].');

  // Discarded, the form goes back to what the docente had written, though unsaved.
  await pregunta.getByRole('button', { name: 'Descartar el borrador' }).click();
  await expect(pregunta.getByLabel('Formulación')).toHaveValue('¿Qué explica la página 1?');
  await expect(pregunta.getByLabel('Contexto')).toHaveValue('');

  await pregunta.getByRole('button', { name: 'Pedir un borrador' }).click();
  await expect(pregunta.getByRole('button', { name: 'Descartar el borrador' })).toBeVisible();
  await pregunta.getByLabel('Contexto').fill('En la página 1 explicas el texto.');
  await pregunta.getByRole('button', { name: 'Guardar' }).click();
  await expect(pregunta.getByText('Borrador: ¿qué quiere decir la página 1?')).toBeVisible();
  await expect(pregunta.getByText('En la página 1 explicas el texto.')).toBeVisible();

  await page.reload();
  await expect(pregunta.getByText('En la página 1 explicas el texto.')).toBeVisible();
});

test('los filtros cuentan las preguntas de cada estado y muestran solo las de ese estado', async ({ page }) => {
  // Each page starts differently: a propuesta never repeats another's cita.
  const nombre = await cargarConPreguntas(page, [[['Primera página.']], [['Segunda página.']], [['Tercera página.']]]);
  for (const n of [2, 3]) await conUnaPropuesta(page, nombre, n);
  await page.reload();
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const filtros = margen.getByRole('group', { name: 'Filtrar el margen' }).getByRole('button');
  await expect(margen.getByRole('article')).toHaveCount(5);
  await expect(filtros).toHaveText(['Todas 5', 'En el guion 3', 'Propuestas 2', 'Anotaciones 0', 'Hilos 0', 'Descartadas 0']);
  await expect(filtro(page, 'Todas')).toHaveAttribute('aria-pressed', 'true');

  await grupo(page, 2).getByRole('article').filter({ hasText: '¿Qué dice' }).getByRole('button', { name: 'Al guion' }).click();
  await grupo(page, 3).getByRole('article').filter({ hasText: '¿Qué dice' }).getByRole('button', { name: 'Descartar' }).click();
  await expect(filtros).toHaveText(['Todas 4', 'En el guion 4', 'Propuestas 0', 'Anotaciones 0', 'Hilos 0', 'Descartadas 1']);
  await expect(margen.getByRole('article')).toHaveCount(4);

  await filtro(page, 'Propuestas').click();
  await expect(filtro(page, 'Propuestas')).toHaveAttribute('aria-pressed', 'true');
  await expect(margen.getByRole('article')).toHaveCount(0);
  await filtro(page, 'Descartadas').click();
  await expect(margen.getByRole('article')).toHaveText([/¿Qué dice «Tercera pá»\?/]);
  await filtro(page, 'En el guion').click();
  await expect(margen.getByRole('article')).toHaveCount(4);
});

// The memoria open with nombre, its preguntas propias in the guion; the one on page conHilo gets a hilo with one exchange.
async function recargarConHilo(page: Page, nombre: string, conHilo?: number) {
  const memorias: { id: string; nombre: string }[] = await (await page.request.get('/api/memorias')).json();
  const { id } = memorias.find((m) => m.nombre === nombre)!;
  const { preguntas }: { preguntas: { id: string; pagina: number }[] } = await (await page.request.get(`/api/memorias/${id}/preguntas`)).json();
  const ligada = preguntas.find((p) => p.pagina === conHilo);
  if (ligada) {
    const hilo = await (await page.request.post(`/api/memorias/${id}/hilos`, { data: { pregunta: ligada.id } })).json();
    await page.request.post(`/api/memorias/${id}/hilos/${hilo.id}/mensajes`, { data: { mensaje: '¿Dónde lo justifica?', pagina: conHilo } });
  }
  await page.reload();
}

const hoja = (page: Page) => page.getByRole('region', { name: 'Modo defensa' });
// The switch into and out of the modo defensa, in the pill over the pages.
const defensa = (page: Page) => page.getByRole('button', { name: 'Modo defensa', exact: true });

test('«Ver el guion» y su diálogo ya no existen: el interruptor lleva al modo defensa, con las del guion en orden de lectura', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  await recargarConHilo(page, nombre);

  await expect(page.getByRole('button', { name: 'Ver el guion' })).toHaveCount(0);
  await expect(defensa(page)).toHaveAttribute('aria-pressed', 'false');
  await defensa(page).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(defensa(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(hoja(page).getByRole('heading', { name: nombre })).toBeVisible();
  const preguntas = hoja(page).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) });
  await expect(preguntas).toHaveCount(2);
  await expect(preguntas.first()).toContainText('Explicación · p. 1');
  await expect(preguntas.first()).toContainText('Texto de la primera página.');
  await expect(preguntas.first()).toContainText('¿Qué quiere decir la página 1?');
  await expect(preguntas.nth(1)).toContainText('¿Qué quiere decir la página 2?');
  // Only apuntes are written in the modo defensa: no margin, no chat, no forms of the preguntas.
  await expect(page.getByRole('complementary', { name: 'Preguntas y anotaciones' })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Chat con la memoria' })).toHaveCount(0);
  await expect(hoja(page).getByRole('textbox')).toHaveCount(3);
  await expect(hoja(page).getByRole('button', { name: /Al guion|Descartar|Borrar|Editar/ })).toHaveCount(0);
});

test('en el modo defensa, elegir una pregunta lleva la memoria a su cita resaltada, y su hilo se lee sin poder escribir', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Dos.']], [['Texto de la tercera página.']]]);
  await recargarConHilo(page, nombre, 3);
  await defensa(page).click();
  await expect(campoPagina(page)).toHaveValue('1');

  const tercera = hoja(page).getByRole('listitem').filter({ hasText: '¿Qué quiere decir la página 3?' });
  await tercera.getByText('¿Qué quiere decir la página 3?').click();

  await expect(campoPagina(page)).toHaveValue('3');
  await expect(enLaPagina(page).nth(2).locator('.marca.actual')).toBeInViewport();
  await expect(enLaPagina(page).locator('.marca.actual')).toHaveCount(1);

  await tercera.getByText('Hilo · 2 mensajes · solo lectura').click();
  const hilo = tercera.getByRole('log', { name: 'Hilo de la pregunta' });
  await expect(hilo).toContainText('¿Dónde lo justifica?');
  await expect(hilo).toContainText('Lo explica en la última página');
  await expect(tercera.getByRole('textbox', { name: 'Mensaje' })).toHaveCount(0);
  await expect(tercera.getByRole('button', { name: 'Enviar' })).toHaveCount(0);
  await expect(hilo.getByRole('button', { name: 'Ir a la página 3' })).toBeVisible();
});

test('en el modo defensa, las anotaciones van en el guion en orden de lectura, sin número ni apunte, y llevan la memoria a su cita', async ({ page }) => {
  await cargarConPreguntas(page, [[['Elegimos PostgreSQL frente a MongoDB.']], [['El sistema escala bien.']]]);
  await anotar(page, 'MongoDB');
  await defensa(page).click();

  const entradas = hoja(page).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) });
  await expect(entradas).toHaveCount(3);
  await expect(entradas.nth(0)).toContainText('1 · Explicación · p. 1');
  await expect(entradas.nth(1)).toContainText('Anotación · p. 1');
  await expect(entradas.nth(1).locator('blockquote')).toHaveText('MongoDB');
  await expect(entradas.nth(1).getByRole('textbox')).toHaveCount(0);
  await expect(entradas.nth(2)).toContainText('2 · Explicación · p. 2');

  await entradas.nth(1).getByText('Anotación · p. 1').click();

  await expect(enLaPagina(page).first().locator('.marca.anotacion.actual')).toHaveCount(1);
  await expect(enLaPagina(page).locator('.marca.actual')).toHaveCount(1);
});

test('en el modo defensa, los apuntes se guardan solos y siguen ahí al salir y volver y al recargar', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Texto de la primera página.']]]);
  await recargarConHilo(page, nombre);
  await defensa(page).click();

  await hoja(page).getByRole('textbox', { name: 'Apunte general' }).fill('Expone con soltura.');
  await expect(hoja(page).getByText('Guardado')).toHaveCount(1);
  // Left before the save's wait is over: it is saved on leaving, and coming back waits for that save, however slow.
  await page.route('**/apunte', async (ruta) => {
    await new Promise((r) => setTimeout(r, 1000));
    await ruta.fallback();
  });
  await hoja(page).getByRole('textbox', { name: 'Apunte', exact: true }).fill('Lo explica con sus palabras.');
  await defensa(page).click();
  await defensa(page).click();
  await expect(hoja(page).getByRole('textbox', { name: 'Apunte', exact: true })).toHaveValue('Lo explica con sus palabras.');
  await page.reload();

  await expect(hoja(page).getByRole('textbox', { name: 'Apunte general' })).toHaveValue('Expone con soltura.');
  await expect(hoja(page).getByRole('textbox', { name: 'Apunte', exact: true })).toHaveValue('Lo explica con sus palabras.');
});

test('el guion impreso es la hoja entera, sin la memoria, los hilos ni los controles, y un hueco donde no hay apunte', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  await recargarConHilo(page, nombre, 2);
  await defensa(page).click();
  await hoja(page).getByRole('textbox', { name: 'Apunte', exact: true }).first().fill('Lo explica con sus palabras.');
  await expect(hoja(page).getByText('Guardado')).toHaveCount(1);
  await page.emulateMedia({ media: 'print' });

  await expect(enLaPagina(page).first()).toBeHidden();
  await expect(defensa(page)).toBeHidden();
  await expect(campoPagina(page)).toBeHidden();
  await expect(hoja(page).getByText(/Hilo · \d+ mensajes/)).toBeHidden();
  // Hidden textboxes leave the accessibility tree, so they are found by their tag.
  await expect(hoja(page).locator('textarea')).toHaveCount(3);
  for (const campo of await hoja(page).locator('textarea').all()) await expect(campo).toBeHidden();

  const preguntas = hoja(page).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) });
  await expect(preguntas.first().getByText('Texto de la primera página.')).toBeVisible();
  await expect(preguntas.first().getByRole('paragraph').filter({ hasText: 'Lo explica con sus palabras.' })).toBeVisible();
  // Without an apunte, a gap to write by hand.
  const hueco = await preguntas.nth(1).locator('.impreso').boundingBox();
  expect(hueco!.height).toBeGreaterThan(40);

  await page.pdf({ path: process.env.GUION_IMPRESO ?? test.info().outputPath('guion-impreso.pdf') });
});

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

// The bar that appears beside the text selected on the pages.
const barra = (page: Page) => page.getByRole('toolbar', { name: 'Selección' });

test('al seleccionar texto aparece la barra junto a él, se alcanza con el teclado y desaparece al quitar la selección', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await expect(enLaPagina(page).getByText('PostgreSQL')).toBeVisible();
  await expect(barra(page)).toHaveCount(0);

  await seleccionar(page, 'PostgreSQL');
  await expect(barra(page)).toBeVisible();
  for (const nombre of ['Anotar', 'Preguntar al agente', 'Crear pregunta'])
    await expect(barra(page).getByRole('button', { name: nombre, exact: true })).toBeVisible();
  // Beside the selection: just under it, from where it starts.
  const texto = await page.evaluate(() => document.getSelection()!.getRangeAt(0).getBoundingClientRect().toJSON());
  const caja = (await barra(page).boundingBox())!;
  expect(caja.y).toBeGreaterThanOrEqual(texto.bottom);
  expect(caja.y).toBeLessThan(texto.bottom + 40);
  expect(Math.abs(caja.x - texto.left)).toBeLessThan(40);

  // Selected with the mouse, as the docente does, the keyboard's next stop from the selection is the bar.
  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await expect(barra(page)).toHaveCount(0);
  await page.mouse.dblclick(texto.left + texto.width / 2, texto.top + texto.height / 2);
  await expect(barra(page)).toBeVisible();
  expect(await page.evaluate(() => document.getSelection()!.toString().trim())).toBe('PostgreSQL');
  await page.keyboard.press('Tab');
  await expect(barra(page).getByRole('button', { name: 'Anotar' })).toBeFocused();

  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await expect(barra(page)).toHaveCount(0);
});

test('la barra no sale en el modo defensa', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await conUnaPreguntaPorPagina(page, nombre);
  await defensa(page).click();
  await expect(hoja(page)).toBeVisible();

  await seleccionar(page, 'PostgreSQL');
  await expect(page.locator('.paginas')).toBeVisible();
  await expect(barra(page)).toHaveCount(0);
});

test('ya no hay acciones «sobre la selección» en el margen ni en el chat', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await seleccionar(page, 'PostgreSQL');
  await expect(barra(page)).toBeVisible();

  await expect(page.getByRole('button', { name: /sobre la selección|Anotar la selección/ })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Chat con la memoria' }).getByRole('button', { name: 'Hilo nuevo', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Preguntas y anotaciones' }).getByRole('button', { name: 'Crear pregunta' })).toBeVisible();
});

test('«Crear pregunta» abre el formulario en el margen y crea una pregunta sobre la página entera', async ({ page }) => {
  await cargarEnLector(page, [[['Uno, el primero.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  await margen.getByRole('button', { name: 'Crear pregunta' }).click();
  const formulario = margen.getByRole('form', { name: 'Nueva pregunta' });
  // From the margin it is always on the page: no ámbito to choose, no cita.
  await expect(formulario.getByRole('button', { name: /^Ámbito/ })).toHaveCount(0);
  await expect(formulario.locator('blockquote')).toHaveCount(0);
  await formulario.getByLabel('Formulación').fill('¿Y el primero?');
  await formulario.getByRole('button', { name: 'Crear pregunta' }).click();

  const propio = margen.getByRole('article').filter({ hasText: '¿Y el primero?' });
  await expect(propio).toBeVisible();
  await expect(propio.locator('blockquote')).toHaveCount(0);
  await expect(formulario).toHaveCount(0);
});

test('«Crear pregunta» en la barra abre el formulario de pregunta propia sobre la selección', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  await seleccionar(page, 'PostgreSQL');
  await barra(page).getByRole('button', { name: 'Crear pregunta' }).click();
  // It floats under the selection, out of the margin.
  const formulario = page.getByRole('form', { name: 'Nueva pregunta' });
  await expect(margen.getByRole('form', { name: 'Nueva pregunta' })).toHaveCount(0);
  await expect(formulario.getByRole('button', { name: /^Ámbito/ })).toHaveCount(0);
  await expect(formulario.locator('blockquote')).toHaveText('PostgreSQL');
  await expect(formulario.getByLabel('Formulación')).toBeFocused();
  await formulario.getByRole('button', { name: 'Motivo: Explicación' }).click();
  await formulario.getByRole('menuitemradio', { name: 'Decisión' }).click();
  await expect(formulario.getByRole('button', { name: 'Motivo: Decisión' })).toBeVisible();
  await formulario.getByLabel('Formulación').fill('¿Por qué PostgreSQL?');
  // Intro creates it.
  await formulario.getByLabel('Formulación').press('Enter');

  const propio = margen.getByRole('article').filter({ hasText: '¿Por qué PostgreSQL?' });
  await expect(propio).toContainText('Propia');
  await expect(propio).toContainText('Decisión');
  await expect(propio.locator('blockquote')).toHaveText('PostgreSQL');
  await expect(enLaPagina(page).locator('.marca.m-decision')).toHaveCount(1);
  await expect(formulario).toHaveCount(0);
});

test('«Preguntar al agente» abre siempre un hilo nuevo sobre la selección, con ella como contexto y el cajón vacío', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']], [['Texto de la segunda página.']]]);
  const chat = await abrirHilo(page);

  // With another hilo open, a new one all the same.
  await seleccionar(page, 'PostgreSQL');
  await barra(page).getByRole('button', { name: 'Preguntar al agente' }).click();
  const hilo = chat.getByRole('region', { name: /^Hilo/ });
  await expect(hilo.getByTitle('PostgreSQL', { exact: true })).toContainText('PostgreSQL');
  await expect(hilo.getByLabel('Mensaje')).toHaveValue('');
  await expect(hilo.getByLabel('Mensaje')).toBeFocused();
  await expect(hilo.getByRole('log').getByRole('listitem')).toHaveCount(0);

  await hilo.getByRole('button', { name: 'Volver a los hilos' }).click();
  await expect(chat.getByRole('list', { name: 'Hilos' }).getByRole('listitem')).toHaveCount(2);
});

test('si el envío falla, el mensaje y su contexto vuelven a la caja', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await seleccionar(page, 'PostgreSQL');
  await barra(page).getByRole('button', { name: 'Preguntar al agente' }).click();
  const hilo = page.getByRole('complementary', { name: 'Chat con la memoria' }).getByRole('region', { name: /^Hilo/ });
  let fallar!: () => void;
  const parado = new Promise<void>((r) => (fallar = r));
  await page.route('**/mensajes', async (ruta) => {
    if (ruta.request().method() !== 'POST') return ruta.fallback();
    await parado;
    await ruta.fulfill({ status: 500, json: { error: 'Antigravity no responde.' } });
  });

  await hilo.getByLabel('Mensaje').fill('¿Por qué PostgreSQL?');
  await hilo.getByRole('button', { name: 'Enviar' }).click();
  // While it is on its way the box is empty, chip included.
  await expect(hilo.getByText('Pensando…')).toBeVisible();
  await expect(hilo.getByLabel('Mensaje')).toHaveValue('');
  await expect(hilo.getByRole('button', { name: 'Quitar el contexto' })).toHaveCount(0);
  fallar();

  await expect(hilo.getByRole('alert')).toHaveText('Antigravity no responde.');
  await expect(hilo.getByText('Pensando…')).toBeHidden();
  await expect(hilo.getByLabel('Mensaje')).toHaveValue('¿Por qué PostgreSQL?');
  await expect(hilo.getByRole('button', { name: 'Quitar el contexto' })).toBeVisible();
  await expect(hilo.getByTitle('PostgreSQL', { exact: true })).toContainText('PostgreSQL');
});

// Anotates text selected on page 1 with the bar, as the docente would.
async function anotar(page: Page, texto: string) {
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  await seleccionar(page, texto);
  await barra(page).getByRole('button', { name: 'Anotar' }).click();
  const anotacion = margen.getByRole('article', { name: `Anotación: ${texto}` });
  await expect(anotacion).toBeVisible();
  return anotacion;
}

test('anotar la selección la pone en el margen, encima de las preguntas de su página, con su cita resaltada', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await conUnaPreguntaPorPagina(page, nombre);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  await expect(margen.getByRole('heading', { name: 'Preguntas y anotaciones' })).toBeVisible();

  const anotacion = await anotar(page, 'MongoDB');

  await expect(grupo(page, 1).getByRole('article').first()).toHaveAccessibleName('Anotación: MongoDB');
  await expect(anotacion.locator('blockquote')).toHaveText('MongoDB');
  await expect(anotacion.getByLabel('Comentario')).toBeFocused();
  await expect(enLaPagina(page).locator('.marca.anotacion')).toHaveCount(1);

  // The comentario saves itself: it is there after reloading.
  await anotacion.getByLabel('Comentario').fill('Ya lo contó en el cap. 2.');
  await expect(anotacion.getByRole('status')).toHaveText('Guardado');
  await page.reload();
  await expect(margen.getByRole('article', { name: 'Anotación: MongoDB' }).getByLabel('Comentario')).toHaveValue('Ya lo contó en el cap. 2.');

  // It goes to the guion of the defensa with its comentario, its cita still highlighted.
  await defensa(page).click();
  await expect(hoja(page).getByRole('listitem').filter({ hasText: 'Anotación · p. 1' })).toContainText('Ya lo contó en el cap. 2.');
  await expect(enLaPagina(page).locator('.marca.anotacion')).toHaveCount(1);
  await defensa(page).click();

  await margen.getByRole('article', { name: 'Anotación: MongoDB' }).getByRole('button', { name: 'Borrar' }).click();
  await expect(margen.getByRole('article', { name: 'Anotación: MongoDB' })).toHaveCount(0);
  await expect(enLaPagina(page).locator('.marca.anotacion')).toHaveCount(0);
});

test('anotar con un filtro que no muestra anotaciones pasa a «Todas» y deja el comentario listo para escribir, solo esa vez', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL.'], ['Frente a MongoDB.'], ['Usamos una caché.'], ['Sin réplicas.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  for (const [nombre, texto] of [['En el guion', 'Elegimos'], ['Propuestas', 'Frente'], ['Hilos', 'Usamos'], ['Descartadas', 'Sin réplicas']]) {
    await filtro(page, nombre).click();
    await seleccionar(page, texto);
    await barra(page).getByRole('button', { name: 'Anotar' }).click();
    await expect(filtro(page, 'Todas')).toHaveAttribute('aria-pressed', 'true');
    await expect(margen.getByRole('article', { name: `Anotación: ${texto}` }).getByLabel('Comentario')).toBeFocused();
  }

  // Shown again, the card doesn't take the focus back.
  await margen.getByRole('heading', { name: 'Preguntas y anotaciones' }).click();
  await filtro(page, 'En el guion').click();
  await filtro(page, 'Anotaciones').click();
  await expect(margen.getByRole('article', { name: 'Anotación: Sin réplicas' })).toBeVisible();
  await expect(margen.getByRole('article', { name: 'Anotación: Sin réplicas' }).getByLabel('Comentario')).not.toBeFocused();
});

test('una anotación se convierte en pregunta propia con su cita y su comentario como porqué, y deja de estar', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const anotacion = await anotar(page, 'PostgreSQL');
  await anotacion.getByLabel('Comentario').fill('No lo compara con nada.');
  await expect(anotacion.getByRole('status')).toHaveText('Guardado');

  // Cancelled, the anotación stays.
  await anotacion.getByRole('button', { name: 'Convertir en pregunta' }).click();
  await anotacion.getByRole('button', { name: 'Cancelar' }).click();
  await expect(anotacion).toBeVisible();

  await anotacion.getByRole('button', { name: 'Convertir en pregunta' }).click();
  const formulario = anotacion.getByRole('form', { name: 'Nueva pregunta' });
  await expect(formulario.getByRole('button', { name: /^Ámbito/ })).toHaveCount(0);
  await expect(formulario.locator('blockquote')).toHaveText('PostgreSQL');
  await expect(formulario.getByLabel('Porqué')).toHaveValue('No lo compara con nada.');
  await formulario.getByRole('button', { name: 'Motivo: Explicación' }).click();
  await formulario.getByRole('menuitemradio', { name: 'Decisión' }).click();
  await formulario.getByLabel('Formulación').fill('¿Por qué PostgreSQL?');
  await formulario.getByRole('button', { name: 'Crear pregunta' }).click();

  await expect(margen.getByRole('article', { name: /^Anotación/ })).toHaveCount(0);
  const pregunta = margen.getByRole('article', { name: 'Pregunta: ¿Por qué PostgreSQL?' });
  await expect(pregunta).toContainText('En el guion');
  await expect(pregunta).toContainText('No lo compara con nada.');
  await expect(pregunta.locator('blockquote')).toHaveText('PostgreSQL');
  await expect(enLaPagina(page).locator('.marca.anotacion')).toHaveCount(0);

  await defensa(page).click();
  await expect(hoja(page)).toContainText('¿Por qué PostgreSQL?');
});

test('el filtro «Anotaciones» muestra solo las anotaciones, y «Todas» también las preguntas', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  await conUnaPreguntaPorPagina(page, nombre);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  await anotar(page, 'MongoDB');
  const anotaciones = margen.getByRole('article', { name: /^Anotación/ });
  const preguntas = margen.getByRole('article', { name: /^Pregunta/ });

  await expect(filtro(page, 'Todas')).toHaveAccessibleName('Todas 2');
  await expect(filtro(page, 'Anotaciones')).toHaveAccessibleName('Anotaciones 1');

  await filtro(page, 'Anotaciones').click();
  await expect(anotaciones).toHaveCount(1);
  await expect(preguntas).toHaveCount(0);

  await filtro(page, 'En el guion').click();
  await expect(anotaciones).toHaveCount(0);
  await expect(preguntas).toHaveCount(1);

  await filtro(page, 'Todas').click();
  await expect(anotaciones).toHaveCount(1);
  await expect(preguntas).toHaveCount(1);
});

test('el filtro «Hilos» muestra solo las marcas de hilo, y «Todas» todo menos lo descartado, hilos primero', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  const memoria = await enLaMemoria(page, nombre);
  await memoria.propia(1, 'PostgreSQL');
  await memoria.propuesta(1, { descartada: true });
  await memoria.anotacion(1, 'MongoDB');
  await memoria.hilo(1);
  await page.reload();
  const marcas = page.locator('.marca-hilo');
  const anotaciones = grupo(page, 1).getByRole('article', { name: /^Anotación/ });
  const preguntas = grupo(page, 1).getByRole('article', { name: /^Pregunta/ });

  await expect(page.getByRole('group', { name: 'Filtrar el margen' }).getByRole('button')).toHaveText([
    /^Todas/, /^En el guion/, /^Propuestas/, /^Anotaciones/, /^Hilos/, /^Descartadas/,
  ]);
  await expect(filtro(page, 'Todas')).toHaveAccessibleName('Todas 3');
  await expect(filtro(page, 'Hilos')).toHaveAccessibleName('Hilos 1');

  // In each page: hilos, anotaciones, preguntas.
  await expect(marcas).toHaveCount(1);
  await expect(anotaciones).toHaveCount(1);
  await expect(preguntas).toHaveCount(1);
  await expect(grupo(page, 1).locator('.marca-hilo, article')).toHaveClass([/marca-hilo/, /anotacion/, /pregunta/]);

  await filtro(page, 'Hilos').click();
  await expect(marcas).toHaveCount(1);
  await expect(anotaciones).toHaveCount(0);
  await expect(preguntas).toHaveCount(0);

  for (const otro of ['En el guion', 'Propuestas', 'Anotaciones', 'Descartadas']) {
    await filtro(page, otro).click();
    await expect(marcas).toHaveCount(0);
  }
  await expect(preguntas).toHaveCount(1); // the descartada

  await filtro(page, 'Todas').click();
  await expect(marcas).toHaveCount(1);
  await expect(anotaciones).toHaveCount(1);
  await expect(preguntas).toHaveCount(1);
  await expect(preguntas).toContainText('En el guion');
});

// Opens a hilo on the whole memoria from the chat, with nothing selected.
async function abrirHilo(page: Page) {
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });
  await chat.getByRole('button', { name: 'Hilo nuevo', exact: true }).click();
  await expect(chat.getByText('Toda la memoria')).toBeVisible();
  return chat;
}

test('pulsar una página citada en el chat lleva a esa página', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  const chat = await abrirHilo(page);
  await expect(campoPagina(page)).toHaveValue('1');

  await chat.getByLabel('Mensaje').fill('¿Dónde lo explica?');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByRole('log').getByText('¿Dónde lo explica?')).toBeVisible();
  await chat.getByRole('button', { name: 'Ir a la página 2' }).click();

  await expect(campoPagina(page)).toHaveValue('2');
  await expect(enLaPagina(page).getByText('Texto de la segunda página.')).toBeVisible();
});

test('el chat dice sobre qué página trabaja y sigue al scroll', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  const chat = await abrirHilo(page);
  await expect(chat.getByText('Página 1', { exact: true })).toBeVisible();

  await enLaPagina(page).nth(1).scrollIntoViewIfNeeded();

  await expect(chat.getByText('Página 2', { exact: true })).toBeVisible();
});

test('Ctrl/⌘+Enter envía el mensaje, el hilo nuevo se numera y su nombre se cambia clicando en él', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']]]);
  const chat = await abrirHilo(page);
  const hilo = chat.getByRole('region', { name: /^Hilo/ });
  await expect(hilo.getByRole('button', { name: 'Hilo nuevo #1', exact: true })).toBeVisible();

  await hilo.getByLabel('Mensaje').fill('¿Dónde lo explica?');
  await hilo.getByLabel('Mensaje').press('ControlOrMeta+Enter');
  await expect(hilo.getByRole('log').getByText('¿Dónde lo explica?')).toBeVisible();

  await hilo.getByRole('button', { name: '¿Dónde lo explica?', exact: true }).click();
  await hilo.getByLabel('Nombre del hilo').fill('Dónde lo explica');
  await hilo.getByLabel('Nombre del hilo').press('Enter');
  await expect(chat.getByRole('region', { name: 'Hilo: Dónde lo explica' })).toBeVisible();
  await expect(hilo.getByRole('button', { name: 'Renombrar' })).toHaveCount(0);
});

test('ni un contexto largo ni un nombre de hilo largo ensanchan las columnas: el nombre se corta', async ({ page }) => {
  const largo = 'Este proyecto nace de mi ilusión por los videojuegos y por la creación de páginas web.';
  await cargarEnLector(page, [[[largo]]]);
  const chat = await abrirHilo(page);
  const izquierda = page.locator('.izquierda');
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const anchos = async () => [(await izquierda.boundingBox())!.width, (await margen.boundingBox())!.width];
  const antes = await anchos();

  await seleccionar(page, largo);
  await chat.getByLabel('Mensaje').fill('Dame preguntas sobre esta página');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await chat.getByRole('button', { name: 'Crear pregunta con este hilo' }).click();
  const nombre = 'Un nombre de hilo tan largo que no cabe en la cabecera del chat ni en la lista de hilos';
  await chat.getByRole('button', { name: 'Dame preguntas sobre esta página', exact: true }).click();
  await chat.getByLabel('Nombre del hilo').fill(nombre);
  await chat.getByLabel('Nombre del hilo').press('Enter');
  await expect(chat.getByRole('region', { name: `Hilo: ${nombre}` })).toBeVisible();
  expect(await anchos()).toEqual(antes);

  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();
  const enLista = chat.getByRole('list', { name: 'Hilos' }).getByRole('button', { name: nombre });
  expect(await enLista.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await anchos()).toEqual(antes);
});

test('desde el chat se piden preguntas y se crea una pregunta propia con el hilo, y aparecen en el margen de su página', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.'], ['Elegimos PostgreSQL.']], [['Texto de la segunda página.']]]);
  const chat = await abrirHilo(page);
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });

  await chat.getByLabel('Mensaje').fill('Dame preguntas sobre esta página');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByText('He propuesto 1 pregunta nueva sobre')).toBeVisible();
  await expect(grupo(page, 1).getByRole('article').filter({ hasText: '¿Qué dice «Texto de l»?' })).toContainText('Propuesta');

  // Text selected on the page is the chat's context, not the cita of the pregunta.
  await seleccionar(page, 'PostgreSQL');
  await expect(chat.getByTitle('PostgreSQL', { exact: true })).toBeVisible();
  await chat.getByRole('button', { name: 'Crear pregunta con este hilo' }).click();
  await expect(chat.getByRole('form', { name: 'Nueva pregunta' }).locator('blockquote')).toHaveCount(0);
  await chat.getByLabel('Formulación').fill('¿Qué falta aquí?');
  await chat.getByRole('button', { name: 'Crear pregunta', exact: true }).click();

  const propio = grupo(page, 1).getByRole('article').filter({ hasText: '¿Qué falta aquí?' });
  await expect(propio).toContainText('Propia');
  await expect(propio.locator('blockquote')).toHaveCount(0);
  // The hilo goes with it in one line, not as its porqué; the line opens it in the chat.
  await expect(propio).not.toContainText('He propuesto 1 pregunta nueva');
  const linea = propio.getByRole('button', { name: /Dame preguntas sobre esta página/ });
  await expect(linea).toContainText('2 mensajes');
  await expect(propio.getByRole('button', { name: 'Ver el hilo' })).toHaveCount(0);
  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();
  await linea.click();
  await expect(chat.getByRole('region', { name: 'Hilo: Dame preguntas sobre esta página' })).toBeVisible();

  // With the hilo deleted, the line opens the copy the pregunta kept, to read.
  page.once('dialog', (d) => d.accept());
  await chat.getByRole('button', { name: 'Borrar el hilo' }).click();
  await expect(propio.getByRole('button', { name: 'Abrir un hilo' })).toBeVisible();
  await linea.click();
  const copia = chat.getByRole('region', { name: 'Copia del hilo: Dame preguntas sobre esta página' });
  await expect(copia.getByRole('log')).toContainText('He propuesto 1 pregunta nueva');
  await expect(copia.getByLabel('Mensaje')).toHaveCount(0);
});

test('se abre un hilo sobre una selección y otro sobre toda la memoria, y la marca del margen abre el suyo', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']], [['Texto de la segunda página.']]]);
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });

  await seleccionar(page, 'PostgreSQL');
  await barra(page).getByRole('button', { name: 'Preguntar al agente' }).click();
  await expect(chat.getByTitle('PostgreSQL', { exact: true })).toBeVisible();
  await chat.getByLabel('Mensaje').fill('¿Por qué esta base de datos?');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByRole('button', { name: '¿Por qué esta base de datos?', exact: true })).toBeVisible();
  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();

  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await abrirHilo(page);
  await chat.getByLabel('Mensaje').fill('¿De qué trata?');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByRole('button', { name: '¿De qué trata?', exact: true })).toBeVisible();
  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();

  const lista = chat.getByRole('list', { name: 'Hilos' });
  await expect(lista.getByRole('listitem')).toHaveCount(2);
  await expect(lista.getByRole('listitem').filter({ hasText: '¿Por qué esta base de datos?' })).toContainText('«PostgreSQL»');
  await expect(lista.getByRole('listitem').filter({ hasText: '¿De qué trata?' })).toContainText('Toda la memoria');

  // Only the hilo with an ámbito has a mark, in the margin of its page.
  await expect(page.locator('.marca-hilo')).toHaveCount(1);
  await grupo(page, 1).getByRole('button', { name: 'Abrir el hilo «¿Por qué esta base de datos?»' }).click();
  await expect(chat.getByRole('region', { name: 'Hilo: ¿Por qué esta base de datos?' })).toBeVisible();
  await expect(chat.getByText('Lo explica en la última página')).toBeVisible();
});

test('«Ver el hilo» desde una pregunta abre su conversación, y sobre una pregunta sin hilo se abre uno', async ({ page }) => {
  await cargarConPreguntas(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  const chat = await abrirHilo(page);
  await expect(grupo(page, 2).getByRole('article')).toHaveCount(1);
  await chat.getByLabel('Mensaje').fill('Dame preguntas sobre esta página');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByText('He propuesto 1 pregunta nueva sobre')).toBeVisible();
  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();

  const delHilo = grupo(page, 1).getByRole('article').filter({ hasText: '¿Qué dice «Texto de l»?' });
  await delHilo.getByRole('button', { name: 'Ver el hilo' }).click();
  const conversacion = chat.getByRole('region', { name: 'Hilo: Dame preguntas sobre esta página' });
  await expect(conversacion).toBeVisible();
  await expect(conversacion.getByRole('log')).toContainText('He propuesto 1 pregunta nueva');

  const suelta = grupo(page, 2).getByRole('article').filter({ hasText: '¿Qué quiere decir la página 2?' });
  await suelta.getByRole('button', { name: 'Abrir un hilo' }).click();
  await expect(chat.getByText('Página 2 · «Texto de la segunda página.»')).toBeVisible();
  await expect(suelta.getByRole('button', { name: 'Ver el hilo' })).toBeVisible();
});

test('desde una anotación se abre un hilo sobre su cita, y después «Ver el hilo» vuelve a él', async ({ page }) => {
  await cargarEnLector(page, [[['Elegimos PostgreSQL frente a MongoDB.']]]);
  const chat = page.getByRole('complementary', { name: 'Chat con la memoria' });
  const anotacion = await anotar(page, 'PostgreSQL');

  await anotacion.getByRole('button', { name: 'Abrir un hilo' }).click();
  await expect(chat.getByRole('region', { name: 'Hilo: Hilo nuevo #1' })).toBeVisible();
  await expect(chat.getByText('Página 1 · «PostgreSQL»')).toBeVisible();

  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();
  await anotacion.getByRole('button', { name: 'Ver el hilo' }).click();
  await expect(chat.getByRole('region', { name: 'Hilo: Hilo nuevo #1' })).toBeVisible();
  await chat.getByRole('button', { name: 'Volver a los hilos' }).click();
  await expect(chat.getByRole('list', { name: 'Hilos' }).getByRole('listitem')).toHaveCount(1);
});

test('con una respuesta en curso, cambiar de memoria y volver muestra el mensaje y «Pensando…»', async ({ page }) => {
  const primera = await cargarEnLector(page, [[['Texto de la primera memoria.']]]);
  const chat = await abrirHilo(page);
  await chat.getByLabel('Mensaje').fill('Contesta despacio');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(chat.getByText('Pensando…')).toBeVisible();
  await expect(chat.getByLabel('Mensaje')).toHaveValue('');

  await cargarEnLector(page, [[['Texto de la segunda memoria.']]]);
  await expect(enLaPagina(page).getByText('Texto de la segunda memoria.')).toBeVisible();
  await page.getByRole('list', { name: 'Memorias abiertas' }).getByRole('listitem').filter({ hasText: primera }).getByRole('button').first().click();

  await expect(chat.getByText('Contesta despacio')).toBeVisible();
  await expect(chat.getByText('Pensando…')).toBeVisible();
  await expect(chat.getByText('Lo explica en la última página')).toBeVisible({ timeout: 15_000 });
  await expect(chat.getByText('Pensando…')).toBeHidden();
});

test('escribir un número en el campo de página lleva a esa página, sin pintar toda la memoria', async ({ page }) => {
  const paginas = Array.from({ length: 60 }, (_, i) => [[`Texto de la página ${i + 1}.`]]);
  await cargarEnLector(page, paginas);
  await expect(enLaPagina(page).getByText('Texto de la página 1.')).toBeVisible();
  await expect(page.getByText('/ 60')).toBeVisible();
  await expect(enLaPagina(page)).toHaveCount(60);
  expect(await page.locator('.pagina canvas').count()).toBeLessThan(10);

  await irALaPagina(page, 31);

  await expect(enLaPagina(page).getByText('Texto de la página 31.')).toBeInViewport();
  await expect(campoPagina(page)).toHaveValue('31');
  expect(await page.locator('.pagina canvas').count()).toBeLessThan(10);
});

test('al volver del modo defensa, la lectura sigue en la misma página', async ({ page }) => {
  const nombre = await cargarConPreguntas(page, [[['Uno.']], [['Dos.']], [['Tres.']]]);
  await recargarConHilo(page, nombre);
  await irALaPagina(page, 3);
  await expect(enLaPagina(page).getByText('Tres.')).toBeInViewport();

  await defensa(page).click();
  await hoja(page).getByText('¿Qué quiere decir la página 1?').click();
  await expect(campoPagina(page)).toHaveValue('1');

  await defensa(page).click();
  await expect(campoPagina(page)).toHaveValue('3');
  await expect(enLaPagina(page).getByText('Tres.')).toBeInViewport();
});

test('el campo de página sigue al scroll', async ({ page }) => {
  await cargarEnLector(page, [[['Uno.']], [['Dos.']], [['Tres.']]]);
  await expect(campoPagina(page)).toHaveValue('1');

  await enLaPagina(page).nth(2).scrollIntoViewIfNeeded();

  await expect(campoPagina(page)).toHaveValue('3');
});

test('− / + cambian el tamaño de la página y el porcentaje', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']]]);
  await expect(enLaPagina(page).getByText('Texto de la primera página.')).toBeVisible();
  const tamano = page.getByRole('toolbar', { name: 'Página y tamaño' }).getByText(/^\d+ %$/);
  const porcentaje = async () => Number((await tamano.textContent())!.split(' ')[0]);
  const antes = await porcentaje();
  const ancho = async () => (await enLaPagina(page).boundingBox())!.width;
  const anchoAntes = await ancho();

  await page.getByRole('button', { name: 'Ampliar' }).click();

  await expect(tamano).not.toHaveText(`${antes} %`);
  expect(await porcentaje()).toBeGreaterThan(antes);
  expect(await ancho()).toBeGreaterThan(anchoAntes);

  await page.getByRole('button', { name: 'Reducir' }).click();
  await page.getByRole('button', { name: 'Reducir' }).click();
  expect(await ancho()).toBeLessThan(anchoAntes);

  await page.getByRole('button', { name: 'Ampliar' }).click();
  await ajustar(page, 'Ajustar al ancho');
  await expect(tamano).toHaveText(`${antes} %`);
  expect(await ancho()).toBe(anchoAntes);
});

test('«Ajustar al alto» deja la página entera a la vista, y «Ajustar al ancho» vuelve al ancho', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  await expect(enLaPagina(page).getByText('Texto de la primera página.')).toBeVisible();
  const paginas = page.locator('.paginas');
  const alto = async () => (await enLaPagina(page).first().boundingBox())!.height;
  const columna = async () => (await paginas.boundingBox())!.height;
  // Fitted to the width, the page is taller than its column.
  expect(await alto()).toBeGreaterThan(await columna());

  await ajustar(page, 'Ajustar al alto');

  await expect.poll(alto).toBeLessThanOrEqual(await columna());
  expect(await alto()).toBeGreaterThan((await columna()) - 40);
  await expect(page.getByRole('menuitemradio', { name: 'Ajustar al alto', includeHidden: true })).toHaveAttribute('aria-checked', 'true');

  await ajustar(page, 'Ajustar al ancho');
  await expect.poll(alto).toBeGreaterThan(await columna());
});

test('el margen queda fijo a la derecha con el mismo ancho, y solo las páginas hacen scroll, con cualquier tamaño', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  await expect(enLaPagina(page).getByText('Texto de la primera página.')).toBeVisible();
  const margen = page.getByRole('complementary', { name: 'Preguntas y anotaciones' });
  const paginas = page.locator('.paginas');
  const caja = async () => (await margen.boundingBox())!;
  const ventana = page.viewportSize()!;
  const desborda = (el: Element) => ({ x: el.scrollWidth > el.clientWidth, y: el.scrollHeight > el.clientHeight });

  // Fitted to the width, the page sits beside the margin: nothing to scroll sideways.
  expect((await paginas.evaluate(desborda)).x).toBe(false);
  const alAncho = await caja();
  expect(ventana.width - (alAncho.x + alAncho.width)).toBeLessThan(24);

  for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Ampliar' }).click();
  await expect.poll(() => paginas.evaluate(desborda)).toEqual({ x: true, y: true });
  expect(await caja()).toEqual(alAncho);
  // Neither main nor the window scrolls: only the pages do.
  expect(await page.locator('main').evaluate(desborda)).toEqual({ x: false, y: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  // The enlarged page ends where its column ends, before the margin.
  const columna = (await paginas.boundingBox())!;
  expect(columna.x + columna.width).toBeLessThanOrEqual(alAncho.x);

  await paginas.evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
  expect(await caja()).toEqual(alAncho);
  await expect(campoPagina(page)).toHaveValue('2');
});

test('seleccionar texto de otra página la convierte en la página actual', async ({ page }) => {
  await cargarEnLector(page, [[['Texto de la primera página.']], [['Texto de la segunda página.']]]);
  await expect(campoPagina(page)).toHaveValue('1');

  await enLaPagina(page).getByText('Texto de la segunda página.').evaluate((el) => {
    const rango = document.createRange();
    rango.selectNodeContents(el);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(rango);
  });

  await expect(campoPagina(page)).toHaveValue('2');
});

const indice = (page: Page) => page.getByRole('navigation', { name: 'Índice' });

// Asks the server, as the docente would from the reader, for what the test needs of the memoria open with nombre.
async function enLaMemoria(page: Page, nombre: string) {
  await expect(page.getByRole('listitem').filter({ hasText: nombre })).toBeVisible();
  const memorias: { id: string; nombre: string }[] = await (await page.request.get('/api/memorias')).json();
  const { id } = memorias.find((m) => m.nombre === nombre)!;
  const enviar = async (ruta: string, data: object, method = 'post') => {
    const res = await page.request.fetch(`/api/memorias/${id}${ruta}`, { method, data });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  return {
    // A pregunta propia (born in the guion) quoting text on page pagina.
    propia: (pagina: number, cita: string) =>
      enviar('/preguntas', { ambito: 'seleccion', pagina, cita, motivo: 'explicacion', formulacion: `¿Qué es «${cita}»?` }),
    // The model double's propuesta on page pagina, discarded if asked.
    propuesta: async (pagina: number, { descartada = false } = {}) => {
      const [p] = await proponerEnUnHilo(page, id, pagina);
      if (descartada) await enviar(`/preguntas/${p.id}`, { estado: 'descartada' }, 'patch');
    },
    anotacion: (pagina: number, cita: string) => enviar('/anotaciones', { pagina, cita }),
    // A hilo on page pagina or, without one, on the whole memoria.
    hilo: (pagina?: number) => enviar('/hilos', pagina ? { ambito: 'pagina', pagina } : {}),
  };
}

async function cargarConMarcadores(page: Page, paginas: string[][][], marcadores: { titulo: string; pagina: number }[]) {
  const nombre = `memoria-${Date.now()}-${Math.random()}.pdf`;
  await page.goto('/');
  const buffer = Buffer.from(await crearPdf(paginas, marcadores));
  await page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'application/pdf', buffer });
  return nombre;
}

test('el índice sale de los marcadores, marca la sección actual y lleva a su página', async ({ page }) => {
  const paginas = Array.from({ length: 6 }, (_, i) => [[`Texto de la página ${i + 1}.`]]);
  const nombre = await cargarConMarcadores(page, paginas, [
    { titulo: 'Introducción', pagina: 1 },
    { titulo: 'Resultados', pagina: 4 },
  ]);
  await conUnaPreguntaPorPagina(page, nombre);
  await expect(grupo(page, 6).getByRole('article')).toHaveCount(1);

  const intro = indice(page).getByRole('button', { name: /^Introducción/ });
  const resultados = indice(page).getByRole('button', { name: /^Resultados/ });
  await expect(resultados).toContainText('p. 4');
  await expect(intro).toHaveAttribute('aria-current', 'location');
  await expect(grupo(page, 3).getByRole('heading')).toHaveText('Página 3 · Introducción');
  await expect(grupo(page, 4).getByRole('heading')).toHaveText('Página 4 · Resultados');

  await resultados.click();
  await expect(campoPagina(page)).toHaveValue('4');
  await expect(enLaPagina(page).getByText('Texto de la página 4.')).toBeInViewport();
  await expect(resultados).toHaveAttribute('aria-current', 'location');
  await expect(intro).not.toHaveAttribute('aria-current');

  await enLaPagina(page).nth(1).scrollIntoViewIfNeeded();
  await expect(campoPagina(page)).toHaveValue('2');
  await expect(intro).toHaveAttribute('aria-current', 'location');
});

test('el índice cuenta por sección las preguntas en el guion, las propuestas, las anotaciones y los hilos con ámbito', async ({ page }) => {
  // Each page starts differently, so the double's propuestas don't repeat each other.
  const paginas = Array.from({ length: 6 }, (_, i) => [[`${i + 1}. Texto de la página.`]]);
  const nombre = await cargarConMarcadores(page, paginas, [
    { titulo: 'Introducción', pagina: 1 },
    { titulo: 'Diseño', pagina: 3 },
    { titulo: 'Resultados', pagina: 4 },
  ]);
  const memoria = await enLaMemoria(page, nombre);
  await memoria.propia(1, 'Texto');
  await memoria.propia(2, 'Texto');
  await memoria.anotacion(1, 'página');
  await memoria.propuesta(4);
  await memoria.propuesta(5, { descartada: true });
  await memoria.anotacion(4, 'Texto');
  await memoria.anotacion(6, 'Texto');
  await memoria.hilo(5);
  await memoria.hilo(); // on the whole memoria: in no section
  await page.reload();

  await expect(indice(page).getByRole('button')).toHaveText([
    /^Introducción\s*2 en el guion\s*1 anotación ✎\s*p\. 1$/,
    /^Diseño\s*p\. 3$/,
    /^Resultados\s*1 propuesta\s*2 anotaciones ✎\s*1 hilo 💬\s*p\. 4$/,
  ]);
  // The guion's count carries the lectern of the modo defensa.
  await expect(indice(page).getByRole('button', { name: /^Introducción/ }).locator('i.en-guion svg')).toHaveCount(1);
  // Each kind apart, as in the margin.
  const resultados = indice(page).getByRole('button', { name: /^Resultados/ });
  await expect(resultados.locator('i.propuestas')).toHaveText(/^1/);
  await expect(resultados.locator('i.anotaciones')).toHaveText(/^2/);
  await expect(resultados.locator('i.hilos')).toHaveText(/^1/);
});

test('sin marcadores, el índice lo dice y lista las páginas donde hay trabajo', async ({ page }) => {
  const nombre = await cargarEnLector(page, [[['Texto de la primera página.']], [], [['Texto de la tercera página.']], [['Texto de la cuarta página.']]]);
  await expect(indice(page).getByText('Esta memoria no tiene índice.')).toBeVisible();
  await expect(indice(page).getByRole('button')).toHaveCount(0);

  const memoria = await enLaMemoria(page, nombre);
  await memoria.propia(1, 'Texto');
  await memoria.anotacion(3, 'Texto');
  await memoria.hilo(4);
  await page.reload();

  await expect(indice(page).getByText('Esta memoria no tiene índice.')).toBeVisible();
  await expect(indice(page).getByRole('button')).toHaveText([/^Página 1\s*1 en el guion$/, /^Página 3\s*1 anotación ✎$/, /^Página 4\s*1 hilo 💬$/]);
  await expect(indice(page).getByRole('button', { name: /^Página 1/ })).toHaveAttribute('aria-current', 'location');
  await expect(grupo(page, 3).getByRole('heading')).toHaveText('Página 3');

  await indice(page).getByRole('button', { name: /^Página 3/ }).click();
  await expect(campoPagina(page)).toHaveValue('3');
  await expect(indice(page).getByRole('button', { name: /^Página 3/ })).toHaveAttribute('aria-current', 'location');
});

test('plegar el índice y mover el divisor se recuerdan al recargar', async ({ page }) => {
  await cargarEnLector(page, [[['Uno.']]]);
  const divisor = page.getByRole('separator', { name: 'Altura del índice' });
  const caja = page.locator('details.indice');
  const antes = (await caja.boundingBox())!.height;
  const valor = async (nombre: string) => Number(await divisor.getAttribute(`aria-value${nombre}`));
  expect(await valor('min')).toBeLessThanOrEqual(await valor('now'));
  expect(await valor('now')).toBeLessThanOrEqual(await valor('max'));
  expect(await valor('max')).toBeLessThan((await page.viewportSize())!.height);

  const d = (await divisor.boundingBox())!;
  await page.mouse.move(d.x + d.width / 2, d.y + 3);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2, d.y + 103, { steps: 5 });
  await page.mouse.up();
  const despues = (await caja.boundingBox())!.height;
  expect(despues).toBeGreaterThan(antes + 90);

  await page.reload();
  await expect(caja).toBeVisible();
  expect((await caja.boundingBox())!.height).toBe(despues);

  await page.getByText('Índice', { exact: true }).click();
  await expect(indice(page)).toBeHidden();
  await expect(divisor).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Chat con la memoria' })).toBeVisible();
  await expect(indice(page)).toBeHidden();
});
