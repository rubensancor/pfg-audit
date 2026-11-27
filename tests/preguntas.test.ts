import type { AddressInfo } from 'node:net';
import { expect, test, vi } from 'vitest';
import { arrancar } from '../server/app.ts';
import type { Motivo } from '../server/preguntas.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const memoria = () =>
  crearPdf([
    [['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.']],
    [['El sistema responde en 20 ms de media.']],
  ]);

// Polls the API like the reader does, until the generation is no longer running.
async function preguntasCuandoTermine(id: string) {
  return vi.waitFor(async () => {
    const r = await s.get(`/api/memorias/${id}/preguntas`);
    if (r.generacion.estado === 'generando') throw new Error('aún generando');
    return r;
  });
}

const candidato = (pagina: number, cita: string, motivo: Motivo = 'decision') => ({
  pagina,
  cita,
  motivo,
  porque: 'Conviene ver si sabe justificarlo.',
  formulacion: '¿Por qué esa elección?',
});

test('cargar una memoria la devuelve al momento con las preguntas generándose, y luego llegan las preguntas', async () => {
  let responder = (_: ReturnType<typeof candidato>[]) => {};
  s.proponerPreguntas = () => new Promise((r) => (responder = r));

  const cargada = await (await s.cargar(await memoria())).json();

  expect(cargada.generacion).toEqual({ estado: 'generando' });
  responder([
    candidato(1, 'Elegimos PostgreSQL frente a MongoDB'),
    candidato(2, 'responde en 20 ms de media', 'resultado'),
  ]);
  const { generacion, preguntas } = await preguntasCuandoTermine(cargada.id);
  expect(generacion).toEqual({ estado: 'lista' });
  expect(preguntas).toEqual([
    {
      id: expect.any(String),
      pagina: 1,
      cita: 'Elegimos PostgreSQL frente a MongoDB',
      motivo: 'decision',
      porque: 'Conviene ver si sabe justificarlo.',
      formulacion: '¿Por qué esa elección?',
      contexto: '',
      origen: 'propuesto',
      estado: 'pendiente',
      repreguntas: [],
    },
    expect.objectContaining({ pagina: 2, motivo: 'resultado', origen: 'propuesto', estado: 'pendiente' }),
  ]);
  expect((await s.get(`/api/memorias/${cargada.id}`)).generacion).toEqual({ estado: 'lista' });
});

test('solo se aceptan las preguntas cuya cita aparece en la memoria, normalizando espacios, guiones y ligaduras', async () => {
  const pdf = await crearPdf([
    [['Los resultados con el algo-', 'ritmo propuesto mejoran la fiabilidad del machine-', 'learning.']],
    [['Conclusiones del trabajo.']],
  ]);
  s.proponerPreguntas = async () => [
    candidato(1, 'el algoritmo propuesto'), // hyphenated across two lines
    candidato(1, 'Los   resultados\ncon'), // different whitespace
    candidato(1, 'mejoran la ﬁabilidad'), // "fi" typographic ligature
    candidato(1, 'del machine-learning'), // a real compound word split at the end of a line
    candidato(1, 'Usamos redes neuronales profundas'), // invented
    { ...candidato(2, 'Conclusiones del trabajo'), motivo: 'autoria' as Motivo }, // not one of the six motivos
    { ...candidato(2, 'Conclusiones del trabajo'), motivo: 'constructor' as Motivo }, // nor an object built-in
  ];

  const { id } = await (await s.cargar(pdf)).json();
  const { preguntas } = await preguntasCuandoTermine(id);

  expect(preguntas.map((h: { cita: string }) => h.cita)).toEqual([
    'el algoritmo propuesto',
    'Los   resultados\ncon',
    'mejoran la ﬁabilidad',
    'del machine-learning',
  ]);
});

