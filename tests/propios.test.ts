import { expect, test, vi } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

async function conMemoria() {
  const { id } = await (await s.cargar(await crearPdf([[['Primer párrafo', 'de dos líneas.'], ['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const crear = (cuerpo: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
  return { id, crear };
}

const base = { pagina: 1, motivo: 'decision', formulacion: '¿Por qué?' };

test('una pregunta propia sobre una selección, un párrafo o una página entera aparece pendiente en su página', async () => {
  const { id, crear } = await conMemoria();
  const casos = [
    { ambito: 'seleccion', cita: 'PostgreSQL frente' },
    { ambito: 'parrafo', cita: 'Primer párrafo de dos líneas.' },
    { ambito: 'pagina' },
  ];

  for (const caso of casos) {
    const res = await crear({ ...base, ...caso });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    expect(await res.json()).toMatchObject({ ...base, cita: caso.cita ?? '', origen: 'propio', estado: 'pendiente', repreguntas: [] });
  }

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((h: { pagina: number; origen: string }) => [h.pagina, h.origen])).toEqual([[1, 'propio'], [1, 'propio'], [1, 'propio']]);
});

test('una pregunta propia inválida se rechaza', async () => {
  const { id, crear } = await conMemoria();
  const invalidos = [
    null,
    { ...base, ambito: 'seleccion', cita: 'texto que no está' },
    { ...base, ambito: 'seleccion' },
    { ...base, ambito: 'parrafo', cita: 'PostgreSQL' }, // a fragment, not a whole paragraph
    { ...base, ambito: 'pagina', pagina: 9 },
    { ...base, ambito: 'otro' },
    { ...base, ambito: 'pagina', motivo: 'no-existe' },
    { ...base, ambito: 'pagina', formulacion: '  ' },
    { ...base, ambito: 'pagina', porque: 3 },
  ];
  for (const cuerpo of invalidos) expect((await crear(cuerpo)).status).toBe(400);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toEqual([]);
});

test('una pregunta propia de una memoria que no existe da 404', async () => {
  const res = await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/preguntas`, { method: 'POST', body: '{}' });
  expect(res.status).toBe(404);
});

test('una pregunta propia creada mientras se generan las propuestas no se pierde', async () => {
  let terminar = () => {};
  s.proponerPreguntas = () =>
    new Promise((r) => {
      terminar = () => r([{ pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'x', formulacion: '¿Propuesto?' }]);
    });
  const { id, crear } = await conMemoria();
  expect((await crear({ ...base, ambito: 'pagina' })).status).toBe(201);

  terminar();
  await vi.waitFor(async () => {
    const { generacion } = await s.get(`/api/memorias/${id}/preguntas`);
    expect(generacion.estado).toBe('lista');
  });

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((h: { formulacion: string }) => h.formulacion).sort()).toEqual(['¿Por qué?', '¿Propuesto?']);
});
