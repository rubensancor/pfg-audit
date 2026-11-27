import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { arrancar } from '../server/app.ts';
import type { PreguntaCandidata } from '../server/preguntas.ts';
import type { Borrador, Disponibilidad, EntradaBorrador, EntradaChat, EntradaPreguntas, RespuestaChat } from '../server/modelo.ts';

// Starts the real server on a random port for each test, with the model double.
export function servidorDePrueba() {
  const s = {
    base: '',
    carpetaDatos: '',
    // What the model double answers; each test sets its own.
    proponerPreguntas: async (_: EntradaPreguntas): Promise<PreguntaCandidata[]> => [],
    conversar: async (_: EntradaChat): Promise<RespuestaChat> => ({ respuesta: '', conversacion: 'c' }),
    redactarBorrador: async (_: EntradaBorrador): Promise<Borrador> => ({ formulacion: '', contexto: '' }),
    disponibilidad: async (): Promise<Disponibilidad> => ({ estado: 'listo' }),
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
    // Until the initial generation of a memoria's preguntas ends.
    async esperarLista(id: string) {
      for (let i = 0; i < 100; i++) {
        if ((await s.get(`/api/memorias/${id}/preguntas`)).generacion.estado === 'lista') return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('la generación no termina');
    },
  };
  let cerrar = () => {};

  beforeEach(async () => {
    s.carpetaDatos = await mkdtemp(join(tmpdir(), 'pfg-audit-'));
    s.proponerPreguntas = async () => [];
    s.conversar = async () => ({ respuesta: '', conversacion: 'c' });
    s.redactarBorrador = async () => ({ formulacion: '', contexto: '' });
    s.disponibilidad = async () => ({ estado: 'listo' });
    const modelo = {
      proponerPreguntas: (e: EntradaPreguntas) => s.proponerPreguntas(e),
      conversar: (e: EntradaChat) => s.conversar(e),
      redactarBorrador: (e: EntradaBorrador) => s.redactarBorrador(e),
      disponibilidad: () => s.disponibilidad(),
    };
    const servidor = arrancar({ carpetaDatos: s.carpetaDatos, modelo }, 0);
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