test('una pregunta con el número del pie de página va a la página del PDF donde está su cita, la más cercana si se repite', async () => {
  const pdf = await crearPdf([
    [['Portada']],
    [['Índice']],
    [['Usamos una caché en memoria.', '1']],
    [['La caché reduce la latencia.', '2']],
    [['Anexo.', '3']],
    [['La caché reduce la latencia.', '4']],
  ]);
  s.proponerPreguntas = async () => [
    candidato(1, 'Usamos una caché en memoria.'), // printed 1, PDF 3
    candidato(2, 'La caché reduce la latencia.', 'resultado'), // printed 2, PDF 4; also on PDF 6
  ];

  const { id } = await (await s.cargar(pdf)).json();
  const { preguntas } = await preguntasCuandoTermine(id);

  expect(preguntas.map((h: { pagina: number; cita: string }) => [h.pagina, h.cita])).toEqual([
    [3, 'Usamos una caché en memoria.'],
    [4, 'La caché reduce la latencia.'],
  ]);
});

test('una pregunta cuya cita cierra una página y que el modelo pone en la siguiente va a la página de su cita', async () => {
  const pdf = await crearPdf([
    [['Introducción.', 'El esquema se actualiza solo en cada arranque.', '35']],
    [['Diseño de la API.', '36']],
  ]);
  s.proponerPreguntas = async () => [candidato(2, 'El esquema se actualiza solo en cada arranque.')];

  const { id } = await (await s.cargar(pdf)).json();
  const { preguntas } = await preguntasCuandoTermine(id);

  expect(preguntas.map((h: { pagina: number; cita: string }) => [h.pagina, h.cita])).toEqual([
    [1, 'El esquema se actualiza solo en cada arranque.'],
  ]);
});

test('como mucho quedan 10 preguntas, en el orden de prioridad del modelo', async () => {
  const pdf = await crearPdf([[Array.from({ length: 12 }, (_, i) => `Frase número ${i + 1}.`)]]);
  s.proponerPreguntas = async () => Array.from({ length: 12 }, (_, i) => candidato(1, `Frase número ${i + 1}.`));

  const { id } = await (await s.cargar(pdf)).json();
  const { preguntas } = await preguntasCuandoTermine(id);

  expect(preguntas.map((h: { cita: string }) => h.cita)).toEqual(
    Array.from({ length: 10 }, (_, i) => `Frase número ${i + 1}.`),
  );
});

test('una generación fallida dice por qué y se puede reintentar sin volver a cargar la memoria', async () => {
  s.proponerPreguntas = async () => {
    throw new Error('Antigravity ha fallado: cuota agotada');
  };
  const { id } = await (await s.cargar(await memoria())).json();

  expect(await preguntasCuandoTermine(id)).toEqual({
    generacion: { estado: 'fallida', error: 'Antigravity ha fallado: cuota agotada', causa: 'otro' },
    preguntas: [],
  });

  s.proponerPreguntas = async () => [candidato(1, 'Elegimos PostgreSQL frente a MongoDB')];
  const reintento = await fetch(`${s.base}/api/memorias/${id}/preguntas/generar`, { method: 'POST' });

  expect(reintento.status).toBe(202);
  const { generacion, preguntas } = await preguntasCuandoTermine(id);
  expect(generacion).toEqual({ estado: 'lista' });
  expect(preguntas).toHaveLength(1);
  const otraVez = await fetch(`${s.base}/api/memorias/${id}/preguntas/generar`, { method: 'POST' });
  expect(otraVez.status).toBe(409);
});

test('una generación que se cortó porque se cerró la herramienta aparece como fallida y se puede reintentar', async () => {
  s.proponerPreguntas = () => new Promise(() => {}); // never answers: the tool is closed mid-generation
  const { id } = await (await s.cargar(await memoria())).json();

  // The tool is started again on the same data folder.
  const modelo = { proponerPreguntas: async () => [candidato(1, 'Elegimos PostgreSQL frente a MongoDB')], conversar: s.conversar, redactarBorrador: s.redactarBorrador, disponibilidad: s.disponibilidad };
  const otro = arrancar({ carpetaDatos: s.carpetaDatos, modelo }, 0);
  await new Promise((r) => otro.once('listening', r));
  const base = `http://127.0.0.1:${(otro.address() as AddressInfo).port}`;
  try {
    const { generacion } = await (await fetch(`${base}/api/memorias/${id}/preguntas`)).json();
    expect(generacion.estado).toBe('fallida');
    expect(generacion.error).toMatch(/se interrumpió/);
    expect((await fetch(`${base}/api/memorias/${id}/preguntas/generar`, { method: 'POST' })).status).toBe(202);
  } finally {
    otro.close();
  }
});
