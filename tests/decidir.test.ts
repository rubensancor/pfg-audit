import { expect, test, vi } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria with one pregunta propuesta, once generated.
async function conUnaPregunta() {
  s.proponerPreguntas = async () => [
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'Justificarlo.', formulacion: '¿Por qué?' },
  ];
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const [pregunta] = await vi.waitFor(async () => {
    const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
    if (!preguntas.length) throw new Error('aún generando');
    return preguntas;
  });
  const cambiar = (cambios: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${pregunta.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambios),
    });
  const guardado = async () => (await s.get(`/api/memorias/${id}/preguntas`)).preguntas[0];
  return { id, pregunta, cambiar, guardado };
}

test('una pregunta pasa de pendiente a elegida o descartada, y de vuelta', async () => {
  const { pregunta, cambiar, guardado } = await conUnaPregunta();
  expect(pregunta.estado).toBe('pendiente');

  for (const estado of ['elegida', 'pendiente', 'descartada', 'elegida', 'descartada', 'pendiente']) {
    const res = await cambiar({ estado });
    expect(res.status).toBe(200);
    expect((await res.json()).estado).toBe(estado);
    expect((await guardado()).estado).toBe(estado);
  }
});

test('se reescribe la formulación de una pregunta y se añaden, editan y quitan sus repreguntas', async () => {
  const { pregunta, cambiar, guardado } = await conUnaPregunta();
  expect(pregunta.repreguntas).toEqual([]);

  await cambiar({ formulacion: '¿Por qué PostgreSQL y no MongoDB?' });
  await cambiar({ repreguntas: ['¿Qué es la integridad referencial?', '¿Y si los datos no tuvieran relaciones?'] });
  expect(await guardado()).toMatchObject({
    formulacion: '¿Por qué PostgreSQL y no MongoDB?',
    repreguntas: ['¿Qué es la integridad referencial?', '¿Y si los datos no tuvieran relaciones?'],
  });

  await cambiar({ repreguntas: ['¿Qué es para ti la integridad referencial?'] });
  expect((await guardado()).repreguntas).toEqual(['¿Qué es para ti la integridad referencial?']);

  await cambiar({ repreguntas: [] });
  expect(await guardado()).toMatchObject({ formulacion: '¿Por qué PostgreSQL y no MongoDB?', repreguntas: [] });
});

test('una pregunta empieza sin contexto, y se le pone, se edita y se quita', async () => {
  const { pregunta, cambiar, guardado } = await conUnaPregunta();
  expect(pregunta.contexto).toBe('');

  const res = await cambiar({ contexto: '  En el capítulo 3 eliges la base de datos.  ' });
  expect(res.status).toBe(200);
  expect((await res.json()).contexto).toBe('En el capítulo 3 eliges la base de datos.');
  await cambiar({ contexto: 'En el capítulo 3 comparas dos bases de datos.' });
  expect(await guardado()).toMatchObject({ contexto: 'En el capítulo 3 comparas dos bases de datos.', formulacion: '¿Por qué?' });

  await cambiar({ contexto: '' });
  expect((await guardado()).contexto).toBe('');
});

test('los cambios no válidos se rechazan y no tocan la pregunta', async () => {
  const { pregunta, cambiar, guardado } = await conUnaPregunta();

  for (const cambios of [{ estado: 'archivado' }, { formulacion: '  ' }, { repreguntas: '¿Y?' }, { repreguntas: [3] }, { contexto: 3 }])
    expect((await cambiar(cambios)).status).toBe(400);
  // Only the docente's fields change: the rest of the pregunta is what the tool checked.
  await cambiar({ cita: 'Otra cita', origen: 'propio', estado: 'elegida' });

  expect(await guardado()).toEqual({ ...pregunta, estado: 'elegida' });
});

test('una pregunta que no existe da 404', async () => {
  const { id } = await conUnaPregunta();
  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/no-existe`, { method: 'PATCH', body: '{"estado":"elegida"}' });
  expect(res.status).toBe(404);
});

test('la lista de memorias dice cuántas preguntas ha elegido el docente en cada una', async () => {
  const { cambiar } = await conUnaPregunta();
  expect((await s.get('/api/memorias'))[0].elegidas).toBe(0);

  await cambiar({ estado: 'elegida' });
  expect((await s.get('/api/memorias'))[0].elegidas).toBe(1);

  await cambiar({ estado: 'descartada' });
  expect((await s.get('/api/memorias'))[0].elegidas).toBe(0);
});
