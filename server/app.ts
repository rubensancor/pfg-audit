import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { arch, platform, release } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono, type MiddlewareHandler } from 'hono';
import { serveStatic } from 'hono/serve-static';
import { contarLlamadas } from './apagado.ts';
import { crearAlmacen, type Apuntes, type Memoria } from './almacen.ts';
import {
  ambitoDePregunta,
  avisoDePreguntas,
  leerAmbitoHilo,
  leerMensaje,
  leerTitulo,
  partes,
  marcarRangos,
  pedidoDePreguntas,
  tituloDe,
  extraerTitulo,
  type Hilo,
  type Mensaje,
  type ResumenHilo,
} from './chat.ts';
import { crearAnotacion, leerComentario } from './anotaciones.ts';
import { crearMemoriaDeEjemplo } from './ejemplo.ts';
import type { Entorno } from './informe.ts';
import { MemoriaSinTexto, extraer, type Pagina } from './extraccion.ts';
import { aceptarPropuestos, crearPropio, guion, leerCambios, type Pregunta } from './preguntas.ts';
import { ConversacionPerdida, FalloModelo, type Modelo } from './modelo.ts';
import paquete from '../package.json' with { type: 'json' };

// interfaz: the folder with the built reader; the executable carries its own.
// latido: what each open tab's latido does; only the executable gives one, to shut down when none comes (crearApagado).
// actualizar: puts that version in place of the running executable and restarts it; only the executable gives one.
export type Opciones = {
  carpetaDatos: string;
  modelo: Modelo;
  interfaz?: string;
  latido?: () => void;
  actualizar?: (version: string) => Promise<void>;
};

const resumen = ({ id, titulo, ambito }: Hilo): ResumenHilo => ({ id, titulo, ...(ambito && { ambito }) });

// The list without the item of that id, or undefined if it has none.
function sinElDe<T extends { id: string }>(lista: T[], id: string): T[] | undefined {
  const quedan = lista.filter((x) => x.id !== id);
  return quedan.length === lista.length ? undefined : quedan;
}

// What the reader gets when a call to the model fails.
function fallo(e: unknown) {
  const error = e instanceof Error ? e.message : String(e);
  return e instanceof FalloModelo ? { error, causa: e.causa, detalle: e.detalle } : { error, causa: 'otro' as const, detalle: error };
}

