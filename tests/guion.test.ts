import { expect, test } from 'vitest';
import { guion, type Pregunta } from '../server/preguntas.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const candidato = (pagina: number, cita: string, formulacion: string) => ({
  pagina,
  cita,
  motivo: 'decision' as const,
  porque: 'Conviene ver si sabe justificarlo.',
  formulacion,
});

test('el guion tiene solo las preguntas en el guion, en orden de página y, dentro de cada página, de posición, con su contexto, su porqué y sus apuntes', async () => {
  const pdf = await crearPdf([
    [['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.']],
    [['El sistema responde en 20 ms de media.']],
  ]);
  const { id } = await (await s.cargar(pdf)).json();
  // Preguntas propias, in the guion from birth, created out of the memoria's order.
  const preguntas: Pregunta[] = [];
  for (const c of [candidato(2, 'responde en 20 ms', 'B'), candidato(1, 'por la integridad referencial', 'A2'), candidato(1, 'Elegimos PostgreSQL', 'A1')])
    preguntas.push(await (await fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify({ ...c, ambito: 'seleccion' }) })).json());
  // Two propuestas: one left undecided, one descartada.
  const proponer = async (c: ReturnType<typeof candidato>) => {
    s.proponerPreguntas = async () => [c];
    preguntas.push(...(await s.proponer(id, c.pagina)));
  };
  await proponer(candidato(2, 'El sistema', 'propuesta'));
  await proponer(candidato(1, 'frente a MongoDB', 'descartada'));
  const decidir = (formulacion: string, cambios: object) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${preguntas.find((h) => h.formulacion === formulacion)!.id}`, {
      method: 'PATCH',
      body: JSON.stringify(cambios),
    });
  await decidir('descartada', { estado: 'descartada' });
  await decidir('A1', { formulacion: '¿Por qué PostgreSQL?', repreguntas: ['¿Y MongoDB?'], contexto: 'Lo justifica en el capítulo 3.' });
  const apuntar = (ruta: string, texto: string) => fetch(`${s.base}/api/memorias/${id}${ruta}`, { method: 'PUT', body: JSON.stringify({ texto }) });
  await apuntar('/apuntes/general', 'Expone con soltura.');
  await apuntar(`/preguntas/${preguntas.find((p) => p.formulacion === 'B')!.id}/apunte`, 'Lo mide bien.');

  const res = await fetch(`${s.base}/api/memorias/${id}/guion`);

  expect(res.status).toBe(200);
  const { general, entradas: enGuion } = await res.json();
  expect(general).toBe('Expone con soltura.');
  expect(enGuion.map(({ id: _, ...e }: { id: string }) => e)).toEqual([
    {
      pagina: 1,
      cita: 'Elegimos PostgreSQL',
      motivo: 'decision',
      porque: 'Conviene ver si sabe justificarlo.',
      contexto: 'Lo justifica en el capítulo 3.',
      formulacion: '¿Por qué PostgreSQL?',
      repreguntas: ['¿Y MongoDB?'],
      apunte: '',
    },
    { pagina: 1, cita: 'por la integridad referencial', motivo: 'decision', porque: 'Conviene ver si sabe justificarlo.', contexto: '', formulacion: 'A2', repreguntas: [], apunte: '' },
    { pagina: 2, cita: 'responde en 20 ms', motivo: 'decision', porque: 'Conviene ver si sabe justificarlo.', contexto: '', formulacion: 'B', repreguntas: [], apunte: 'Lo mide bien.' },
  ]);
});

test('las anotaciones van al guion entre las preguntas, en orden de lectura y sin apunte', async () => {
  const pdf = await crearPdf([[['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.']], [['El sistema responde en 20 ms de media.']]]);
  const { id } = await (await s.cargar(pdf)).json();
  const crear = (ruta: string, cuerpo: object) => fetch(`${s.base}/api/memorias/${id}/${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo) });
  await crear('anotaciones', { pagina: 2, cita: 'responde en 20 ms', comentario: '¿Medido cómo?' });
  await crear('preguntas', { ...candidato(1, 'por la integridad referencial', 'A'), ambito: 'seleccion' });
  await crear('anotaciones', { pagina: 1, cita: 'frente a MongoDB' });

  const { entradas } = await s.get(`/api/memorias/${id}/guion`);

  expect(entradas).toEqual([
    { id: expect.any(String), pagina: 1, cita: 'frente a MongoDB', comentario: '' },
    expect.objectContaining({ pagina: 1, cita: 'por la integridad referencial', formulacion: 'A', apunte: '' }),
    { id: expect.any(String), pagina: 2, cita: 'responde en 20 ms', comentario: '¿Medido cómo?' },
  ]);
});

test('el guion de una memoria que no existe da 404', async () => {
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/guion`)).status).toBe(404);
});

// shortcut: no API creates a pregunta de página entera until #8; move this to the API then.
test('una pregunta de página entera va en el guion sin cita, antes que las de su página con cita, y cada una lleva su hilo si lo tiene', () => {
  const pregunta = (pagina: number, cita: string, formulacion: string): Pregunta => ({
    ...candidato(pagina, cita, formulacion),
    id: formulacion,
    contexto: '',
    origen: 'propio',
    estado: 'guion',
    repreguntas: [],
  });
  const paginas = [{ numero: 1, parrafos: ['Figura 3. Arquitectura del sistema.'] }];

  expect(guion([{ ...pregunta(1, 'Arquitectura', '¿Qué hace?'), hilo: 'h1' }, pregunta(1, '', '¿Qué muestra la figura?')], paginas)).toEqual([
    { id: '¿Qué muestra la figura?', pagina: 1, motivo: 'decision', porque: 'Conviene ver si sabe justificarlo.', contexto: '', formulacion: '¿Qué muestra la figura?', repreguntas: [] },
    { id: '¿Qué hace?', pagina: 1, cita: 'Arquitectura', motivo: 'decision', porque: 'Conviene ver si sabe justificarlo.', contexto: '', formulacion: '¿Qué hace?', repreguntas: [], hilo: 'h1' },
  ]);
});
