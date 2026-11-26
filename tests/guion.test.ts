import { expect, test, vi } from 'vitest';
import { guion, type Hilo } from '../server/hilos.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

const candidato = (pagina: number, cita: string, pregunta: string) => ({
  pagina,
  cita,
  motivo: 'decision' as const,
  porque: 'Conviene ver si sabe justificarlo.',
  pregunta,
});

test('el guion tiene solo los hilos elegidos, en orden de página y, dentro de cada página, de posición', async () => {
  // The model's priority order, not the memoria's.
  s.proponerHilos = async () => [
    candidato(2, 'responde en 20 ms', 'B'),
    candidato(1, 'por la integridad referencial', 'A2'),
    candidato(1, 'Elegimos PostgreSQL', 'A1'),
    candidato(2, 'El sistema', 'pendiente'),
    candidato(1, 'frente a MongoDB', 'descartado'),
  ];
  const pdf = await crearPdf([
    [['Elegimos PostgreSQL frente a MongoDB', 'por la integridad referencial.']],
    [['El sistema responde en 20 ms de media.']],
  ]);
  const { id } = await (await s.cargar(pdf)).json();
  const hilos: Hilo[] = await vi.waitFor(async () => {
    const { hilos } = await s.get(`/api/memorias/${id}/hilos`);
    if (!hilos.length) throw new Error('aún generando');
    return hilos;
  });
  const decidir = (pregunta: string, cambios: object) =>
    fetch(`${s.base}/api/memorias/${id}/hilos/${hilos.find((h) => h.pregunta === pregunta)!.id}`, {
      method: 'PATCH',
      body: JSON.stringify(cambios),
    });
  for (const p of ['B', 'A2', 'A1']) await decidir(p, { estado: 'elegido' });
  await decidir('descartado', { estado: 'descartado' });
  await decidir('A1', { pregunta: '¿Por qué PostgreSQL?', repreguntas: ['¿Y MongoDB?'] });

  const res = await fetch(`${s.base}/api/memorias/${id}/guion`);

  expect(res.status).toBe(200);
  expect((await res.json()).map(({ id: _, ...e }: { id: string }) => e)).toEqual([
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', pregunta: '¿Por qué PostgreSQL?', repreguntas: ['¿Y MongoDB?'] },
    { pagina: 1, cita: 'por la integridad referencial', motivo: 'decision', pregunta: 'A2', repreguntas: [] },
    { pagina: 2, cita: 'responde en 20 ms', motivo: 'decision', pregunta: 'B', repreguntas: [] },
  ]);
});

test('el guion de una memoria que no existe da 404', async () => {
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/guion`)).status).toBe(404);
});

// shortcut: no API creates a hilo de página entera until #8; move this to the API then.
test('un hilo de página entera va en el guion sin cita, antes que los de su página con cita', () => {
  const hilo = (pagina: number, cita: string, pregunta: string): Hilo => ({
    ...candidato(pagina, cita, pregunta),
    id: pregunta,
    origen: 'propio',
    estado: 'elegido',
    repreguntas: [],
  });
  const paginas = [{ numero: 1, parrafos: ['Figura 3. Arquitectura del sistema.'] }];

  expect(guion([hilo(1, 'Arquitectura', '¿Qué hace?'), hilo(1, '', '¿Qué muestra la figura?')], paginas)).toEqual([
    { id: '¿Qué muestra la figura?', pagina: 1, motivo: 'decision', pregunta: '¿Qué muestra la figura?', repreguntas: [] },
    { id: '¿Qué hace?', pagina: 1, cita: 'Arquitectura', motivo: 'decision', pregunta: '¿Qué hace?', repreguntas: [] },
  ]);
});
