import { randomUUID } from 'node:crypto';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { crearAlmacen, type Memoria } from './almacen.ts';
import {
  ambitoDePregunta,
  avisoDePreguntas,
  leerAmbitoHilo,
  leerMensaje,
  leerTitulo,
  partes,
  pedidoDePreguntas,
  tituloDe,
  type Hilo,
  type Mensaje,
  type ResumenHilo,
} from './chat.ts';
import { MemoriaSinTexto, extraer, type Pagina } from './extraccion.ts';
import { aceptarPropuestos, ambitoPedido, crearPropio, guion, leerCambios, type Generacion, type Pregunta } from './preguntas.ts';
import { ConversacionPerdida, FalloModelo, type Modelo } from './modelo.ts';

type Opciones = { carpetaDatos: string; modelo: Modelo };

const resumen = ({ id, titulo, ambito }: Hilo): ResumenHilo => ({ id, titulo, ...(ambito && { ambito }) });

// What the reader gets when a call to the model fails.
function fallo(e: unknown) {
  return { error: e instanceof Error ? e.message : String(e), causa: e instanceof FalloModelo ? e.causa : ('otro' as const) };
}

function crearApp({ carpetaDatos, modelo }: Opciones) {
  const almacen = crearAlmacen(carpetaDatos);
  const app = new Hono();
  const noEncontrada = { error: 'No existe esa memoria.' };
  const noExisteHilo = { error: 'No existe ese hilo.' };
  const enCurso = new Set<string>();
  // By memoria/hilo, the docente's message whose answer is on its way: one at a time per hilo.
  const pendientes = new Map<string, Mensaje>();
  const clavePendiente = (memoria: Memoria, hilo: Hilo) => `${memoria.id}/${hilo.id}`;
  // Changes to preguntas and hilos run one after another, so none overwrites another's preguntas.json or chat.json.
  let cola: Promise<unknown> = Promise.resolve();
  function enCola<T>(tarea: () => Promise<T>): Promise<T> {
    const resultado = cola.then(tarea);
    cola = resultado.catch(() => {});
    return resultado;
  }

  // Runs in the background: the docente can read while the preguntas are generated.
  async function generar(id: string, paginas: Pagina[]) {
    enCurso.add(id);
    try {
      const candidatos = await modelo.proponerPreguntas({ paginas, carpeta: almacen.carpeta(id) });
      const propuestos = aceptarPropuestos(candidatos, paginas);
      // The docente may have created preguntas propias while the model was working.
      await enCola(async () => {
        const propios = (await almacen.preguntas(id)).filter((p) => p.origen === 'propio');
        await almacen.guardarPreguntas(id, [...propuestos, ...propios]);
      });
      await almacen.guardarGeneracion(id, { estado: 'lista' });
    } catch (e) {
      // Fails too if the memoria was deleted meanwhile; nothing left to record then.
      await almacen.guardarGeneracion(id, { estado: 'fallida', ...fallo(e) }).catch(() => {});
    } finally {
      enCurso.delete(id);
    }
  }

  // 'generando' with nothing running here means the tool was closed mid-generation.
  function conGeneracionReal<T extends { id: string; generacion: Generacion }>(m: T): T {
    if (m.generacion.estado !== 'generando' || enCurso.has(m.id)) return m;
    const error = 'La generación se interrumpió porque se cerró la herramienta. Puedes reintentarla.';
    return { ...m, generacion: { estado: 'fallida', error } };
  }

  async function obtener(id: string): Promise<Memoria | undefined> {
    const memoria = await almacen.obtener(id);
    return memoria && conGeneracionReal(memoria);
  }

  // Checked again on each request: the docente may have signed in meanwhile.
  app.get('/api/antigravity', async (c) => c.json(await modelo.disponibilidad()));

  app.post('/api/memorias', async (c) => {
    const pdf = new Uint8Array(await c.req.arrayBuffer());
    const nombre = decodeURIComponent(c.req.header('X-Nombre-Archivo') ?? 'memoria.pdf');
    let extraccion;
    try {
      extraccion = await extraer(pdf);
    } catch (e) {
      if (e instanceof MemoriaSinTexto) return c.json({ error: e.message }, 422);
      return c.json({ error: 'El archivo no es un PDF válido.' }, 400);
    }
    const memoria = await almacen.guardar(nombre, pdf, extraccion);
    void generar(memoria.id, memoria.paginas);
    return c.json(memoria, 201);
  });

  app.get('/api/memorias', async (c) => c.json((await almacen.listar()).map(conGeneracionReal)));

  app.get('/api/memorias/:id', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    return memoria ? c.json(memoria) : c.json(noEncontrada, 404);
  });

  app.get('/api/memorias/:id/preguntas', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ generacion: memoria.generacion, preguntas: await almacen.preguntas(memoria.id) });
  });

  // Derived from the preguntas each time, so it never goes out of step with them.
  app.get('/api/memorias/:id/guion', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json(guion(await almacen.preguntas(memoria.id), memoria.paginas));
  });

  // Retries the initial generation without loading the memoria again.
  app.post('/api/memorias/:id/preguntas/generar', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    if (enCurso.has(memoria.id)) return c.json({ error: 'Las preguntas ya se están generando.' }, 409);
    if (memoria.generacion.estado === 'lista') return c.json({ error: 'Las preguntas ya están generadas.' }, 409);
    const generacion = { estado: 'generando' } as const;
    enCurso.add(memoria.id); // before saving the state, so no request sees it as interrupted
    await almacen.guardarGeneracion(memoria.id, generacion);
    void generar(memoria.id, memoria.paginas);
    return c.json(generacion, 202);
  });

  app.post('/api/memorias/:id/preguntas', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const datos = await c.req.json().catch(() => undefined);
    const pregunta = crearPropio(datos, memoria.paginas);
    if (typeof pregunta === 'string') return c.json({ error: pregunta }, 400);
    // Created from an answer in a hilo: it comes from that hilo.
    const { hilo } = (datos ?? {}) as Record<string, unknown>;
    if (hilo !== undefined) {
      if (typeof hilo !== 'string' || !(await buscarHilo(memoria, hilo))) return c.json(noExisteHilo, 400);
      pregunta.hilo = hilo;
    }
    await enCola(async () => almacen.guardarPreguntas(memoria.id, [...(await almacen.preguntas(memoria.id)), pregunta]));
    return c.json(pregunta, 201);
  });

  // "Preguntas sobre esto": the model proposes preguntas on a selection, a paragraph or a page.
  app.post('/api/memorias/:id/preguntas/proponer', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    // The initial generation rewrites preguntas.json when it ends and would drop these.
    if (enCurso.has(memoria.id)) return c.json({ error: 'Espera a que acabe la generación de preguntas.' }, 409);
    const donde = ambitoPedido(await c.req.json().catch(() => undefined), memoria.paginas);
    if (typeof donde === 'string') return c.json({ error: donde }, 400);
    try {
      return c.json(await proponerSobre(memoria, [donde]), 201);
    } catch (e) {
      return c.json(fallo(e), 502);
    }
  });

  // The preguntas the model proposes on the pages of an ámbito, saved and returned; hilo: the one that asked for them.
  async function proponerSobre(memoria: Memoria, ambito: Pagina[], hilo?: string): Promise<Pregunta[]> {
    const candidatos = await modelo.proponerPreguntas({
      paginas: memoria.paginas,
      carpeta: almacen.carpeta(memoria.id),
      ambito: { paginas: ambito, existentes: await almacen.preguntas(memoria.id) },
    });
    // Checked against the preguntas as they are now: the docente may have created one meanwhile.
    return enCola(async () => {
      const preguntas = await almacen.preguntas(memoria.id);
      const aceptados = aceptarPropuestos(candidatos, ambito, preguntas).map((p) => (hilo ? { ...p, hilo } : p));
      await almacen.guardarPreguntas(memoria.id, [...preguntas, ...aceptados]);
      return aceptados;
    });
  }

  // A request for preguntas in the chat is a request for preguntas on the pages the model marks.
  // Gives the notice that replaces the mark and the preguntas proposed. A failure is only told in the
  // notice, so the docente keeps the rest of the answer.
  async function preguntasDelChat(memoria: Memoria, hilo: Hilo, { desde, hasta }: { desde: number; hasta: number }) {
    const ambito = memoria.paginas.filter((p) => p.numero >= desde && p.numero <= hasta);
    if (enCurso.has(memoria.id)) return { aviso: 'Las preguntas iniciales aún se están generando: pídemelas cuando acaben.' };
    if (!ambito.length) return { aviso: 'La memoria no tiene esas páginas.' };
    const [primera, ultima] = [ambito[0].numero, ambito.at(-1)!.numero];
    try {
      const preguntas = await proponerSobre(memoria, ambito, hilo.id);
      return { aviso: avisoDePreguntas(primera, ultima, preguntas.length), preguntas };
    } catch (e) {
      return { aviso: avisoDePreguntas(primera, ultima, e instanceof Error ? e : new Error(String(e))) };
    }
  }

  // The docente's decision on a pregunta: its estado, its formulacion or its repreguntas.
  app.patch('/api/memorias/:id/preguntas/:pregunta', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const cambios = leerCambios(await c.req.json().catch(() => undefined));
    if (typeof cambios === 'string') return c.json({ error: cambios }, 400);
    const pregunta = await enCola(async () => {
      const preguntas = await almacen.preguntas(memoria.id);
      const i = preguntas.findIndex((p) => p.id === c.req.param('pregunta'));
      if (i < 0) return undefined;
      preguntas[i] = { ...preguntas[i], ...cambios };
      await almacen.guardarPreguntas(memoria.id, preguntas);
      return preguntas[i];
    });
    return pregunta ? c.json(pregunta) : c.json({ error: 'No existe esa pregunta.' }, 404);
  });

  // A borrador of the pregunta's formulación and contexto, from its hilo if it has one with messages.
  // Never saved: the docente edits it and saves it like any other change.
  app.post('/api/memorias/:id/preguntas/:pregunta/borrador', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const pregunta = (await almacen.preguntas(memoria.id)).find((p) => p.id === c.req.param('pregunta'));
    if (!pregunta) return c.json({ error: 'No existe esa pregunta.' }, 404);
    const hilo = pregunta.hilo ? (await buscarHilo(memoria, pregunta.hilo))?.mensajes : undefined;
    try {
      const borrador = await modelo.redactarBorrador({
        paginas: memoria.paginas,
        carpeta: almacen.carpeta(memoria.id),
        pregunta,
        ...(hilo?.length && { hilo }),
      });
      return c.json(borrador);
    } catch (e) {
      return c.json(fallo(e), 502);
    }
  });

  const buscarHilo = async (memoria: Memoria, id: string) => (await almacen.hilos(memoria.id)).find((h) => h.id === id);

  // Changes a hilo as it is saved now, so no other change to chat.json is lost; undefined if it no longer exists.
  function cambiarHilo(memoria: Memoria, id: string, cambio: (hilo: Hilo) => Hilo): Promise<Hilo | undefined> {
    return enCola(async () => {
      const hilos = await almacen.hilos(memoria.id);
      const i = hilos.findIndex((h) => h.id === id);
      if (i < 0) return undefined;
      hilos[i] = cambio(hilos[i]);
      await almacen.guardarHilos(memoria.id, hilos);
      return hilos[i];
    });
  }

  app.get('/api/memorias/:id/hilos', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ hilos: (await almacen.hilos(memoria.id)).map(resumen) });
  });

  // Opens a hilo on an ámbito (ambito, pagina, cita, as for a pregunta), on a pregunta without hilo, which it
  // is linked to, or, with none, on the whole memoria. Its title comes with its first message.
  app.post('/api/memorias/:id/hilos', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const datos = ((await c.req.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
    if (datos.pregunta !== undefined) {
      const abierto = await enCola(async () => {
        const preguntas = await almacen.preguntas(memoria.id);
        const pregunta = preguntas.find((p) => p.id === datos.pregunta);
        if (!pregunta) return 404 as const;
        if (pregunta.hilo) return 409 as const;
        const hilo: Hilo = { id: randomUUID(), titulo: '', ambito: ambitoDePregunta(pregunta), pregunta: pregunta.id, mensajes: [] };
        await almacen.guardarHilos(memoria.id, [...(await almacen.hilos(memoria.id)), hilo]);
        pregunta.hilo = hilo.id;
        await almacen.guardarPreguntas(memoria.id, preguntas);
        return hilo;
      });
      if (abierto === 404) return c.json({ error: 'No existe esa pregunta.' }, 404);
      if (abierto === 409) return c.json({ error: 'Esa pregunta ya tiene su hilo.' }, 409);
      return c.json(resumen(abierto), 201);
    }
    const ambito = datos.ambito === undefined ? undefined : leerAmbitoHilo(datos, memoria.paginas);
    if (typeof ambito === 'string') return c.json({ error: ambito }, 400);
    const hilo: Hilo = { id: randomUUID(), titulo: '', ...(ambito && { ambito }), mensajes: [] };
    await enCola(async () => almacen.guardarHilos(memoria.id, [...(await almacen.hilos(memoria.id)), hilo]));
    return c.json(resumen(hilo), 201);
  });

  // Saved only once answered, so a failed message leaves the conversation as it was.
  app.post('/api/memorias/:id/hilos/:hilo/mensajes', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const hilo = await buscarHilo(memoria, c.req.param('hilo'));
    if (!hilo) return c.json(noExisteHilo, 404);
    const enviado = leerMensaje(await c.req.json().catch(() => undefined), memoria.paginas);
    if (typeof enviado === 'string') return c.json({ error: enviado }, 400);
    // Two messages at once would both start a conversation and one would be lost.
    const clave = clavePendiente(memoria, hilo);
    if (pendientes.has(clave)) return c.json({ error: 'Espera a la respuesta del mensaje anterior.' }, 409);
    pendientes.set(clave, enviado);
    try {
      const entrada = {
        paginas: memoria.paginas,
        carpeta: almacen.carpeta(memoria.id),
        mensaje: enviado.texto,
        pagina: enviado.pagina,
        seleccion: enviado.seleccion,
        ambito: hilo.ambito,
        pregunta: hilo.pregunta ? (await almacen.preguntas(memoria.id)).find((p) => p.id === hilo.pregunta) : undefined,
      };
      // A lost conversation starts again with what the hilo had, so the docente loses nothing.
      const { respuesta, conversacion } = await modelo
        .conversar({ ...entrada, conversacion: hilo.conversacion })
        .catch((e) => {
          if (!(e instanceof ConversacionPerdida)) throw e;
          return modelo.conversar({ ...entrada, historial: hilo.mensajes });
        });
      const pedido = pedidoDePreguntas(respuesta);
      const { aviso, preguntas } = pedido ? await preguntasDelChat(memoria, hilo, pedido) : {};
      const texto = pedido ? respuesta.replace(pedido.marca, aviso!) : respuesta;
      const contestacion: Mensaje = { rol: 'chat', partes: partes(texto, memoria.paginas) };
      // As saved now: this hilo may have been renamed or deleted meanwhile.
      await cambiarHilo(memoria, hilo.id, (h) => ({
        ...h,
        titulo: h.titulo || tituloDe(enviado.texto),
        conversacion,
        mensajes: [...h.mensajes, enviado, contestacion],
      }));
      // The new preguntas go back too, so the reader puts them in the margin; the chat keeps only the notice.
      return c.json({ ...contestacion, ...(preguntas && { preguntas }) }, 201);
    } catch (e) {
      return c.json(fallo(e), 502);
    } finally {
      pendientes.delete(clave);
    }
  });

  app.get('/api/memorias/:id/hilos/:hilo', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const hilo = await buscarHilo(memoria, c.req.param('hilo'));
    if (!hilo) return c.json(noExisteHilo, 404);
    const { conversacion: _, ...visible } = hilo;
    // pendiente: the message whose answer is on its way, not saved until it arrives.
    const pendiente = pendientes.get(clavePendiente(memoria, hilo));
    return c.json({ ...visible, ...(pendiente && { pendiente }) });
  });

  // Renames a hilo: its title is the only thing the docente changes.
  app.patch('/api/memorias/:id/hilos/:hilo', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const cambio = leerTitulo(await c.req.json().catch(() => undefined));
    if (typeof cambio === 'string') return c.json({ error: cambio }, 400);
    const hilo = await cambiarHilo(memoria, c.req.param('hilo'), (h) => ({ ...h, ...cambio }));
    return hilo ? c.json(resumen(hilo)) : c.json(noExisteHilo, 404);
  });

  app.delete('/api/memorias/:id/hilos/:hilo', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const borrado = await enCola(async () => {
      const hilos = await almacen.hilos(memoria.id);
      const quedan = hilos.filter((h) => h.id !== c.req.param('hilo'));
      if (quedan.length === hilos.length) return false;
      await almacen.guardarHilos(memoria.id, quedan);
      // Its preguntas stay, without the link.
      const preguntas = await almacen.preguntas(memoria.id);
      const suyas = preguntas.filter((p) => p.hilo === c.req.param('hilo'));
      suyas.forEach((p) => delete p.hilo);
      if (suyas.length) await almacen.guardarPreguntas(memoria.id, preguntas);
      return true;
    });
    return borrado ? c.body(null, 204) : c.json(noExisteHilo, 404);
  });

  app.delete('/api/memorias/:id', async (c) =>
    (await almacen.borrar(c.req.param('id'))) ? c.body(null, 204) : c.json(noEncontrada, 404),
  );

  app.get('/api/memorias/:id/pdf', async (c) => {
    const pdf = await almacen.pdf(c.req.param('id'));
    return pdf ? c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf' }) : c.json(noEncontrada, 404);
  });

  // The built reader (npm start runs vite build first).
  app.use('*', serveStatic({ root: 'dist' }));
  return app;
}

// Listens only on the local machine: memorias contain personal data.
export function arrancar(opciones: Opciones, puerto: number) {
  return serve({ fetch: crearApp(opciones).fetch, port: puerto, hostname: '127.0.0.1' });
}
