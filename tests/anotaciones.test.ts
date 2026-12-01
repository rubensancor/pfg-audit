import { readdir } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

async function conMemoria() {
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']], [['El sistema escala bien.']]]))).json();
  const ruta = `/api/memorias/${id}/anotaciones`;
  const anotar = (cuerpo: unknown) => fetch(`${s.base}${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo) });
  const anotaciones = async () => (await s.get(ruta)).anotaciones;
  return { id, ruta, anotar, anotaciones };
}

test('una anotación guarda la cita seleccionada y, si lo hay, el comentario', async () => {
  const { anotar, anotaciones } = await conMemoria();
  expect(await anotaciones()).toEqual([]);

  const sin = await anotar({ pagina: 1, cita: 'PostgreSQL frente' });
  const con = await anotar({ pagina: 2, cita: 'escala bien', comentario: '  ¿Con cuántos usuarios?  ' });

  expect(sin.status).toBe(201);
  expect(con.status).toBe(201);
  const primera = await sin.json();
  const segunda = await con.json();
  expect(primera).toEqual({ id: expect.any(String), pagina: 1, cita: 'PostgreSQL frente', comentario: '' });
  expect(segunda).toEqual({ id: expect.any(String), pagina: 2, cita: 'escala bien', comentario: '¿Con cuántos usuarios?' });
  expect(await anotaciones()).toEqual([primera, segunda]);
});

test('una anotación sin cita, con una cita que no está en su página o con un comentario que no es texto se rechaza', async () => {
  const { anotar, anotaciones } = await conMemoria();
  const invalidas = [
    null,
    { pagina: 1 },
    { pagina: 1, cita: '' },
    { pagina: 1, cita: 'escala bien' }, // on page 2
    { pagina: 9, cita: 'PostgreSQL' },
    { pagina: 1, cita: 'PostgreSQL', comentario: 3 },
  ];
  for (const cuerpo of invalidas) expect((await anotar(cuerpo)).status, JSON.stringify(cuerpo)).toBe(400);
  expect(await anotaciones()).toEqual([]);
});

test('el comentario de una anotación se cambia, y su cita y su página siguen', async () => {
  const { ruta, anotar, anotaciones } = await conMemoria();
  const anotacion = await (await anotar({ pagina: 1, cita: 'PostgreSQL' })).json();
  const comentar = (comentario: unknown) =>
    fetch(`${s.base}${ruta}/${anotacion.id}`, { method: 'PATCH', body: JSON.stringify({ comentario }) });

  const res = await comentar(' Ya lo contó en el cap. 2. ');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ...anotacion, comentario: 'Ya lo contó en el cap. 2.' });
  await comentar('');
  expect(await anotaciones()).toEqual([anotacion]);

  expect((await comentar(3)).status).toBe(400);
  expect((await fetch(`${s.base}${ruta}/no-existe`, { method: 'PATCH', body: JSON.stringify({ comentario: 'x' }) })).status).toBe(404);
  expect(await anotaciones()).toEqual([anotacion]);
});

test('una anotación se borra', async () => {
  const { ruta, anotar, anotaciones } = await conMemoria();
  const borrada = await (await anotar({ pagina: 1, cita: 'PostgreSQL' })).json();
  const queda = await (await anotar({ pagina: 2, cita: 'escala' })).json();

  expect((await fetch(`${s.base}${ruta}/${borrada.id}`, { method: 'DELETE' })).status).toBe(204);
  expect(await anotaciones()).toEqual([queda]);
  expect((await fetch(`${s.base}${ruta}/${borrada.id}`, { method: 'DELETE' })).status).toBe(404);
});

test('borrar la memoria borra sus anotaciones', async () => {
  const { id, ruta, anotar } = await conMemoria();
  await anotar({ pagina: 1, cita: 'PostgreSQL' });

  await fetch(`${s.base}/api/memorias/${id}`, { method: 'DELETE' });

  expect((await fetch(`${s.base}${ruta}`)).status).toBe(404);
  expect(await readdir(s.carpetaDatos)).toEqual([]);
});

test('la pregunta propia creada desde una anotación nace en el guion y la anotación se borra', async () => {
  const { id, anotar, anotaciones } = await conMemoria();
  const anotacion = await (await anotar({ pagina: 1, cita: 'PostgreSQL frente', comentario: 'No compara con otras.' })).json();
  const queda = await (await anotar({ pagina: 2, cita: 'escala' })).json();

  const datos = { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL frente', motivo: 'decision', porque: 'No compara con otras.', formulacion: '¿Por qué?' };
  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify({ ...datos, anotacion: anotacion.id }) });

  expect(res.status).toBe(201);
  const { ambito: _, ...guardada } = datos;
  expect(await res.json()).toMatchObject({ ...guardada, estado: 'guion', origen: 'propio' });
  // In the guion once, as the pregunta: the anotación that stays goes there too.
  expect((await s.get(`/api/memorias/${id}/guion`)).entradas).toMatchObject([{ cita: 'PostgreSQL frente', porque: 'No compara con otras.' }, queda]);
  expect(await anotaciones()).toEqual([queda]);
});

test('una pregunta desde una anotación que ya no existe no se crea', async () => {
  const { id } = await conMemoria();
  const datos = { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', formulacion: '¿Por qué?', anotacion: 'no-existe' };

  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify(datos) });

  expect(res.status).toBe(400);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toEqual([]);
});

test('un hilo abierto sobre una anotación queda ligado a ella, con su cita como ámbito y sin llevar al agente su comentario', async () => {
  const { id, anotar, anotaciones } = await conMemoria();
  const anotacion = await (await anotar({ pagina: 1, cita: 'PostgreSQL frente', comentario: 'Mi nota privada.' })).json();
  const recibidas: string[] = [];
  s.conversar = async (e) => {
    recibidas.push(JSON.stringify(e));
    return { respuesta: 'Bien.', conversacion: 'c' };
  };

  const abierto = await s.abrirHilo(id, { anotacion: anotacion.id });

  expect(abierto.res.status).toBe(201);
  expect(abierto.hilo.ambito).toEqual({ tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL frente' });
  expect(await anotaciones()).toEqual([{ ...anotacion, hilo: abierto.hilo.id }]);
  await abierto.enviar({ mensaje: '¿Qué le pregunto?', pagina: 1 });
  expect(recibidas[0]).not.toContain('Mi nota privada.');

  expect((await s.abrirHilo(id, { anotacion: anotacion.id })).res.status).toBe(409);
  expect((await s.abrirHilo(id, { anotacion: 'no-existe' })).res.status).toBe(404);

  // Deleted, its anotación stays without the link and can open another.
  await fetch(`${s.base}${abierto.ruta}`, { method: 'DELETE' });
  expect(await anotaciones()).toEqual([anotacion]);
  expect((await s.abrirHilo(id, { anotacion: anotacion.id })).res.status).toBe(201);
});

test('la pregunta creada desde una anotación con hilo se lleva ese hilo y su copia', async () => {
  const { id, anotar } = await conMemoria();
  const anotacion = await (await anotar({ pagina: 1, cita: 'PostgreSQL' })).json();
  s.conversar = async () => ({ respuesta: 'Bien.', conversacion: 'c' });
  const abierto = await s.abrirHilo(id, { anotacion: anotacion.id });
  await abierto.enviar({ mensaje: '¿Qué le pregunto?', pagina: 1 });

  const datos = { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', formulacion: '¿Por qué?', anotacion: anotacion.id };
  const pregunta = await (await fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify(datos) })).json();

  expect(pregunta.hilo).toBe(abierto.hilo.id);
  expect(pregunta.copiaHilo).toHaveLength(2);
});

test('las anotaciones de una memoria que no existe dan 404', async () => {
  const ruta = `${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/anotaciones`;
  expect((await fetch(ruta)).status).toBe(404);
  expect((await fetch(ruta, { method: 'POST', body: JSON.stringify({ pagina: 1, cita: 'x' }) })).status).toBe(404);
});
