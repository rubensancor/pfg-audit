import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { tituloDe } from '../server/chat.ts';
import { ConversacionPerdida, inicioDeConversacion, type EntradaChat, type RespuestaChat } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

async function memoria() {
  const { id, paginas } = await (
    await s.cargar(await crearPdf([[['Elegimos PostgreSQL', 'frente a MongoDB.'], ['Lo desplegamos en un servidor.']], [['El sistema responde en 20 ms.']]]))
  ).json();
  return { id, paginas };
}

const hilos = (id: string) => s.get(`/api/memorias/${id}/hilos`);

test('se abren hilos con ámbito y sin él, se listan, se renombran y se borran', async () => {
  const { id } = await memoria();

  const sinAmbito = await s.abrirHilo(id);
  const conSeleccion = await s.abrirHilo(id, { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL' });
  const conParrafo = await s.abrirHilo(id, { ambito: 'parrafo', pagina: 1, cita: 'Lo desplegamos en un servidor.' });
  const conPagina = await s.abrirHilo(id, { ambito: 'pagina', pagina: 2 });

  expect(sinAmbito.res.status).toBe(201);
  expect((await hilos(id)).hilos).toEqual([
    { id: sinAmbito.hilo.id, titulo: '' },
    { id: conSeleccion.hilo.id, titulo: '', ambito: { tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' } },
    { id: conParrafo.hilo.id, titulo: '', ambito: { tipo: 'parrafo', pagina: 1, cita: 'Lo desplegamos en un servidor.' } },
    { id: conPagina.hilo.id, titulo: '', ambito: { tipo: 'pagina', pagina: 2, cita: '' } },
  ]);

  const renombrar = (titulo: unknown, ruta = conSeleccion.ruta) =>
    fetch(`${s.base}${ruta}`, { method: 'PATCH', body: JSON.stringify({ titulo }) });
  const renombrado = await renombrar('  Sobre   PostgreSQL ');
  expect(renombrado.status).toBe(200);
  expect(await renombrado.json()).toMatchObject({ id: conSeleccion.hilo.id, titulo: 'Sobre PostgreSQL' });
  expect((await renombrar('  ')).status).toBe(400);
  expect((await renombrar('Otro', `/api/memorias/${id}/hilos/no-existe`)).status).toBe(404);

  expect((await fetch(`${s.base}${sinAmbito.ruta}`, { method: 'DELETE' })).status).toBe(204);
  expect((await fetch(`${s.base}${sinAmbito.ruta}`, { method: 'DELETE' })).status).toBe(404);
  expect((await fetch(`${s.base}${sinAmbito.ruta}`)).status).toBe(404);
  expect((await hilos(id)).hilos.map((h: { titulo: string }) => h.titulo)).toEqual(['Sobre PostgreSQL', '', '']);
});

test('un ámbito que no está en la memoria no abre ningún hilo', async () => {
  const { id } = await memoria();
  for (const ambito of [
    { ambito: 'seleccion', pagina: 1, cita: 'Oracle' },
    { ambito: 'parrafo', pagina: 1, cita: 'Lo desplegamos' },
    { ambito: 'pagina', pagina: 9 },
    { ambito: 'capitulo', pagina: 1 },
  ])
    expect((await s.abrirHilo(id, ambito)).res.status).toBe(400);
  expect((await hilos(id)).hilos).toEqual([]);
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/hilos`, { method: 'POST' })).status).toBe(404);
});

test('dos hilos de una memoria mantienen conversaciones separadas, y el título es el comienzo del primer mensaje', async () => {
  const { id } = await memoria();
  const general = await s.abrirHilo(id);
  const sobreSeleccion = await s.abrirHilo(id, { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL' });
  const recibidas: EntradaChat[] = [];
  s.conversar = async (e) => {
    recibidas.push(e);
    return { respuesta: `Respuesta a ${e.mensaje}`, conversacion: e.conversacion ?? `conv-${e.mensaje}` };
  };

  await general.enviar({ mensaje: '¿De qué trata la memoria?', pagina: 1 });
  await sobreSeleccion.enviar({ mensaje: '¿Por qué esta base de datos y no otra cualquiera de las que hay?', pagina: 1 });
  await general.enviar({ mensaje: '¿Y los resultados?', pagina: 2 });
  await sobreSeleccion.enviar({ mensaje: '¿Lo justifica?', pagina: 1, seleccion: 'MongoDB' });

  expect(recibidas.map((e) => [e.conversacion, e.ambito])).toEqual([
    [undefined, undefined],
    [undefined, { tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' }],
    ['conv-¿De qué trata la memoria?', undefined],
    ['conv-¿Por qué esta base de datos y no otra cualquiera de las que hay?', { tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' }],
  ]);
  expect(recibidas[3]).toMatchObject({ pagina: 1, seleccion: 'MongoDB' });
  const textos = async (ruta: string) => (await s.get(ruta)).mensajes.map((m: { texto?: string }) => m.texto).filter(Boolean);
  expect(await textos(general.ruta)).toEqual(['¿De qué trata la memoria?', '¿Y los resultados?']);
  expect(await textos(sobreSeleccion.ruta)).toEqual(['¿Por qué esta base de datos y no otra cualquiera de las que hay?', '¿Lo justifica?']);
  expect((await hilos(id)).hilos.map((h: { titulo: string }) => h.titulo)).toEqual([
    '¿De qué trata la memoria?',
    '¿Por qué esta base de datos y no otra cualquiera de las que…',
  ]);
  // The Antigravity conversation stays in the server.
  expect(await s.get(general.ruta)).not.toHaveProperty('conversacion');
});

test('una memoria con la conversación de la v1 la muestra como un hilo sin ámbito, que continúa esa conversación', async () => {
  const { id } = await memoria();
  const mensajes = [
    { rol: 'docente', texto: '¿Qué base de datos eligen?', pagina: 1 },
    { rol: 'chat', partes: ['PostgreSQL ', { pagina: 1, existe: true }] },
  ];
  await writeFile(join(s.carpetaDatos, id, 'chat.json'), JSON.stringify({ conversacion: 'conv-v1', mensajes }));
  let continuada: string | undefined;
  s.conversar = async (e) => {
    continuada = e.conversacion;
    return { respuesta: 'Por la integridad.', conversacion: 'conv-v1' };
  };

  const { hilos: lista } = await hilos(id);
  expect(lista).toEqual([{ id: expect.any(String), titulo: '¿Qué base de datos eligen?' }]);
  const ruta = `/api/memorias/${id}/hilos/${lista[0].id}`;
  expect((await s.get(ruta)).mensajes).toEqual(mensajes);

  const res = await fetch(`${s.base}${ruta}/mensajes`, { method: 'POST', body: JSON.stringify({ mensaje: '¿Por qué?', pagina: 1 }) });
  expect(res.status).toBe(201);
  expect(continuada).toBe('conv-v1');
  expect((await s.get(ruta)).mensajes).toHaveLength(4);
  expect((await hilos(id)).hilos).toHaveLength(1);
});

test('con una respuesta en curso, el hilo devuelve el mensaje enviado y no acepta otro; los demás hilos siguen', async () => {
  const { id } = await memoria();
  const uno = await s.abrirHilo(id);
  const otro = await s.abrirHilo(id);
  const respuestas: ((r: RespuestaChat) => void)[] = [];
  s.conversar = () => new Promise((resolver) => respuestas.push(resolver));

  const enviado = uno.enviar({ mensaje: '¿Qué eligen?', pagina: 1, seleccion: 'PostgreSQL' });
  await expect.poll(() => respuestas.length).toBe(1);

  expect(await s.get(uno.ruta)).toMatchObject({
    mensajes: [],
    pendiente: { rol: 'docente', texto: '¿Qué eligen?', pagina: 1, seleccion: 'PostgreSQL' },
  });
  expect((await uno.enviar({ mensaje: 'Otro', pagina: 1 })).status).toBe(409);
  const delOtro = otro.enviar({ mensaje: 'En paralelo', pagina: 2 });
  await expect.poll(() => respuestas.length).toBe(2);
  expect(await s.get(otro.ruta)).toMatchObject({ pendiente: { texto: 'En paralelo' } });

  respuestas[0]({ respuesta: 'PostgreSQL.', conversacion: 'c1' });
  respuestas[1]({ respuesta: 'Sí.', conversacion: 'c2' });
  expect((await enviado).status).toBe(201);
  expect((await delOtro).status).toBe(201);
  const hilo = await s.get(uno.ruta);
  expect(hilo).not.toHaveProperty('pendiente');
  expect(hilo.mensajes).toHaveLength(2);
  expect((await s.get(otro.ruta)).mensajes).toHaveLength(2);
});

test('si la respuesta falla, el mensaje no se guarda; si el hilo se borra mientras, no vuelve', async () => {
  const { id } = await memoria();
  const uno = await s.abrirHilo(id);
  s.conversar = async () => {
    throw new Error('Antigravity ha fallado: sin red');
  };
  expect((await uno.enviar({ mensaje: 'Hola', pagina: 1 })).status).toBe(502);
  expect(await s.get(uno.ruta)).toMatchObject({ titulo: '', mensajes: [] });
  expect(await s.get(uno.ruta)).not.toHaveProperty('pendiente');

  let responder: (r: RespuestaChat) => void = () => {};
  s.conversar = () => new Promise((r) => (responder = r));
  const enviado = uno.enviar({ mensaje: 'Hola', pagina: 1 });
  await expect.poll(async () => (await s.get(uno.ruta)).pendiente).toBeTruthy();
  await fetch(`${s.base}${uno.ruta}`, { method: 'DELETE' });
  responder({ respuesta: 'Hola.', conversacion: 'c' });
  await enviado;
  expect((await hilos(id)).hilos).toEqual([]);
});

test('si agy ya no tiene la conversación del hilo, se abre otra con su historial y el hilo lo conserva', async () => {
  const { id } = await memoria();
  const hilo = await s.abrirHilo(id, { ambito: 'pagina', pagina: 2 });
  const recibidas: EntradaChat[] = [];
  s.conversar = async (e) => {
    recibidas.push(e);
    if (e.conversacion === 'perdida') throw new ConversacionPerdida();
    return { respuesta: `Respuesta a ${e.mensaje}`, conversacion: e.historial ? 'nueva' : 'perdida' };
  };

  await hilo.enviar({ mensaje: 'Primera', pagina: 2 });
  const res = await hilo.enviar({ mensaje: 'Segunda', pagina: 2 });

  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ rol: 'chat', partes: ['Respuesta a Segunda'] });
  expect(recibidas.map((e) => e.conversacion)).toEqual([undefined, 'perdida', undefined]);
  expect(recibidas[2]).toMatchObject({
    mensaje: 'Segunda',
    ambito: { tipo: 'pagina', pagina: 2, cita: '' },
    historial: [
      { rol: 'docente', texto: 'Primera', pagina: 2 },
      { rol: 'chat', partes: ['Respuesta a Primera'] },
    ],
  });
  expect((await s.get(hilo.ruta)).mensajes.map((m: { texto?: string }) => m.texto)).toEqual(['Primera', undefined, 'Segunda', undefined]);

  // The next message continues the new conversation.
  await hilo.enviar({ mensaje: 'Tercera', pagina: 2 });
  expect(recibidas[3].conversacion).toBe('nueva');
});

test('el primer mensaje de un hilo lleva la memoria, su ámbito y, si se perdió la conversación, lo que se dijo', async () => {
  const { paginas } = await memoria();
  const inicio = inicioDeConversacion(paginas, { tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' }, [
    { rol: 'docente', texto: '¿Qué eligen?', pagina: 1, seleccion: 'frente a' },
    { rol: 'chat', partes: ['PostgreSQL ', { pagina: 1, existe: true }] },
  ]);
  expect(inicio).toContain('=== Página 2 ===\nEl sistema responde en 20 ms.');
  expect(inicio).toContain('este texto de la página 1:\n<<<\nPostgreSQL\n>>>');
  expect(inicio).toContain('Docente (en la página 1, sobre «frente a»): ¿Qué eligen?');
  expect(inicio).toContain('Tú: PostgreSQL [p. 1]');

  const sinAmbito = inicioDeConversacion(paginas);
  expect(sinAmbito).not.toContain('<<<');
  expect(sinAmbito).not.toContain('ya había empezado');
  expect(inicioDeConversacion(paginas, { tipo: 'pagina', pagina: 2, cita: '' })).toContain('habla de la página 2.');
});

test('el título corta el primer mensaje en una palabra', () => {
  expect(tituloDe('  Hola,\n  ¿qué tal?  ')).toBe('Hola, ¿qué tal?');
  expect(tituloDe('a'.repeat(80))).toBe(`${'a'.repeat(60)}…`);
});
