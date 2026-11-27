import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { crearAlmacen, type Memoria } from './almacen.ts';
import { avisoDePreguntas, leerMensaje, partes, pedidoDePreguntas, type Mensaje } from './chat.ts';
import { MemoriaSinTexto, extraer, type Pagina } from './extraccion.ts';
import { aceptarPropuestos, ambitoPedido, crearPropio, guion, leerCambios, type Generacion, type Pregunta } from './preguntas.ts';
import { FalloModelo, type Modelo } from './modelo.ts';

type Opciones = { carpetaDatos: string; modelo: Modelo };

// What the reader gets when a call to the model fails.
function fallo(e: unknown) {
  return { error: e instanceof Error ? e.message : String(e), causa: e instanceof FalloModelo ? e.causa : ('otro' as const) };
}

function crearApp({ carpetaDatos, modelo }: Opciones) {
  const almacen = crearAlmacen(carpetaDatos);
  const app = new Hono();
  const noEncontrada = { error: 'No existe esa memoria.' };
  const enCurso = new Set<string>();
  const conversando = new Set<string>();
  // Changes to preguntas run one after another, so none overwrites another's preguntas.json.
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
        const propios = (await almacen.preguntas(id)).filter((h) => h.origen === 'propio');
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
    const pregunta = crearPropio(await c.req.json().catch(() => undefined), memoria.paginas);
    if (typeof pregunta === 'string') return c.json({ error: pregunta }, 400);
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

  // The preguntas the model proposes on the pages of an ámbito, saved and returned.
  async function proponerSobre(memoria: Memoria, ambito: Pagina[]): Promise<Pregunta[]> {
    const candidatos = await modelo.proponerPreguntas({
      paginas: memoria.paginas,
      carpeta: almacen.carpeta(memoria.id),
      ambito: { paginas: ambito, existentes: await almacen.preguntas(memoria.id) },
    });
    // Checked against the preguntas as they are now: the docente may have created one meanwhile.
    return enCola(async () => {
      const preguntas = await almacen.preguntas(memoria.id);
      const aceptados = aceptarPropuestos(candidatos, ambito, preguntas);
      await almacen.guardarPreguntas(memoria.id, [...preguntas, ...aceptados]);
      return aceptados;
    });
  }

  // A request for preguntas in the chat is a request for preguntas on the pages the model marks.
  // Gives the notice that replaces the mark and the preguntas proposed. A failure is only told in the
  // notice, so the docente keeps the rest of the answer.
  async function preguntasDelChat(memoria: Memoria, { desde, hasta }: { desde: number; hasta: number }) {
    const ambito = memoria.paginas.filter((p) => p.numero >= desde && p.numero <= hasta);
    if (enCurso.has(memoria.id)) return { aviso: 'Las preguntas iniciales aún se están generando: pídemelas cuando acaben.' };
    if (!ambito.length) return { aviso: 'La memoria no tiene esas páginas.' };
    const [primera, ultima] = [ambito[0].numero, ambito.at(-1)!.numero];
    try {
      const preguntas = await proponerSobre(memoria, ambito);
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
      const i = preguntas.findIndex((h) => h.id === c.req.param('pregunta'));
      if (i < 0) return undefined;
      preguntas[i] = { ...preguntas[i], ...cambios };
      await almacen.guardarPreguntas(memoria.id, preguntas);
      return preguntas[i];
    });
    return pregunta ? c.json(pregunta) : c.json({ error: 'No existe esa pregunta.' }, 404);
  });

  app.get('/api/memorias/:id/chat', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ mensajes: (await almacen.chat(memoria.id)).mensajes });
  });

  // Saved only once answered, so a failed message leaves the conversation as it was.
  app.post('/api/memorias/:id/chat', async (c) => {
    const memoria = await obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const enviado = leerMensaje(await c.req.json().catch(() => undefined), memoria.paginas);
    if (typeof enviado === 'string') return c.json({ error: enviado }, 400);
    // Two messages at once would both start a conversation and one would be lost.
    if (conversando.has(memoria.id)) return c.json({ error: 'Espera a la respuesta del mensaje anterior.' }, 409);
    conversando.add(memoria.id);
    try {
      const chat = await almacen.chat(memoria.id);
      const { respuesta, conversacion } = await modelo.conversar({
        paginas: memoria.paginas,
        carpeta: almacen.carpeta(memoria.id),
        mensaje: enviado.texto,
        pagina: enviado.pagina,
        seleccion: enviado.seleccion,
        conversacion: chat.conversacion,
      });
      const pedido = pedidoDePreguntas(respuesta);
      const { aviso, preguntas } = pedido ? await preguntasDelChat(memoria, pedido) : {};
      const texto = pedido ? respuesta.replace(pedido.marca, aviso!) : respuesta;
      const contestacion: Mensaje = { rol: 'chat', partes: partes(texto, memoria.paginas) };
      await almacen.guardarChat(memoria.id, { conversacion, mensajes: [...chat.mensajes, enviado, contestacion] });
      // The new preguntas go back too, so the reader puts them in the margin; the chat keeps only the notice.
      return c.json({ ...contestacion, ...(preguntas && { preguntas }) }, 201);
    } catch (e) {
      return c.json(fallo(e), 502);
    } finally {
      conversando.delete(memoria.id);
    }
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
