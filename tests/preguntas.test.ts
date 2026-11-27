import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { aceptarPropuestos, type Motivo } from '../server/preguntas.ts';
import type { Pagina } from '../server/extraccion.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const candidato = (pagina: number, cita: string, motivo: Motivo = 'decision') => ({
  pagina,
  cita,
  motivo,
  porque: 'Conviene ver si sabe justificarlo.',
  formulacion: '¿Por qué esa elección?',
});

test('cargar una memoria no llama al modelo y la memoria llega sin preguntas ni estado de generación', async () => {
  let llamado = false;
  s.proponerPreguntas = async () => {
    llamado = true;
    return [candidato(1, 'Elegimos PostgreSQL frente a MongoDB')];
  };

  const cargada = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();

  expect(cargada).not.toHaveProperty('generacion');
  expect(await s.get(`/api/memorias/${cargada.id}/preguntas`)).toEqual({ preguntas: [] });
  expect(await s.get(`/api/memorias/${cargada.id}`)).not.toHaveProperty('generacion');
  expect((await s.get('/api/memorias'))[0]).not.toHaveProperty('generacion');
  expect((await fetch(`${s.base}/api/memorias/${cargada.id}/preguntas/generar`, { method: 'POST' })).status).toBe(404);
  expect(llamado).toBe(false);
});

test.each([{ estado: 'generando' }, { estado: 'fallida', error: 'cuota agotada' }, { estado: 'lista' }])(
  'una memoria antigua con estado de generación guardado ($estado) se abre sin error y sin ese estado',
  async (generacion) => {
    const id = '0f8e2c3a-1b2c-4d5e-8f90-123456789abc';
    const carpeta = join(s.carpetaDatos, id);
    await mkdir(carpeta, { recursive: true });
    await writeFile(
      join(carpeta, 'memoria.json'),
      JSON.stringify({ id, nombre: 'antigua.pdf', cargada: '2026-05-01T10:00:00.000Z', paginas: [{ numero: 1, parrafos: ['Uno.'] }], paginasSinTexto: [] }),
    );
    await writeFile(join(carpeta, 'generacion.json'), JSON.stringify(generacion));

    const res = await fetch(`${s.base}/api/memorias/${id}`);

    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty('generacion');
    expect(await s.get(`/api/memorias/${id}/preguntas`)).toEqual({ preguntas: [] });
    expect((await s.get('/api/memorias'))[0]).not.toHaveProperty('generacion');
  },
);

const pagina = (numero: number, ...parrafos: string[]): Pagina => ({ numero, parrafos });

test('solo se aceptan las preguntas cuya cita aparece en la memoria, normalizando espacios, guiones y ligaduras', () => {
  const paginas = [
    pagina(1, 'Los resultados con el algo- ritmo propuesto mejoran la fiabilidad del machine- learning.'),
    pagina(2, 'Conclusiones del trabajo.'),
  ];

  // One at a time: this is about the quotes, not the cap per request.
  const aceptados = [
    candidato(1, 'el algoritmo propuesto'), // hyphenated across two lines
    candidato(1, 'Los   resultados\ncon'), // different whitespace
    candidato(1, 'mejoran la ﬁabilidad'), // "fi" typographic ligature
    candidato(1, 'del machine-learning'), // a real compound word split at the end of a line
    candidato(1, 'Usamos redes neuronales profundas'), // invented
    { ...candidato(2, 'Conclusiones del trabajo'), motivo: 'autoria' as Motivo }, // not one of the six motivos
    { ...candidato(2, 'Conclusiones del trabajo'), motivo: 'constructor' as Motivo }, // nor an object built-in
  ].flatMap((c) => aceptarPropuestos([c], paginas));

  expect(aceptados.map((p) => p.cita)).toEqual([
    'el algoritmo propuesto',
    'Los   resultados\ncon',
    'mejoran la ﬁabilidad',
    'del machine-learning',
  ]);
});

test('una pregunta con el número del pie de página va a la página del PDF donde está su cita, la más cercana si se repite', () => {
  const paginas = [
    pagina(1, 'Portada'),
    pagina(2, 'Índice'),
    pagina(3, 'Usamos una caché en memoria.', '1'),
    pagina(4, 'La caché reduce la latencia.', '2'),
    pagina(5, 'Anexo.', '3'),
    pagina(6, 'La caché reduce la latencia.', '4'),
  ];

  const aceptados = aceptarPropuestos(
    [
      candidato(1, 'Usamos una caché en memoria.'), // printed 1, PDF 3
      candidato(2, 'La caché reduce la latencia.', 'resultado'), // printed 2, PDF 4; also on PDF 6
    ],
    paginas,
  );

  expect(aceptados.map((p) => [p.pagina, p.cita])).toEqual([
    [3, 'Usamos una caché en memoria.'],
    [4, 'La caché reduce la latencia.'],
  ]);
});

test('una pregunta cuya cita cierra una página y que el modelo pone en la siguiente va a la página de su cita', () => {
  const paginas = [pagina(1, 'Introducción.', 'El esquema se actualiza solo en cada arranque.', '35'), pagina(2, 'Diseño de la API.', '36')];

  const aceptados = aceptarPropuestos([candidato(2, 'El esquema se actualiza solo en cada arranque.')], paginas);

  expect(aceptados.map((p) => [p.pagina, p.cita])).toEqual([[1, 'El esquema se actualiza solo en cada arranque.']]);
});
