import { expect, test, vi } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

async function conMemoria() {
  const { id } = await (await s.cargar(await crearPdf([[['Primer párrafo', 'de dos líneas.'], ['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const crear = (cuerpo: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/hilos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
  return { id, crear };
}

const base = { pagina: 1, motivo: 'decision', pregunta: '¿Por qué?' };

test('un hilo propio sobre una selección, un párrafo o una página entera aparece pendiente en su página', async () => {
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

  const { hilos } = await s.get(`/api/memorias/${id}/hilos`);
  expect(hilos.map((h: { pagina: number; origen: string }) => [h.pagina, h.origen])).toEqual([[1, 'propio'], [1, 'propio'], [1, 'propio']]);
});

test('un hilo propio inválido se rechaza', async () => {
  const { id, crear } = await conMemoria();
  const invalidos = [
    null,
    { ...base, ambito: 'seleccion', cita: 'texto que no está' },
    { ...base, ambito: 'seleccion' },
    { ...base, ambito: 'parrafo', cita: 'PostgreSQL' }, // a fragment, not a whole paragraph
    { ...base, ambito: 'pagina', pagina: 9 },
    { ...base, ambito: 'otro' },
    { ...base, ambito: 'pagina', motivo: 'no-existe' },
    { ...base, ambito: 'pagina', pregunta: '  ' },
    { ...base, ambito: 'pagina', porque: 3 },
  ];
  for (const cuerpo of invalidos) expect((await crear(cuerpo)).status).toBe(400);
  expect((await s.get(`/api/memorias/${id}/hilos`)).hilos).toEqual([]);
});

test('un hilo propio de una memoria que no existe da 404', async () => {
  const res = await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/hilos`, { method: 'POST', body: '{}' });
  expect(res.status).toBe(404);
});

test('un hilo propio creado mientras se generan los propuestos no se pierde', async () => {
  let terminar = () => {};
  s.proponerHilos = () =>
    new Promise((r) => {
      terminar = () => r([{ pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'x', pregunta: '¿Propuesto?' }]);
    });
  const { id, crear } = await conMemoria();
  expect((await crear({ ...base, ambito: 'pagina' })).status).toBe(201);

  terminar();
  await vi.waitFor(async () => {
    const { generacion } = await s.get(`/api/memorias/${id}/hilos`);
    expect(generacion.estado).toBe('lista');
  });

  const { hilos } = await s.get(`/api/memorias/${id}/hilos`);
  expect(hilos.map((h: { pregunta: string }) => h.pregunta).sort()).toEqual(['¿Por qué?', '¿Propuesto?']);
});
