import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hilosDeV1, type ChatV1, type Hilo } from './chat.ts';
import type { Extraccion } from './extraccion.ts';
import type { Pregunta } from './preguntas.ts';

export type Memoria = { id: string; nombre: string; cargada: string } & Extraccion;
// What the docente writes during the defensa: one general apunte and one per pregunta, by its id.
// Kept apart from the preguntas, so a pregunta's apunte outlives its estado.
export type Apuntes = { general: string; preguntas: Record<string, string> };

export type ResumenMemoria = Omit<Memoria, 'paginas'> & { numPaginas: number; elegidas: number };

// A pregunta as the v1 saved it, when it was called hilo.
type HiloV1 = Omit<Pregunta, 'formulacion' | 'contexto' | 'estado' | 'repreguntas'> & {
  pregunta: string;
  estado: 'pendiente' | 'elegido' | 'descartado';
  repreguntas?: string[];
};
const ESTADOS_V1 = { pendiente: 'pendiente', elegido: 'elegida', descartado: 'descartada' } as const;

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
    if (!ID.test(id)) return undefined;
    // The generacion.json of memorias loaded when preguntas were generated at loading is ignored.
    const memoria = await leer<Memoria>(id, 'memoria.json');
    if (!memoria) return undefined;
    // Memorias saved before paginasSinTexto existed have no such field.
    return { ...memoria, paginasSinTexto: memoria.paginasSinTexto ?? [] };
  }

  async function preguntas(id: string): Promise<Pregunta[]> {
    // Preguntas saved before the contexto existed have none.
    const guardadas = await leer<(Omit<Pregunta, 'contexto'> & { contexto?: string })[]>(id, 'preguntas.json');
    if (guardadas) return guardadas.map((p) => ({ ...p, contexto: p.contexto ?? '' }));
    // Until its first change, a memoria saved by the v1 keeps them in hilos.json, with masculine
    // estados, the formulación under «pregunta» and, the oldest ones, no repreguntas.
    const hilos = (await leer<HiloV1[]>(id, 'hilos.json')) ?? [];
    return hilos.map(({ pregunta, estado, repreguntas, ...h }) => ({
      ...h,
      formulacion: pregunta,
      contexto: '',
      estado: ESTADOS_V1[estado],
      repreguntas: repreguntas ?? [],
    }));
  }

  return {
    carpeta,
    obtener,

    async guardar(nombre: string, pdf: Uint8Array, extraccion: Extraccion): Promise<Memoria> {
      const memoria = { id: randomUUID(), nombre, cargada: new Date().toISOString(), ...extraccion };
      await mkdir(carpeta(memoria.id), { recursive: true });
      await writeFile(archivo(memoria.id, 'memoria.pdf'), pdf);
      await escribir(memoria.id, 'memoria.json', memoria);
      return memoria;
    },

    preguntas,

    guardarPreguntas: (id: string, preguntas: Pregunta[]) => escribir(id, 'preguntas.json', preguntas),

    // Until its first change, a memoria saved by the v1 keeps its single conversation in chat.json.
    async hilos(id: string): Promise<Hilo[]> {
      const chat = await leer<{ hilos: Hilo[] } | ChatV1>(id, 'chat.json');
      if (!chat) return [];
      return 'hilos' in chat ? chat.hilos : hilosDeV1(chat);
    },

    guardarHilos: (id: string, hilos: Hilo[]) => escribir(id, 'chat.json', { hilos }),

    apuntes: async (id: string): Promise<Apuntes> => (await leer<Apuntes>(id, 'apuntes.json')) ?? { general: '', preguntas: {} },

    guardarApuntes: (id: string, apuntes: Apuntes) => escribir(id, 'apuntes.json', apuntes),

    async listar(): Promise<ResumenMemoria[]> {
      const ids = await readdir(carpetaDatos).catch(() => []);
      const memorias = (await Promise.all(ids.map(obtener))).filter((m) => m !== undefined);
      const resumenes = memorias.map(async ({ paginas, ...m }) => ({
        ...m,
        numPaginas: paginas.length,
        elegidas: (await preguntas(m.id)).filter((p) => p.estado === 'elegida').length,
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
