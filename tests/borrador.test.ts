import { expect, test } from 'vitest';
import { FalloModelo, type EntradaBorrador } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria with one pregunta propuesta, asked for on its page, and how to ask for its borrador.
async function conUnaPregunta() {
  s.proponerPreguntas = async () => [
    { pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'Justificarlo.', formulacion: '¿Por qué?' },
  ];
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const [pregunta] = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas/proponer`, { method: 'POST', body: JSON.stringify({ ambito: 'pagina', pagina: 1 }) })
  ).json();
  const pedirBorrador = (preguntaId = pregunta.id) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${preguntaId}/borrador`, { method: 'POST' });
  const guardada = async () => (await s.get(`/api/memorias/${id}/preguntas`)).preguntas[0];
  return { id, pregunta, pedirBorrador, guardada };
}

test('sin hilo, el borrador sale de la cita, el motivo y el porqué, y la pregunta no cambia', async () => {
  const { pregunta, pedirBorrador, guardada } = await conUnaPregunta();
  const recibidas: EntradaBorrador[] = [];
  s.redactarBorrador = async (e) => {
    recibidas.push(e);
    return { formulacion: '¿Por qué PostgreSQL y no MongoDB?', contexto: 'En la página 1 eliges la base de datos [p. 1].' };
  };

  const res = await pedirBorrador();

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    formulacion: '¿Por qué PostgreSQL y no MongoDB?',
    contexto: 'En la página 1 eliges la base de datos [p. 1].',
  });
  expect(recibidas).toHaveLength(1);
  expect(recibidas[0].pregunta).toMatchObject({ pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', porque: 'Justificarlo.' });
  expect(recibidas[0].hilo).toBeUndefined();
  expect(recibidas[0].paginas[0].parrafos[0]).toContain('Elegimos PostgreSQL');
  expect(await guardada()).toEqual(pregunta);
});

test('con hilo, el borrador recibe la conversación del hilo de la pregunta', async () => {
  const { id, pregunta, pedirBorrador, guardada } = await conUnaPregunta();
  const hilo = await (
    await fetch(`${s.base}/api/memorias/${id}/hilos`, { method: 'POST', body: JSON.stringify({ pregunta: pregunta.id }) })
  ).json();
  s.conversar = async () => ({ respuesta: 'Dice que por la integridad [p. 1].', conversacion: 'c' });
  await fetch(`${s.base}/api/memorias/${id}/hilos/${hilo.id}/mensajes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mensaje: '¿Qué justificación da?', pagina: 1 }),
  });
  let recibida: EntradaBorrador | undefined;
  s.redactarBorrador = async (e) => {
    recibida = e;
    return { formulacion: '¿Qué entiendes por integridad?', contexto: '' };
  };

  const res = await pedirBorrador();

  expect(await res.json()).toEqual({ formulacion: '¿Qué entiendes por integridad?', contexto: '' });
  expect(recibida?.pregunta).toMatchObject({ cita: 'Elegimos PostgreSQL', motivo: 'decision' });
  expect(recibida?.hilo).toEqual([
    { rol: 'docente', texto: '¿Qué justificación da?', pagina: 1 },
    { rol: 'chat', partes: ['Dice que por la integridad ', { pagina: 1, existe: true }, '.'] },
  ]);
  expect((await guardada()).formulacion).toBe('¿Por qué?');
});

test('un borrador de una pregunta que no existe da 404, y uno que el modelo no redacta, 502 con su causa', async () => {
  const { pedirBorrador } = await conUnaPregunta();
  expect((await pedirBorrador('no-existe')).status).toBe(404);

  s.redactarBorrador = async () => {
    throw new FalloModelo('cuota', 'RESOURCE_EXHAUSTED');
  };
  const res = await pedirBorrador();
  expect(res.status).toBe(502);
  expect(await res.json()).toMatchObject({ causa: 'cuota' });
});
