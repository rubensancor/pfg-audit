import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria as the v1 left it on disk: its preguntas in hilos.json, with masculine estados and
// the formulación under «pregunta»; the oldest ones without repreguntas.
async function memoriaDeLaV1() {
  const id = '0f8e2c3a-1b2c-4d5e-8f90-123456789abc';
  const carpeta = join(s.carpetaDatos, id);
  await mkdir(carpeta, { recursive: true });
  const escribir = (nombre: string, datos: unknown) => writeFile(join(carpeta, nombre), JSON.stringify(datos));
  await escribir('memoria.json', {
    id,
    nombre: 'v1.pdf',
    cargada: '2026-05-01T10:00:00.000Z',
    paginas: [{ numero: 1, parrafos: ['Elegimos PostgreSQL frente a MongoDB.'] }, { numero: 2, parrafos: ['Responde en 20 ms.'] }],
    paginasSinTexto: [],
  });
  await escribir('generacion.json', { estado: 'lista' });
  const base = { motivo: 'decision', porque: 'Justificarlo.' };
  await escribir('hilos.json', [
    { ...base, id: 'a', pagina: 1, cita: 'Elegimos PostgreSQL', pregunta: '¿Por qué PostgreSQL?', origen: 'propuesto', estado: 'elegido', repreguntas: ['¿Y MongoDB?'] },
    { ...base, id: 'b', pagina: 1, cita: 'frente a MongoDB', pregunta: '¿Lo comparaste?', origen: 'propuesto', estado: 'descartado' },
    { ...base, id: 'c', pagina: 2, cita: '', pregunta: '¿Cómo lo mediste?', origen: 'propio', estado: 'pendiente', repreguntas: [] },
  ]);
  return id;
}

test('una memoria guardada por la v1 se abre con todas sus preguntas intactas', async () => {
  const id = await memoriaDeLaV1();

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  const base = { motivo: 'decision', porque: 'Justificarlo.', contexto: '' };
  expect(preguntas).toEqual([
    { ...base, id: 'a', pagina: 1, cita: 'Elegimos PostgreSQL', formulacion: '¿Por qué PostgreSQL?', origen: 'propuesto', estado: 'elegida', repreguntas: ['¿Y MongoDB?'] },
    { ...base, id: 'b', pagina: 1, cita: 'frente a MongoDB', formulacion: '¿Lo comparaste?', origen: 'propuesto', estado: 'descartada', repreguntas: [] },
    { ...base, id: 'c', pagina: 2, cita: '', formulacion: '¿Cómo lo mediste?', origen: 'propio', estado: 'pendiente', repreguntas: [] },
  ]);
  expect((await s.get('/api/memorias'))[0].elegidas).toBe(1);
  expect((await s.get(`/api/memorias/${id}/guion`)).preguntas.map((e: { id: string }) => e.id)).toEqual(['a']);
});

test('tras el primer cambio, las preguntas de la v1 se guardan con el formato nuevo y no se pierde ninguna', async () => {
  const id = await memoriaDeLaV1();

  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/c`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ estado: 'elegida', repreguntas: ['¿Con qué carga?'] }),
  });
  expect(res.status).toBe(200);

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((p: { id: string; estado: string }) => [p.id, p.estado])).toEqual([
    ['a', 'elegida'],
    ['b', 'descartada'],
    ['c', 'elegida'],
  ]);
  expect(preguntas[2]).toMatchObject({ formulacion: '¿Cómo lo mediste?', repreguntas: ['¿Con qué carga?'] });
});
