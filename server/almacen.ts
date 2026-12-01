import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Anotacion } from './anotaciones.ts';
import type { Hilo } from './chat.ts';
import type { Extraccion } from './extraccion.ts';
import type { Pregunta } from './preguntas.ts';

export type Memoria = { id: string; nombre: string; cargada: string } & Extraccion;
// What the docente writes during the defensa: one general apunte and one per pregunta, by its id.
// Kept apart from the preguntas, so a pregunta's apunte outlives its estado.
export type Apuntes = { general: string; preguntas: Record<string, string> };

// enGuion: how many preguntas are in the guion, as the portada shows.
export type ResumenMemoria = Omit<Memoria, 'paginas'> & { numPaginas: number; enGuion: number };

// One subfolder per memoria; ids are UUIDs, so anything else can never name a folder.
const ID = /^[0-9a-f-]{36}$/;

export function crearAlmacen(carpetaDatos: string) {
  const carpeta = (id: string) => join(carpetaDatos, id);
  const archivo = (id: string, nombre: string) => join(carpeta(id), nombre);

  async function leer<T>(id: string, nombre: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(archivo(id, nombre), 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  // Never creates the folder: a model answer that arrives after the memoria was deleted must not bring it back.
  // Written aside and renamed, so a request never reads a half-written file.
  async function escribir(id: string, nombre: string, datos: unknown) {
    const temporal = archivo(id, `${nombre}.${randomUUID()}.tmp`);
    await writeFile(temporal, JSON.stringify(datos));
    await rename(temporal, archivo(id, nombre));
  }

  async function obtener(id: string): Promise<Memoria | undefined> {
    return ID.test(id) ? leer<Memoria>(id, 'memoria.json') : undefined;
  }

  // Data saved in an older format is not supported: nobody else has the tool installed (spec #38).
  const preguntas = async (id: string): Promise<Pregunta[]> => (await leer<Pregunta[]>(id, 'preguntas.json')) ?? [];

  return {
    carpeta,
    obtener,

    // id: only the memoria de ejemplo brings its own.
    async guardar(nombre: string, pdf: Uint8Array, extraccion: Extraccion, id: string = randomUUID()): Promise<Memoria> {
      const memoria = { id, nombre, cargada: new Date().toISOString(), ...extraccion };
      await mkdir(carpeta(memoria.id), { recursive: true });
      await writeFile(archivo(memoria.id, 'memoria.pdf'), pdf);
      await escribir(memoria.id, 'memoria.json', memoria);
      return memoria;
    },

    preguntas,

    guardarPreguntas: (id: string, preguntas: Pregunta[]) => escribir(id, 'preguntas.json', preguntas),

    anotaciones: async (id: string): Promise<Anotacion[]> => (await leer<Anotacion[]>(id, 'anotaciones.json')) ?? [],

    guardarAnotaciones: (id: string, anotaciones: Anotacion[]) => escribir(id, 'anotaciones.json', anotaciones),

    hilos: async (id: string): Promise<Hilo[]> => (await leer<{ hilos: Hilo[] }>(id, 'chat.json'))?.hilos ?? [],

    guardarHilos: (id: string, hilos: Hilo[]) => escribir(id, 'chat.json', { hilos }),

    apuntes: async (id: string): Promise<Apuntes> => (await leer<Apuntes>(id, 'apuntes.json')) ?? { general: '', preguntas: {} },

    guardarApuntes: (id: string, apuntes: Apuntes) => escribir(id, 'apuntes.json', apuntes),

    async listar(): Promise<ResumenMemoria[]> {
      const ids = await readdir(carpetaDatos).catch(() => []);
      const memorias = (await Promise.all(ids.map(obtener))).filter((m) => m !== undefined);
      const resumenes = memorias.map(async ({ paginas, ...m }) => ({
        ...m,
        numPaginas: paginas.length,
        enGuion: (await preguntas(m.id)).filter((p) => p.estado === 'guion').length,
      }));
      return (await Promise.all(resumenes)).sort((a, b) => b.cargada.localeCompare(a.cargada));
    },

    // Removes the whole subfolder: the PDF and everything generated from it.
    async borrar(id: string): Promise<boolean> {
      if (!(await obtener(id))) return false;
      // Retries: a request for preguntas still running may write into the folder while it is being removed.
      await rm(carpeta(id), { recursive: true, force: true, maxRetries: 3 });
      return true;
    },

    async pdf(id: string): Promise<Buffer | undefined> {
      return (await obtener(id)) && readFile(archivo(id, 'memoria.pdf'));
    },
  };
}
