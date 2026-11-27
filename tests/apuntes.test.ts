import { readdir } from 'node:fs/promises';
import { expect, test } from 'vitest';
import type { Pregunta } from '../server/preguntas.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

// A memoria with one pregunta propia, in the guion, on its first page.
async function conUnaEnElGuion() {
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const datos = { ambito: 'seleccion', pagina: 1, cita: 'Elegimos PostgreSQL', motivo: 'decision', formulacion: '¿Por qué PostgreSQL?' };
  const pregunta: Pregunta = await (await fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify(datos) })).json();
  const apuntar = (ruta: string, texto: unknown) =>
    fetch(`${s.base}/api/memorias/${id}${ruta}`, { method: 'PUT', body: JSON.stringify({ texto }) });
  return { id, pregunta, apuntar };
}

test('el apunte general y el de cada pregunta se guardan, se reescriben y se obtienen', async () => {
  const { id, pregunta, apuntar } = await conUnaEnElGuion();
  expect(await s.get(`/api/memorias/${id}/apuntes`)).toEqual({ general: '', preguntas: {} });

  expect((await apuntar('/apuntes/general', 'Expone bien la arquitectura.')).status).toBe(204);
  expect((await apuntar(`/preguntas/${pregunta.id}/apunte`, 'Dice que por las transacciones.')).status).toBe(204);
  await apuntar(`/preguntas/${pregunta.id}/apunte`, 'Dice que por las transacciones, sin compararlo.');

  expect(await s.get(`/api/memorias/${id}/apuntes`)).toEqual({
    general: 'Expone bien la arquitectura.',
    preguntas: { [pregunta.id]: 'Dice que por las transacciones, sin compararlo.' },
  });
});

test('el apunte de una pregunta que se descarta y vuelve al guion sigue ahí', async () => {
  const { id, pregunta, apuntar } = await conUnaEnElGuion();
  await apuntar(`/preguntas/${pregunta.id}/apunte`, 'No sabe justificarlo.');
  const decidir = (estado: string) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${pregunta.id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });

  await decidir('descartada');
  await decidir('guion');

  expect((await s.get(`/api/memorias/${id}/apuntes`)).preguntas[pregunta.id]).toBe('No sabe justificarlo.');
});

test('un apunte que no es texto se rechaza, y el de una pregunta o una memoria que no existe da 404', async () => {
  const { id, apuntar } = await conUnaEnElGuion();

  expect((await apuntar('/apuntes/general', 3)).status).toBe(400);
  expect((await apuntar('/preguntas/no-existe/apunte', 'Algo.')).status).toBe(404);
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/apuntes`)).status).toBe(404);
  expect(await s.get(`/api/memorias/${id}/apuntes`)).toEqual({ general: '', preguntas: {} });
});

test('borrar una pregunta propia la quita del guion y borra su apunte', async () => {
  const { id, pregunta, apuntar } = await conUnaEnElGuion();
  await apuntar(`/preguntas/${pregunta.id}/apunte`, 'No sabe justificarlo.');
  await apuntar('/apuntes/general', 'Expone bien.');

  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/${pregunta.id}`, { method: 'DELETE' });

  expect(res.status).toBe(204);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toEqual([]);
  expect(await s.get(`/api/memorias/${id}/guion`)).toEqual({ general: 'Expone bien.', preguntas: [] });
  expect(await s.get(`/api/memorias/${id}/apuntes`)).toEqual({ general: 'Expone bien.', preguntas: {} });
});

test('borrar una pregunta que no existe, o de una memoria que no existe, da 404', async () => {
  const { id, pregunta } = await conUnaEnElGuion();

  expect((await fetch(`${s.base}/api/memorias/${id}/preguntas/no-existe`, { method: 'DELETE' })).status).toBe(404);
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/preguntas/${pregunta.id}`, { method: 'DELETE' })).status).toBe(404);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toHaveLength(1);
});

test('solo se borra una pregunta propia: una propuesta, en el guion o no, y una descartada se quedan (ADR 0005)', async () => {
  const { id, pregunta: propia } = await conUnaEnElGuion();
  s.proponerPreguntas = async () => [
    { pagina: 1, cita: 'a MongoDB', motivo: 'decision', porque: 'Por ver.', formulacion: '¿Y MongoDB?' },
    { pagina: 1, cita: 'frente a MongoDB', motivo: 'decision', porque: 'Por ver.', formulacion: '¿Comparaste?' },
    { pagina: 1, cita: 'PostgreSQL frente', motivo: 'decision', porque: 'Por ver.', formulacion: '¿Otra?' },
  ];
  const [propuesta, alGuion, descartada]: Pregunta[] = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas/proponer`, { method: 'POST', body: JSON.stringify({ ambito: 'pagina', pagina: 1 }) })
  ).json();
  const decidir = (p: Pregunta, estado: string) =>
    fetch(`${s.base}/api/memorias/${id}/preguntas/${p.id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
  await decidir(alGuion, 'guion');
  await decidir(descartada, 'descartada');
  await decidir(propia, 'descartada');

  for (const p of [propuesta, alGuion, descartada, propia]) {
    const res = await fetch(`${s.base}/api/memorias/${id}/preguntas/${p.id}`, { method: 'DELETE' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/propia/);
  }
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toHaveLength(4);
});

test('borrar la memoria borra sus apuntes', async () => {
  const { id, pregunta, apuntar } = await conUnaEnElGuion();
  await apuntar('/apuntes/general', 'Datos de la defensa.');
  await apuntar(`/preguntas/${pregunta.id}/apunte`, 'Lo que respondió.');

  await fetch(`${s.base}/api/memorias/${id}`, { method: 'DELETE' });

  expect((await fetch(`${s.base}/api/memorias/${id}/apuntes`)).status).toBe(404);
  expect(await readdir(s.carpetaDatos)).toEqual([]);
});
