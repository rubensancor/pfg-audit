import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { arrancar } from '../server/app.ts';
import { conMemoriaDeEjemplo } from '../server/ejemplo.ts';
import type { Pregunta, PreguntaCandidata } from '../server/preguntas.ts';
import type { Borrador, Disponibilidad, EntradaBorrador, EntradaChat, EntradaPreguntas, RespuestaChat } from '../server/modelo.ts';

// Starts the real server on a random port for each test, with the model double.
// ejemplo: as the tool starts, with the memoria de ejemplo and its recorded model in front of the double.
// actualizar: as the executable's, which only it has.
export function servidorDePrueba({ ejemplo = false, actualizar }: { ejemplo?: boolean; actualizar?: (version: string) => Promise<void> } = {}) {
  const s = {
    base: '',
    carpetaDatos: '',
    // What the model double answers; each test sets its own.
    proponerPreguntas: async (_: EntradaPreguntas): Promise<PreguntaCandidata[]> => [],
    conversar: async (_: EntradaChat): Promise<RespuestaChat> => ({ respuesta: '', conversacion: 'c' }),
    redactarBorrador: async (_: EntradaBorrador): Promise<Borrador> => ({ formulacion: '', contexto: '' }),
    disponibilidad: async (): Promise<Disponibilidad> => ({ estado: 'listo' }),
    instalar: () => {},
    iniciarSesion: async () => {},
    versionAgy: async () => '1.5.18',
    cargar(pdf: Uint8Array, nombre = 'memoria.pdf') {
      return fetch(`${s.base}/api/memorias`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', 'X-Nombre-Archivo': encodeURIComponent(nombre) },
        body: new Uint8Array(pdf),
      });
    },
    async get(ruta: string) {
      return (await fetch(`${s.base}${ruta}`)).json();
    },
    // Opens a hilo on the ámbito given (none: the whole memoria). ruta: where to get it; enviar: posts a message.
    async abrirHilo(id: string, ambito?: object) {
      const res = await fetch(`${s.base}/api/memorias/${id}/hilos`, { method: 'POST', body: JSON.stringify(ambito ?? {}) });
      const hilo = await res.clone().json();
      const ruta = `/api/memorias/${id}/hilos/${hilo.id}`;
      const enviar = (cuerpo: unknown) =>
        fetch(`${s.base}${ruta}/mensajes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cuerpo),
        });
      return { res, hilo, ruta, enviar };
    },
    // Asks for preguntas on page pagina in a hilo, as the docente does, and deletes the hilo so the propuestas
    // are left on their own; gives them as saved.
    async proponer(id: string, pagina: number): Promise<Pregunta[]> {
      const conversar = s.conversar;
      s.conversar = async () => ({ respuesta: `[preguntas p. ${pagina}]`, conversacion: 'c' });
      try {
        const { ruta, enviar } = await s.abrirHilo(id);
        const { preguntas } = await (await enviar({ mensaje: 'Dame preguntas sobre esta página', pagina })).json();
        await fetch(`${s.base}${ruta}`, { method: 'DELETE' });
        return preguntas.map(({ hilo: _, ...p }: Pregunta) => p);
      } finally {
        s.conversar = conversar;
      }
    },
  };
  let cerrar = () => {};

  beforeEach(async () => {
    s.carpetaDatos = await mkdtemp(join(tmpdir(), 'pfg-audit-'));
    s.proponerPreguntas = async () => [];
    s.conversar = async () => ({ respuesta: '', conversacion: 'c' });
    s.redactarBorrador = async () => ({ formulacion: '', contexto: '' });
    s.disponibilidad = async () => ({ estado: 'listo' });
    s.instalar = () => {};
    s.iniciarSesion = async () => {};
    s.versionAgy = async () => '1.5.18';
    const modelo = {
      proponerPreguntas: (e: EntradaPreguntas) => s.proponerPreguntas(e),
      conversar: (e: EntradaChat) => s.conversar(e),
      redactarBorrador: (e: EntradaBorrador) => s.redactarBorrador(e),
      disponibilidad: () => s.disponibilidad(),
      instalar: () => s.instalar(),
      iniciarSesion: () => s.iniciarSesion(),
      versionAgy: () => s.versionAgy(),
    };
    const opciones = { carpetaDatos: s.carpetaDatos, modelo };
    const servidor = arrancar({ ...(ejemplo ? await conMemoriaDeEjemplo(opciones) : opciones), actualizar }, 0);
    await new Promise((r) => servidor.once('listening', r));
    s.base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    cerrar = () => servidor.close();
  });

  afterEach(async () => {
    cerrar();
    await rm(s.carpetaDatos, { recursive: true, force: true, maxRetries: 3 });
  });

  return s;
}
