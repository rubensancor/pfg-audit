import { expect, test, vi } from 'vitest';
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

test('el guion tiene solo las preguntas elegidas, en orden de página y, dentro de cada página, de posición', async () => {
  // The model's priority order, not the memoria's.
  s.proponerPreguntas = async () => [
    candidato(2, 'responde en 20 ms', 'B'),
    candidato(1, 'por la integridad referencial', 'A2'),
    candidato(1, 'Elegimos PostgreSQL', 'A1'),
    candidato(2, 'El sistema', 'pendiente'),
    candidato(1, 'frente a MongoDB', 'descartada'),
  ];
  const pdf = await crearPdf([
    [['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.']],
    [['El sistema responde en 20 ms de media.']],
  ]);
  const { id } = await (await s.cargar(pdf)).json();
  const preguntas: Pregunta[] = await vi.waitFor(async () => {
    const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
    if (!preguntas.length) throw new Error('aún generando');
    return preguntas;
  });
  const decidir = (formulacion: string, cambios: object) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${preguntas.find((h) => h.formulacion === formulacion)!.id}`, {
      method: 'PATCH',
      body: JSON.stringify(cambios),
    });
  for (const p of ['B', 'A2', 'A1']) await decidir(p, { estado: 'elegida' });
  await decidir('descartada', { estado: 'descartada' });
  await decidir('A1', { formulacion: '¿Por qué PostgreSQL?', repreguntas: ['¿Y MongoDB?'] });

  const res = await fetch(`${s.base}/api/memorias/${id}/guion`);

  expect(res.status).toBe(200);
  expect((await res.json()).map(({ id: _, ...e }: { id: string }) => e)).toEqual([
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', formulacion: '¿Por qué PostgreSQL?', repreguntas: ['¿Y MongoDB?'] },
    { pagina: 1, cita: 'por la integridad referencial', motivo: 'decision', formulacion: 'A2', repreguntas: [] },
    { pagina: 2, cita: 'responde en 20 ms', motivo: 'decision', formulacion: 'B', repreguntas: [] },
  ]);
});

test('el guion de una memoria que no existe da 404', async () => {
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/guion`)).status).toBe(404);
});

// shortcut: no API creates a pregunta de página entera until #8; move this to the API then.
test('una pregunta de página entera va en el guion sin cita, antes que las de su página con cita', () => {
  const pregunta = (pagina: number, cita: string, formulacion: string): Pregunta => ({
    ...candidato(pagina, cita, formulacion),
    id: formulacion,
    contexto: '',
    origen: 'propio',
    estado: 'elegida',
    repreguntas: [],
  });
  const paginas = [{ numero: 1, parrafos: ['Figura 3. Arquitectura del sistema.'] }];

  expect(guion([pregunta(1, 'Arquitectura', '¿Qué hace?'), pregunta(1, '', '¿Qué muestra la figura?')], paginas)).toEqual([
    { id: '¿Qué muestra la figura?', pagina: 1, motivo: 'decision', formulacion: '¿Qué muestra la figura?', repreguntas: [] },
    { id: '¿Qué hace?', pagina: 1, cita: 'Arquitectura', motivo: 'decision', formulacion: '¿Qué hace?', repreguntas: [] },
  ]);
});
