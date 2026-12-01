import { expect, test } from 'vitest';
import { extraerTitulo, tituloDe, tituloVisible } from '../server/chat.ts';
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

const crearPregunta = (id: string, cuerpo: unknown) =>
  fetch(`${s.base}/api/memorias/${id}/preguntas`, { method: 'POST', body: JSON.stringify(cuerpo) });

test('las preguntas que llegan por la marca de un hilo y las propias creadas desde él quedan ligadas a ese hilo', async () => {
  const { id } = await memoria();
  const hilo = await s.abrirHilo(id);
  s.conversar = async () => ({ respuesta: '[preguntas p. 2]', conversacion: 'c' });
  s.proponerPreguntas = async () => [
    { pagina: 2, cita: 'responde en 20 ms', motivo: 'resultado', porque: 'Cifra.', formulacion: '¿Cómo lo midieron?' },
  ];

  const {
    preguntas: [propuesta],
  } = await (await hilo.enviar({ mensaje: 'Pregúntame', pagina: 2 })).json();
  const propia = await (
    await crearPregunta(id, { ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Por qué?', hilo: hilo.hilo.id })
  ).json();
  const suelta = await (await crearPregunta(id, { ambito: 'pagina', pagina: 2, motivo: 'decision', formulacion: '¿Y esto?' })).json();

  expect([propuesta.hilo, propia.hilo, suelta.hilo]).toEqual([hilo.hilo.id, hilo.hilo.id, undefined]);
  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((p: { hilo?: string }) => p.hilo)).toEqual([hilo.hilo.id, hilo.hilo.id, undefined]);
  const aHiloInexistente = { ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Y?', hilo: 'no-existe' };
  expect((await crearPregunta(id, aHiloInexistente)).status).toBe(400);
});

test('si el hilo se borra mientras el modelo propone, sus preguntas llegan sin el enlace', async () => {
  const { id } = await memoria();
  const hilo = await s.abrirHilo(id);
  s.conversar = async () => ({ respuesta: '[preguntas p. 2]', conversacion: 'c' });
  let proponer: () => void = () => {};
  s.proponerPreguntas = () =>
    new Promise((r) =>
      (proponer = () => r([{ pagina: 2, cita: 'responde en 20 ms', motivo: 'resultado', porque: 'Cifra.', formulacion: '¿Cómo lo midieron?' }])),
    );
  const enviado = hilo.enviar({ mensaje: 'Pregúntame', pagina: 2 });
  await expect.poll(async () => (await s.get(hilo.ruta)).pendiente).toBeTruthy();

  await fetch(`${s.base}${hilo.ruta}`, { method: 'DELETE' });
  proponer();
  await enviado;

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas).toHaveLength(1);
  expect(preguntas[0]).not.toHaveProperty('hilo');
});

test('un hilo abierto sobre una pregunta sin hilo queda ligado a ella, con su cita como ámbito, y su primer mensaje lleva la pregunta', async () => {
  const { id } = await memoria();
  const conCita = await (
    await crearPregunta(id, { ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', formulacion: '¿Por qué PostgreSQL?' })
  ).json();
  const dePagina = await (await crearPregunta(id, { ambito: 'pagina', pagina: 2, motivo: 'resultado', formulacion: '¿Cómo?' })).json();
  const recibidas: EntradaChat[] = [];
  s.conversar = async (e) => {
    recibidas.push(e);
    return { respuesta: 'Bien.', conversacion: 'c' };
  };

  const sobreCita = await s.abrirHilo(id, { pregunta: conCita.id });
  const sobrePagina = await s.abrirHilo(id, { pregunta: dePagina.id });

  expect(sobreCita.res.status).toBe(201);
  expect(sobreCita.hilo.ambito).toEqual({ tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' });
  expect(sobrePagina.hilo.ambito).toEqual({ tipo: 'pagina', pagina: 2, cita: '' });
  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((p: { hilo?: string }) => p.hilo)).toEqual([sobreCita.hilo.id, sobrePagina.hilo.id]);

  await sobreCita.enviar({ mensaje: '¿Qué le pregunto?', pagina: 1 });
  expect(recibidas[0].pregunta).toMatchObject({ cita: 'PostgreSQL', motivo: 'decision', porque: '', formulacion: '¿Por qué PostgreSQL?' });

  expect((await s.abrirHilo(id, { pregunta: conCita.id })).res.status).toBe(409);
  expect((await s.abrirHilo(id, { pregunta: 'no-existe' })).res.status).toBe(404);
  expect((await hilos(id)).hilos).toHaveLength(2);
});

test('el primer mensaje de un hilo sobre una pregunta la lleva: cita, motivo, porqué y formulación', async () => {
  const { paginas } = await memoria();
  const inicio = inicioDeConversacion(paginas, { tipo: 'seleccion', pagina: 1, cita: 'PostgreSQL' }, [], {
    pagina: 1,
    cita: 'PostgreSQL',
    motivo: 'decision',
    porque: 'No compara alternativas.',
    formulacion: '¿Por qué PostgreSQL?',
  });
  expect(inicio).toContain('una pregunta que prepara para la defensa, sobre este texto de la página 1:\n<<<\nPostgreSQL\n>>>');
  expect(inicio).toContain('Motivo: Decisión.\nPorqué: No compara alternativas.\nFormulación: ¿Por qué PostgreSQL?');
});

test('una pregunta creada desde un hilo guarda una copia de sus mensajes, que sigue al borrar el hilo y la usa el borrador', async () => {
  const { id } = await memoria();
  const hilo = await s.abrirHilo(id);
  s.conversar = async () => ({ respuesta: 'Habla de PostgreSQL [p. 1].', conversacion: 'c' });
  await hilo.enviar({ mensaje: '¿Qué base de datos usa?', pagina: 1 });
  const { mensajes } = await s.get(hilo.ruta);
  const pregunta = await (
    await crearPregunta(id, { ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Por qué?', hilo: hilo.hilo.id })
  ).json();
  expect(pregunta.copiaHilo).toEqual(mensajes);

  // What is said after, and the hilo's deletion, leave the copy as it was.
  await hilo.enviar({ mensaje: '¿Lo justifica?', pagina: 1 });
  await fetch(`${s.base}${hilo.ruta}`, { method: 'DELETE' });
  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas[0]).not.toHaveProperty('hilo');
  expect(preguntas[0].copiaHilo).toEqual(mensajes);
  expect((await s.get(`/api/memorias/${id}/guion`)).preguntas[0].copiaHilo).toEqual(mensajes);

  let leido: unknown;
  s.redactarBorrador = async (e) => ((leido = e.hilo), { formulacion: 'F', contexto: 'C' });
  await fetch(`${s.base}/api/memorias/${id}/preguntas/${pregunta.id}/borrador`, { method: 'POST' });
  expect(leido).toEqual(mensajes);
});

test('al borrar un hilo, sus preguntas pierden el enlace pero siguen existiendo', async () => {
  const { id } = await memoria();
  const pregunta = await (await crearPregunta(id, { ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Por qué?' })).json();
  const hilo = await s.abrirHilo(id, { pregunta: pregunta.id });
  const otro = await s.abrirHilo(id);
  await crearPregunta(id, { ambito: 'pagina', pagina: 2, motivo: 'resultado', formulacion: '¿Cómo?', hilo: otro.hilo.id });

  await fetch(`${s.base}${hilo.ruta}`, { method: 'DELETE' });

  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas.map((p: { formulacion: string; hilo?: string }) => [p.formulacion, p.hilo])).toEqual([
    ['¿Por qué?', undefined],
    ['¿Cómo?', otro.hilo.id],
  ]);
  // Without its hilo, a new one can be opened on it.
  expect((await s.abrirHilo(id, { pregunta: pregunta.id })).res.status).toBe(201);
});

test('el título corta el primer mensaje en una palabra', () => {
  expect(tituloDe('  Hola,\n  ¿qué tal?  ')).toBe('Hola, ¿qué tal?');
  expect(tituloDe('a'.repeat(80))).toBe(`${'a'.repeat(60)}…`);
});

test('el nombre que propone el chat en su primera respuesta es el título, y la marca no llega al docente', async () => {
  const { id } = await memoria();
  const hilo = await s.abrirHilo(id);
  s.conversar = async () => ({ respuesta: 'Habla de PostgreSQL [p. 1].\n[título: Elección de la base de datos]', conversacion: 'c' });

  await hilo.enviar({ mensaje: '¿Qué base de datos usa?', pagina: 1 });
  s.conversar = async () => ({ respuesta: 'Sí. [título: Otro nombre]', conversacion: 'c' });
  await hilo.enviar({ mensaje: '¿Lo justifica?', pagina: 1 });

  expect((await hilos(id)).hilos.map((h: { titulo: string }) => h.titulo)).toEqual(['Elección de la base de datos']);
  const respuestas = (await s.get(hilo.ruta)).mensajes.filter((m: { rol: string }) => m.rol === 'chat');
  expect(respuestas.map((m: { partes: unknown[] }) => m.partes)).toEqual([['Habla de PostgreSQL ', { pagina: 1, existe: true }, '.'], ['Sí.']]);
});

test('la marca de título se quita de la respuesta, con tilde o sin ella', () => {
  expect(extraerTitulo('Hola.\n[título:  Sobre el despliegue ]')).toEqual({ texto: 'Hola.', titulo: 'Sobre el despliegue' });
  expect(extraerTitulo('[Titulo: Uno] Hola')).toEqual({ texto: 'Hola', titulo: 'Uno' });
  expect(extraerTitulo('Sin marca [p. 2]')).toEqual({ texto: 'Sin marca [p. 2]' });
});

test('un hilo sin título se numera por su sitio entre todos', () => {
  const todos = [{ id: 'a', titulo: '' }, { id: 'b', titulo: 'Con nombre' }, { id: 'c', titulo: '' }];
  expect(todos.map((h) => tituloVisible(h, todos))).toEqual(['Hilo nuevo #1', 'Con nombre', 'Hilo nuevo #3']);
  expect(tituloVisible({ id: 'x', titulo: '' })).toBe('Hilo nuevo');
});
