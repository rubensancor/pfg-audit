import { expect, test, vi } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria with one hilo propuesto, once generated.
async function conUnHilo() {
  s.proponerHilos = async () => [
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'Justificarlo.', pregunta: '¿Por qué?' },
  ];
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const [hilo] = await vi.waitFor(async () => {
    const { hilos } = await s.get(`/api/memorias/${id}/hilos`);
    if (!hilos.length) throw new Error('aún generando');
    return hilos;
  });
  const cambiar = (cambios: unknown) =>
    fetch(`${s.base}/api/memorias/${id}/hilos/${hilo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambios),
    });
  const guardado = async () => (await s.get(`/api/memorias/${id}/hilos`)).hilos[0];
  return { id, hilo, cambiar, guardado };
}

test('un hilo pasa de pendiente a elegido o descartado, y de vuelta', async () => {
  const { hilo, cambiar, guardado } = await conUnHilo();
  expect(hilo.estado).toBe('pendiente');

  for (const estado of ['elegido', 'pendiente', 'descartado', 'elegido', 'descartado', 'pendiente']) {
    const res = await cambiar({ estado });
    expect(res.status).toBe(200);
    expect((await res.json()).estado).toBe(estado);
    expect((await guardado()).estado).toBe(estado);
  }
});

test('se reescribe la pregunta de un hilo y se añaden, editan y quitan sus repreguntas', async () => {
  const { hilo, cambiar, guardado } = await conUnHilo();
  expect(hilo.repreguntas).toEqual([]);

  await cambiar({ pregunta: '¿Por qué PostgreSQL y no MongoDB?' });
  await cambiar({ repreguntas: ['¿Qué es la integridad referencial?', '¿Y si los datos no tuvieran relaciones?'] });
  expect(await guardado()).toMatchObject({
    pregunta: '¿Por qué PostgreSQL y no MongoDB?',
    repreguntas: ['¿Qué es la integridad referencial?', '¿Y si los datos no tuvieran relaciones?'],
  });

  await cambiar({ repreguntas: ['¿Qué es para ti la integridad referencial?'] });
  expect((await guardado()).repreguntas).toEqual(['¿Qué es para ti la integridad referencial?']);

  await cambiar({ repreguntas: [] });
  expect(await guardado()).toMatchObject({ pregunta: '¿Por qué PostgreSQL y no MongoDB?', repreguntas: [] });
});

test('los cambios no válidos se rechazan y no tocan el hilo', async () => {
  const { hilo, cambiar, guardado } = await conUnHilo();

  for (const cambios of [{ estado: 'archivado' }, { pregunta: '  ' }, { repreguntas: '¿Y?' }, { repreguntas: [3] }])
    expect((await cambiar(cambios)).status).toBe(400);
  // Only the docente's fields change: the rest of the hilo is what the tool checked.
  await cambiar({ cita: 'Otra cita', origen: 'propio', estado: 'elegido' });

  expect(await guardado()).toEqual({ ...hilo, estado: 'elegido' });
});

test('un hilo que no existe da 404', async () => {
  const { id } = await conUnHilo();
  const res = await fetch(`${s.base}/api/memorias/${id}/hilos/no-existe`, { method: 'PATCH', body: '{"estado":"elegido"}' });
  expect(res.status).toBe(404);
});

test('la lista de memorias dice cuántos hilos ha elegido el docente en cada una', async () => {
  const { cambiar } = await conUnHilo();
  expect((await s.get('/api/memorias'))[0].elegidos).toBe(0);

  await cambiar({ estado: 'elegido' });
  expect((await s.get('/api/memorias'))[0].elegidos).toBe(1);

  await cambiar({ estado: 'descartado' });
  expect((await s.get('/api/memorias'))[0].elegidos).toBe(0);
});