function crearApp({ carpetaDatos, modelo: sinContar, interfaz = 'dist', latido, actualizar }: Opciones) {
  const { modelo, enCurso } = contarLlamadas(sinContar);
  const almacen = crearAlmacen(carpetaDatos);
  const app = new Hono();
  const noEncontrada = { error: 'No existe esa memoria.' };
  const noExisteHilo = { error: 'No existe ese hilo.' };
  const noExistePregunta = { error: 'No existe esa pregunta.' };
  const noExisteAnotacion = { error: 'No existe esa anotación.' };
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

  // Checked again on each request: the docente may have signed in meanwhile.
  app.get('/api/antigravity', async (c) => c.json(await modelo.disponibilidad()));

  // ocupado: a call to the model is in flight, so updating now would cut it.
  app.get('/api/version', (c) => c.json({ version: paquete.version, actualizable: !!actualizar, ocupado: enCurso() > 0 }));

  // For the informe de problemas: what it is and where it runs, nothing of the memorias.
  app.get('/api/entorno', async (c) => {
    const [agy, { estado }] = await Promise.all([modelo.versionAgy(), modelo.disponibilidad()]);
    return c.json({ version: paquete.version, agy, sistema: `${platform()} ${release()}`, arquitectura: arch(), antigravity: estado } satisfies Entorno);
  });

  app.post('/api/latido', (c) => {
    latido?.();
    return c.body(null, 204);
  });

  // These start programs, and any web page open in the browser can POST to 127.0.0.1: only the tool's own page may.
  const soloLaHerramienta: MiddlewareHandler = async (c, siguiente) => {
    const origen = c.req.header('Origin');
    if (c.req.method === 'POST' && origen && origen !== `http://${c.req.header('Host')}`) {
      return c.json({ error: 'Solo la propia herramienta puede hacer esto.' }, 403);
    }
    await siguiente();
  };
  app.use('/api/antigravity/*', soloLaHerramienta);
  app.use('/api/actualizar', soloLaHerramienta);

  // Never on its own, nor while the model answers (the tab doesn't offer it then either).
  app.post('/api/actualizar', async (c) => {
    if (!actualizar) return c.json({ error: 'Esta copia de PFG Audit no se actualiza sola.' }, 404);
    const { version } = await c.req.json().catch(() => ({}));
    // It goes into the download address.
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return c.json({ error: 'Esa versión no es válida.' }, 400);
    if (enCurso() > 0) return c.json({ error: 'El agente está respondiendo: actualiza cuando acabe.' }, 409);
    try {
      await actualizar(version);
      return c.body(null, 204);
    } catch (e) {
      return c.json({ error: `No se ha podido actualizar: ${e instanceof Error ? e.message : e}` }, 500);
    }
  });

  // Gives the disponibilidad right after: 'instalando' while the installer runs in the background.
  app.post('/api/antigravity/instalar', async (c) => {
    modelo.instalar();
    return c.json(await modelo.disponibilidad());
  });

  app.post('/api/antigravity/sesion', async (c) => {
    try {
      await modelo.iniciarSesion();
      return c.body(null, 204);
    } catch (e) {
      return c.json({ error: `No se ha podido abrir Antigravity para iniciar sesión: ${e instanceof Error ? e.message : e}` }, 500);
    }
  });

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
    // No preguntas yet: they come from the reading (ADR 0004).
    return c.json(await almacen.guardar(nombre, pdf, extraccion), 201);
  });

  app.get('/api/memorias', async (c) => c.json(await almacen.listar()));

  app.get('/api/memorias/:id', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    return memoria ? c.json(memoria) : c.json(noEncontrada, 404);
  });

  app.get('/api/memorias/:id/preguntas', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ preguntas: await almacen.preguntas(memoria.id) });
  });

  // Derived from the preguntas each time, so it never goes out of step with them.
  app.get('/api/memorias/:id/guion', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const apuntes = await almacen.apuntes(memoria.id);
    // Only the preguntas carry an apunte; an anotación is told apart by its comentario.
    const entradas = guion(await almacen.preguntas(memoria.id), memoria.paginas, await almacen.anotaciones(memoria.id)).map((e) =>
      'comentario' in e ? e : { ...e, apunte: apuntes.preguntas[e.id] ?? '' },
    );
    return c.json({ general: apuntes.general, entradas });
  });

  app.post('/api/memorias/:id/preguntas', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const datos = await c.req.json().catch(() => undefined);
    const pregunta = crearPropio(datos, memoria.paginas);
    if (typeof pregunta === 'string') return c.json({ error: pregunta }, 400);
    // Created from a hilo: it comes from that hilo and keeps a copy of it.
    // Created from an anotación: it becomes the pregunta, so it is deleted, and its hilo becomes the pregunta's.
    const { hilo, anotacion } = (datos ?? {}) as Record<string, unknown>;
    if (hilo !== undefined && typeof hilo !== 'string') return c.json(noExisteHilo, 400);
    if (anotacion !== undefined && typeof anotacion !== 'string') return c.json(noExisteAnotacion, 400);
    // The hilo and the anotación are checked in the same write that saves the pregunta, so one deleted meanwhile
    // is never linked, and an anotación converted twice gives a single pregunta.
    const error = await enCola(async () => {
      const anotada = anotacion === undefined ? undefined : (await almacen.anotaciones(memoria.id)).find((a) => a.id === anotacion);
      if (anotacion !== undefined && !anotada) return noExisteAnotacion;
      const deHilo = hilo ?? anotada?.hilo;
      if (deHilo !== undefined) {
        const origen = await buscarHilo(memoria, deHilo);
        if (!origen) return noExisteHilo;
        pregunta.hilo = deHilo;
        if (origen.mensajes.length) pregunta.copiaHilo = origen.mensajes.map((m) => marcarRangos(m, memoria.paginas));
      }
      if (anotada) await borrarAnotacion(memoria, anotada.id);
      await almacen.guardarPreguntas(memoria.id, [...(await almacen.preguntas(memoria.id)), pregunta]);
    });
    return error ? c.json(error, 400) : c.json(pregunta, 201);
  });

  // The preguntas the model proposes on the pages of an ámbito, saved and returned; peticion: the docente's message
  // asking for them; hilo: the one that asked for them.
  async function proponerSobre(memoria: Memoria, ambito: Pagina[], peticion: string, hilo?: string): Promise<Pregunta[]> {
    const candidatos = await modelo.proponerPreguntas({
      paginas: memoria.paginas,
      carpeta: almacen.carpeta(memoria.id),
      peticion,
      ambito: { paginas: ambito, existentes: await almacen.preguntas(memoria.id) },
    });
    // Checked against the preguntas as they are now: the docente may have created one meanwhile.
    return enCola(async () => {
      const preguntas = await almacen.preguntas(memoria.id);
      // A hilo deleted while the model proposed is not linked: its preguntas stay without it, as deleting it leaves them.
      const ligadas = hilo && (await buscarHilo(memoria, hilo)) ? hilo : undefined;
      const aceptados = aceptarPropuestos(candidatos, ambito, preguntas).map((p) => (ligadas ? { ...p, hilo: ligadas } : p));
      await almacen.guardarPreguntas(memoria.id, [...preguntas, ...aceptados]);
      return aceptados;
    });
  }

  // A request for preguntas in the chat is a request for preguntas on the pages the model marks.
  // Gives the notice that replaces the mark and the preguntas proposed. A failure is only told in the
  // notice, so the docente keeps the rest of the answer.
  async function preguntasDelChat(memoria: Memoria, hilo: Hilo, peticion: string, { desde, hasta }: { desde: number; hasta: number }) {
    const ambito = memoria.paginas.filter((p) => p.numero >= desde && p.numero <= hasta);
    if (!ambito.length) return { aviso: 'La memoria no tiene esas páginas.' };
    // The whole memoria would bring back the batch proposed at loading (ADR 0004); a one-page memoria is just a page.
    if (ambito.length === memoria.paginas.length && ambito.length > 1)
      return { aviso: 'No propongo preguntas sobre la memoria entera: dime sobre qué páginas las quieres.' };
    const [primera, ultima] = [ambito[0].numero, ambito.at(-1)!.numero];
    try {
      const preguntas = await proponerSobre(memoria, ambito, peticion, hilo.id);
      return { aviso: avisoDePreguntas(primera, ultima, preguntas.length), preguntas };
    } catch (e) {
      const { causa, detalle } = fallo(e);
      return { aviso: avisoDePreguntas(primera, ultima, e instanceof Error ? e : new Error(String(e))), fallo: { causa, detalle } };
    }
  }

  // The docente's decision on a pregunta: its estado, its formulacion or its repreguntas.
  app.patch('/api/memorias/:id/preguntas/:pregunta', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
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
    return pregunta ? c.json(pregunta) : c.json(noExistePregunta, 404);
  });

  // A pregunta propia the docente no longer wants is deleted, and its apunte with it (ADR 0005).
  // Its hilo, if any, stays. A propuesta is only decided, and a descartada stays so the model doesn't propose it again.
  app.delete('/api/memorias/:id/preguntas/:pregunta', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const id = c.req.param('pregunta');
    const resultado = await enCola(async () => {
      const preguntas = await almacen.preguntas(memoria.id);
      const pregunta = preguntas.find((p) => p.id === id);
      if (!pregunta) return 404 as const;
      if (pregunta.origen !== 'propio' || pregunta.estado === 'descartada') return 409 as const;
      await almacen.guardarPreguntas(memoria.id, sinElDe(preguntas, id)!);
      const apuntes = await almacen.apuntes(memoria.id);
      if (id in apuntes.preguntas) {
        delete apuntes.preguntas[id];
        await almacen.guardarApuntes(memoria.id, apuntes);
      }
      return 204 as const;
    });
    if (resultado === 404) return c.json(noExistePregunta, 404);
    if (resultado === 409) return c.json({ error: 'Solo se borra una pregunta propia en el guion; una propuesta se descarta.' }, 409);
    return c.body(null, 204);
  });

  // A borrador of the pregunta's formulación and contexto, from its hilo if it has one with messages,
  // or from the copy of a hilo deleted since.
  // Never saved: the docente edits it and saves it like any other change.
  app.post('/api/memorias/:id/preguntas/:pregunta/borrador', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const pregunta = await buscarPregunta(memoria, c.req.param('pregunta'));
    if (!pregunta) return c.json(noExistePregunta, 404);
    const hilo = (pregunta.hilo ? (await buscarHilo(memoria, pregunta.hilo))?.mensajes : undefined) ?? pregunta.copiaHilo;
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
  const buscarPregunta = async (memoria: Memoria, id: string) => (await almacen.preguntas(memoria.id)).find((p) => p.id === id);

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
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ hilos: (await almacen.hilos(memoria.id)).map(resumen) });
  });

  // Opens a hilo on an ámbito (ambito, pagina, cita, as for a pregunta), on a pregunta or an anotación without
  // hilo, which it is linked to, or, with none, on the whole memoria. Its title comes with its first message.
  app.post('/api/memorias/:id/hilos', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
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
      if (abierto === 404) return c.json(noExistePregunta, 404);
      if (abierto === 409) return c.json({ error: 'Esa pregunta ya tiene su hilo.' }, 409);
      return c.json(resumen(abierto), 201);
    }
    // Unlike a pregunta's, its hilo doesn't carry it to the model: an anotación is only the docente's.
    if (datos.anotacion !== undefined) {
      const abierto = await enCola(async () => {
        const anotaciones = await almacen.anotaciones(memoria.id);
        const anotacion = anotaciones.find((a) => a.id === datos.anotacion);
        if (!anotacion) return 404 as const;
        if (anotacion.hilo) return 409 as const;
        const hilo: Hilo = { id: randomUUID(), titulo: '', ambito: ambitoDePregunta(anotacion), mensajes: [] };
        await almacen.guardarHilos(memoria.id, [...(await almacen.hilos(memoria.id)), hilo]);
        anotacion.hilo = hilo.id;
        await almacen.guardarAnotaciones(memoria.id, anotaciones);
        return hilo;
      });
      if (abierto === 404) return c.json(noExisteAnotacion, 404);
      if (abierto === 409) return c.json({ error: 'Esa anotación ya tiene su hilo.' }, 409);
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
    const memoria = await almacen.obtener(c.req.param('id'));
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
        pregunta: hilo.pregunta ? await buscarPregunta(memoria, hilo.pregunta) : undefined,
      };
      // A lost conversation starts again with what the hilo had, so the docente loses nothing.
      const { respuesta, conversacion } = await modelo
        .conversar({ ...entrada, conversacion: hilo.conversacion })
        .catch((e) => {
          if (!(e instanceof ConversacionPerdida)) throw e;
          return modelo.conversar({ ...entrada, historial: hilo.mensajes });
        });
      const pedido = pedidoDePreguntas(respuesta);
      const { aviso, preguntas, fallo: falloPreguntas } = pedido ? await preguntasDelChat(memoria, hilo, enviado.texto, pedido) : {};
      const { texto: sinTitulo, titulo } = extraerTitulo(respuesta);
      const texto = pedido ? sinTitulo.replace(pedido.marca, aviso!) : sinTitulo;
      const contestacion: Mensaje = { rol: 'chat', partes: partes(texto.trim(), memoria.paginas), ...(falloPreguntas && { fallo: falloPreguntas }) };
      // As saved now: this hilo may have been renamed or deleted meanwhile.
      await cambiarHilo(memoria, hilo.id, (h) => ({
        ...h,
        titulo: h.titulo || titulo || tituloDe(enviado.texto),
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
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const hilo = await buscarHilo(memoria, c.req.param('hilo'));
    if (!hilo) return c.json(noExisteHilo, 404);
    const { conversacion: _, ...visible } = hilo;
    visible.mensajes = visible.mensajes.map((m) => marcarRangos(m, memoria.paginas));
    // pendiente: the message whose answer is on its way, not saved until it arrives.
    const pendiente = pendientes.get(clavePendiente(memoria, hilo));
    return c.json({ ...visible, ...(pendiente && { pendiente }) });
  });

  // Renames a hilo: its title is the only thing the docente changes.
  app.patch('/api/memorias/:id/hilos/:hilo', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const cambio = leerTitulo(await c.req.json().catch(() => undefined));
    if (typeof cambio === 'string') return c.json({ error: cambio }, 400);
    const hilo = await cambiarHilo(memoria, c.req.param('hilo'), (h) => ({ ...h, ...cambio }));
    return hilo ? c.json(resumen(hilo)) : c.json(noExisteHilo, 404);
  });

  app.delete('/api/memorias/:id/hilos/:hilo', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const borrado = await enCola(async () => {
      const quedan = sinElDe(await almacen.hilos(memoria.id), c.req.param('hilo'));
      if (!quedan) return false;
      await almacen.guardarHilos(memoria.id, quedan);
      // Its preguntas and anotaciones stay, without the link.
      const preguntas = await almacen.preguntas(memoria.id);
      const suyas = preguntas.filter((p) => p.hilo === c.req.param('hilo'));
      suyas.forEach((p) => delete p.hilo);
      if (suyas.length) await almacen.guardarPreguntas(memoria.id, preguntas);
      const anotaciones = await almacen.anotaciones(memoria.id);
      const anotadas = anotaciones.filter((a) => a.hilo === c.req.param('hilo'));
      anotadas.forEach((a) => delete a.hilo);
      if (anotadas.length) await almacen.guardarAnotaciones(memoria.id, anotaciones);
      return true;
    });
    return borrado ? c.body(null, 204) : c.json(noExisteHilo, 404);
  });

  // Anotaciones are only the docente's: they are never sent to the model nor go to the defensa.
  app.get('/api/memorias/:id/anotaciones', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json({ anotaciones: await almacen.anotaciones(memoria.id) });
  });

  app.post('/api/memorias/:id/anotaciones', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const anotacion = crearAnotacion(await c.req.json().catch(() => undefined), memoria.paginas);
    if (typeof anotacion === 'string') return c.json({ error: anotacion }, 400);
    await enCola(async () => almacen.guardarAnotaciones(memoria.id, [...(await almacen.anotaciones(memoria.id)), anotacion]));
    return c.json(anotacion, 201);
  });

  // Its comentario is the only thing the docente changes: a different cita is deleted and made again.
  app.patch('/api/memorias/:id/anotaciones/:anotacion', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const { comentario: datos } = ((await c.req.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
    const comentario = leerComentario(datos);
    if (typeof comentario !== 'string') return c.json(comentario, 400);
    const anotacion = await enCola(async () => {
      const anotaciones = await almacen.anotaciones(memoria.id);
      const i = anotaciones.findIndex((a) => a.id === c.req.param('anotacion'));
      if (i < 0) return undefined;
      anotaciones[i] = { ...anotaciones[i], comentario };
      await almacen.guardarAnotaciones(memoria.id, anotaciones);
      return anotaciones[i];
    });
    return anotacion ? c.json(anotacion) : c.json(noExisteAnotacion, 404);
  });

  app.delete('/api/memorias/:id/anotaciones/:anotacion', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const borrada = await enCola(() => borrarAnotacion(memoria, c.req.param('anotacion')));
    return borrada ? c.body(null, 204) : c.json(noExisteAnotacion, 404);
  });

  // Only inside enCola. False if it no longer exists.
  async function borrarAnotacion(memoria: Memoria, id: string) {
    const quedan = sinElDe(await almacen.anotaciones(memoria.id), id);
    if (!quedan) return false;
    await almacen.guardarAnotaciones(memoria.id, quedan);
    return true;
  }

  app.get('/api/memorias/:id/apuntes', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    return c.json(await almacen.apuntes(memoria.id));
  });

  // The apunte's text as the docente has it now: the modo defensa saves it while they write.
  async function apuntar(memoria: Memoria, datos: unknown, cambio: (apuntes: Apuntes, texto: string) => void) {
    const { texto } = (datos ?? {}) as Record<string, unknown>;
    if (typeof texto !== 'string') return 'El apunte debe ser un texto.';
    await enCola(async () => {
      const apuntes = await almacen.apuntes(memoria.id);
      cambio(apuntes, texto);
      await almacen.guardarApuntes(memoria.id, apuntes);
    });
  }

  app.put('/api/memorias/:id/apuntes/general', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const error = await apuntar(memoria, await c.req.json().catch(() => undefined), (a, texto) => (a.general = texto));
    return error ? c.json({ error }, 400) : c.body(null, 204);
  });

  app.put('/api/memorias/:id/preguntas/:pregunta/apunte', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    if (!memoria) return c.json(noEncontrada, 404);
    const pregunta = c.req.param('pregunta');
    if (!(await buscarPregunta(memoria, pregunta))) return c.json(noExistePregunta, 404);
    const error = await apuntar(memoria, await c.req.json().catch(() => undefined), (a, texto) => (a.preguntas[pregunta] = texto));
    return error ? c.json({ error }, 400) : c.body(null, 204);
  });

  app.delete('/api/memorias/:id', async (c) =>
    (await almacen.borrar(c.req.param('id'))) ? c.body(null, 204) : c.json(noEncontrada, 404),
  );

  // Repeating the recorrido: the memoria de ejemplo as it came, recreated if it was deleted. Queued, so no change
  // to its preguntas or hilos writes into it halfway.
  app.post('/api/memoria-de-ejemplo', async (c) => c.json({ id: await enCola(() => crearMemoriaDeEjemplo(carpetaDatos)) }, 201));

  app.get('/api/memorias/:id/pdf', async (c) => {
    const pdf = await almacen.pdf(c.req.param('id'));
    return pdf ? c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf' }) : c.json(noEncontrada, 404);
  });

  // The built reader (npm start runs vite build first).
  // Read whole: a read stream cannot read the files embedded in the executable.
  app.use(
    '*',
    serveStatic({
      root: interfaz,
      join,
      getContent: (ruta) => readFile(ruta).catch(() => null),
      isDir: async (ruta) => (await stat(ruta).catch(() => undefined))?.isDirectory(),
    }),
  );
  return app;
}

// Listens only on the local machine: memorias contain personal data.
export function arrancar(opciones: Opciones, puerto: number) {
  return serve({ fetch: crearApp(opciones).fetch, port: puerto, hostname: '127.0.0.1' });
}
