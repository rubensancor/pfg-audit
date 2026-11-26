import { expect, test } from 'vitest';
import type { Motivo } from '../server/hilos.ts';
import type { EntradaHilos } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const candidato = (cita: string, pagina = 1, motivo: Motivo = 'decision') => ({
  pagina,
  cita,
  motivo,
  porque: 'Conviene ver si sabe justificarlo.',
  pregunta: `¿Y sobre ${cita}?`,
});

async function conMemoria() {
  const { id } = await (
    await s.cargar(
      await crearPdf([
        [['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.'], ['El sistema responde en', '20 ms de media.']],
        [['Usamos una caché en memoria.']],
      ]),
    )
  ).json();
  await esperarLista(id);
  const pedir = (cuerpo: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/hilos/proponer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
  const citas = async () => (await s.get(`/api/memorias/${id}/hilos`)).hilos.map((h: { cita: string }) => h.cita);
  return { id, pedir, citas };
}

async function esperarLista(id: string) {
  for (let i = 0; i < 100; i++) {
    if ((await s.get(`/api/memorias/${id}/hilos`)).generacion.estado === 'lista') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('la generación no termina');
}

test('pedir hilos sobre una selección, un párrafo o una página los devuelve propuestos y pendientes', async () => {
  const { pedir, citas } = await conMemoria();
  s.proponerHilos = async ({ ambito }: EntradaHilos) => [candidato(ambito!.texto.slice(0, 11))];

  for (const cuerpo of [
    { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL frente' },
    { ambito: 'parrafo', pagina: 1, cita: 'El sistema responde en 20 ms de media.' },
    { ambito: 'pagina', pagina: 2 },
  ]) {
    const res = await pedir(cuerpo);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const [hilo] = await res.json();
    expect(hilo).toMatchObject({ origen: 'propuesto', estado: 'pendiente', repreguntas: [] });
  }
  expect(await citas()).toEqual(['PostgreSQL ', 'El sistema ', 'Usamos una ']);
});

test('se descartan los hilos cuya cita no está dentro del ámbito pedido', async () => {
  const { pedir, citas } = await conMemoria();
  s.proponerHilos = async () => [
    candidato('El sistema responde en 20 ms de media'), // in the page, not in the selection
    candidato('Usamos una caché en memoria', 2), // in another page
    candidato('PostgreSQL frente'),
  ];

  const res = await pedir({ ambito: 'seleccion', pagina: 1, cita: 'Elegimos PostgreSQL frente a MongoDB por la integridad referencial.' });

  expect((await res.json()).map((h: { cita: string }) => h.cita)).toEqual(['PostgreSQL frente']);
  expect(await citas()).toEqual(['PostgreSQL frente']);
});

test('llegan como mucho 10 hilos por petición', async () => {
  const frases = Array.from({ length: 12 }, (_, i) => `Frase número ${i + 1}.`);
  const { id } = await (await s.cargar(await crearPdf([[frases]]))).json();
  await esperarLista(id);
  s.proponerHilos = async () => frases.map((f) => candidato(f));

  const res = await fetch(`${s.base}/api/memorias/${id}/hilos/proponer`, {
    method: 'POST',
    body: JSON.stringify({ ambito: 'pagina', pagina: 1 }),
  });

  expect(await res.json()).toHaveLength(10);
});

test('el modelo recibe los hilos existentes, descartados incluidos, y no se añade otro con la misma cita', async () => {
  const { id, pedir, citas } = await conMemoria();
  const propio = await (
    await fetch(`${s.base}/api/memorias/${id}/hilos`, {
      method: 'POST',
      body: JSON.stringify({ ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', pregunta: '¿Por qué?' }),
    })
  ).json();
  await fetch(`${s.base}/api/memorias/${id}/hilos/${propio.id}`, { method: 'PATCH', body: JSON.stringify({ estado: 'descartado' }) });
  let recibidos: EntradaHilos['ambito'];
  s.proponerHilos = async ({ ambito }) => {
    recibidos = ambito;
    return [candidato('PostgreSQL'), candidato('MongoDB'), candidato('MongoDB')];
  };

  const res = await pedir({ ambito: 'pagina', pagina: 1 });

  expect(recibidos!.existentes.map((h) => [h.cita, h.estado])).toEqual([['PostgreSQL', 'descartado']]);
  expect((await res.json()).map((h: { cita: string }) => h.cita)).toEqual(['MongoDB']);
  expect(await citas()).toEqual(['PostgreSQL', 'MongoDB']);
});

test('un ámbito inválido se rechaza y un fallo del modelo se cuenta', async () => {
  const { pedir, citas } = await conMemoria();
  for (const cuerpo of [null, { ambito: 'seleccion', pagina: 1, cita: 'texto que no está' }, { ambito: 'pagina', pagina: 9 }, { ambito: 'otro', pagina: 1 }])
    expect((await pedir(cuerpo)).status).toBe(400);

  s.proponerHilos = async () => {
    throw new Error('Antigravity ha fallado: cuota agotada');
  };
  const res = await pedir({ ambito: 'pagina', pagina: 1 });
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/cuota agotada/);
  expect(await citas()).toEqual([]);
});
