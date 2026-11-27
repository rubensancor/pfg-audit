import { expect, test } from 'vitest';
import type { Motivo } from '../server/preguntas.ts';
import type { EntradaPreguntas } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const candidato = (cita: string, pagina = 1, motivo: Motivo = 'decision') => ({
  pagina,
  cita,
  motivo,
  porque: 'Conviene ver si sabe justificarlo.',
  formulacion: `¿Y sobre ${cita}?`,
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
  const pedir = (cuerpo: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/proponer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
  const citas = async () => (await s.get(`/api/memorias/${id}/preguntas`)).preguntas.map((h: { cita: string }) => h.cita);
  return { id, pedir, citas };
}

test('pedir preguntas sobre una selección, un párrafo o una página las devuelve propuestas y pendientes', async () => {
  const { pedir, citas } = await conMemoria();
  s.proponerPreguntas = async ({ ambito }: EntradaPreguntas) => [candidato(ambito!.paginas[0].parrafos[0].slice(0, 11))];

  for (const cuerpo of [
    { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL frente' },
    { ambito: 'parrafo', pagina: 1, cita: 'El sistema responde en 20 ms de media.' },
    { ambito: 'pagina', pagina: 2 },
  ]) {
    const res = await pedir(cuerpo);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const [pregunta] = await res.json();
    expect(pregunta).toMatchObject({ origen: 'propuesto', estado: 'pendiente', repreguntas: [] });
  }
  expect(await citas()).toEqual(['PostgreSQL ', 'El sistema ', 'Usamos una ']);
});

test('se descartan las preguntas cuya cita no está dentro del ámbito pedido', async () => {
  const { pedir, citas } = await conMemoria();
  s.proponerPreguntas = async () => [
    candidato('El sistema responde en 20 ms de media'), // in the page, not in the selection
    candidato('Usamos una caché en memoria', 2), // in another page
    candidato('PostgreSQL frente'),
  ];

  const res = await pedir({ ambito: 'seleccion', pagina: 1, cita: 'Elegimos PostgreSQL frente a MongoDB por la integridad referencial.' });

  expect((await res.json()).map((h: { cita: string }) => h.cita)).toEqual(['PostgreSQL frente']);
  expect(await citas()).toEqual(['PostgreSQL frente']);
});

test('llegan como mucho 3 preguntas por petición, en el orden de prioridad del modelo', async () => {
  const frases = Array.from({ length: 12 }, (_, i) => `Frase número ${i + 1}.`);
  const { id } = await (await s.cargar(await crearPdf([[frases]]))).json();
  s.proponerPreguntas = async () => frases.map((f) => candidato(f));

  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/proponer`, {
    method: 'POST',
    body: JSON.stringify({ ambito: 'pagina', pagina: 1 }),
  });

  expect((await res.json()).map((p: { cita: string }) => p.cita)).toEqual(frases.slice(0, 3));
});

test('el modelo recibe las preguntas existentes, descartadas incluidas, y no se añade otra con la misma cita', async () => {
  const { id, pedir, citas } = await conMemoria();
  const propio = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
      method: 'POST',
      body: JSON.stringify({ ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', formulacion: '¿Por qué?' }),
    })
  ).json();
  await fetch(`${s.base}/api/memorias/${id}/preguntas/${propio.id}`, { method: 'PATCH', body: JSON.stringify({ estado: 'descartada' }) });
  let recibidos: EntradaPreguntas['ambito'];
  s.proponerPreguntas = async ({ ambito }) => {
    recibidos = ambito;
    return [candidato('PostgreSQL'), candidato('MongoDB'), candidato('MongoDB')];
  };

  const res = await pedir({ ambito: 'pagina', pagina: 1 });

  expect(recibidos!.existentes.map((h) => [h.cita, h.estado])).toEqual([['PostgreSQL', 'descartada']]);
  expect((await res.json()).map((h: { cita: string }) => h.cita)).toEqual(['MongoDB']);
  expect(await citas()).toEqual(['PostgreSQL', 'MongoDB']);
});

test('un ámbito inválido se rechaza y un fallo del modelo se cuenta', async () => {
  const { pedir, citas } = await conMemoria();
  for (const cuerpo of [null, { ambito: 'seleccion', pagina: 1, cita: 'texto que no está' }, { ambito: 'pagina', pagina: 9 }, { ambito: 'otro', pagina: 1 }])
    expect((await pedir(cuerpo)).status).toBe(400);

  s.proponerPreguntas = async () => {
    throw new Error('Antigravity ha fallado: cuota agotada');
  };
  const res = await pedir({ ambito: 'pagina', pagina: 1 });
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/cuota agotada/);
  expect(await citas()).toEqual([]);
});
