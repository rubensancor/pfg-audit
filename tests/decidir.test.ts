import { expect, test } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria with one pregunta propuesta, asked for on its page.
async function conUnaPregunta() {
  s.proponerPreguntas = async () => [
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'Justificarlo.', formulacion: '¿Por qué?' },
  ];
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const [pregunta] = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas/proponer`, { method: 'POST', body: JSON.stringify({ ambito: 'pagina', pagina: 1 }) })
  ).json();
  const cambiar = (cambios: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${pregunta.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambios),
    });
  const guardado = async () => (await s.get(`/api/memorias/${id}/preguntas`)).preguntas[0];
  return { id, pregunta, cambiar, guardado };
}

test('una propuesta pasa al guion o a descartada, y una descartada vuelve al guion', async () => {
  const { pregunta, cambiar, guardado } = await conUnaPregunta();
  expect(pregunta.estado).toBe('propuesta');

  for (const estado of ['guion', 'descartada', 'guion', 'propuesta', 'descartada']) {
    const res = await cambiar({ estado });
    expect(res.status).toBe(200);
    expect((await res.json()).estado).toBe(estado);
    expect((await guardado()).estado).toBe(estado);
  }
});

test('los estados de antes ya no existen', async () => {
  const { cambiar, guardado } = await conUnaPregunta();

  for (const estado of ['pendiente', 'elegida']) expect((await cambiar({ estado })).status).toBe(400);
  expect((await guardado()).estado).toBe('propuesta');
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
  await cambiar({ cita: 'Otra cita', origen: 'propio', estado: 'guion' });

  expect(await guardado()).toEqual({ ...pregunta, estado: 'guion' });
});

test('una pregunta que no existe da 404', async () => {
  const { id } = await conUnaPregunta();
  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/no-existe`, { method: 'PATCH', body: '{"estado":"guion"}' });
  expect(res.status).toBe(404);
});

test('la lista de memorias dice cuántas preguntas hay en el guion de cada una', async () => {
  const { cambiar } = await conUnaPregunta();
  expect((await s.get('/api/memorias'))[0].enGuion).toBe(0);

  await cambiar({ estado: 'guion' });
  expect((await s.get('/api/memorias'))[0].enGuion).toBe(1);

  await cambiar({ estado: 'descartada' });
  expect((await s.get('/api/memorias'))[0].enGuion).toBe(0);
});

test('una pregunta propia cuenta en el guion de la lista de memorias desde que se crea', async () => {
  const { id } = await conUnaPregunta();
  await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
    method: 'POST',
    body: JSON.stringify({ ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Qué más?' }),
  });

  expect((await s.get('/api/memorias'))[0].enGuion).toBe(1);
});
