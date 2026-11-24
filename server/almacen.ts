import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Extraccion } from './extraccion.ts';
import type { Generacion, Hilo } from './hilos.ts';

export type Memoria = { id: string; nombre: string; cargada: string; generacion: Generacion } & Extraccion;
export type ResumenMemoria = Omit<Memoria, 'paginas'> & { numPaginas: number };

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

  // Never creates the folder: a generation that ends after the memoria was deleted must not bring it back.
  const escribir = (id: string, nombre: string, datos: unknown) => writeFile(archivo(id, nombre), JSON.stringify(datos));

  async function obtener(id: string): Promise<Memoria | undefined> {
    if (!ID.test(id)) return undefined;
    const memoria = await leer<Memoria>(id, 'memoria.json');
    if (!memoria) return undefined;
    const generacion = (await leer<Generacion>(id, 'generacion.json')) ?? {
      estado: 'fallida',
      error: 'Esta memoria se cargó antes de que la herramienta propusiera hilos.',
    };
    // Memorias saved before paginasSinTexto existed have no such field.
    return { ...memoria, paginasSinTexto: memoria.paginasSinTexto ?? [], generacion };
  }

  return {
    carpeta,
    obtener,

    async guardar(nombre: string, pdf: Uint8Array, extraccion: Extraccion): Promise<Memoria> {
      const { generacion, ...memoria } = {
        id: randomUUID(),
        nombre,
        cargada: new Date().toISOString(),
        ...extraccion,
        generacion: { estado: 'generando' } as Generacion,
      };
      await mkdir(carpeta(memoria.id), { recursive: true });
      await writeFile(archivo(memoria.id, 'memoria.pdf'), pdf);
      await escribir(memoria.id, 'generacion.json', generacion);
      await escribir(memoria.id, 'memoria.json', memoria);
      return { ...memoria, generacion };
    },

    guardarGeneracion: (id: string, generacion: Generacion) => escribir(id, 'generacion.json', generacion),

    async hilos(id: string): Promise<Hilo[]> {
      return (await leer<Hilo[]>(id, 'hilos.json')) ?? [];
    },

    guardarHilos: (id: string, hilos: Hilo[]) => escribir(id, 'hilos.json', hilos),

    async listar(): Promise<ResumenMemoria[]> {
      const ids = await readdir(carpetaDatos).catch(() => []);
      const memorias = (await Promise.all(ids.map(obtener))).filter((m) => m !== undefined);
      return memorias
        .map(({ paginas, ...m }) => ({ ...m, numPaginas: paginas.length }))
        .sort((a, b) => b.cargada.localeCompare(a.cargada));
    },

    // Removes the whole subfolder: the PDF and everything generated from it.
    async borrar(id: string): Promise<boolean> {
      if (!(await obtener(id))) return false;
      await rm(carpeta(id), { recursive: true, force: true });
      return true;
    },

    async pdf(id: string): Promise<Buffer | undefined> {
      return (await obtener(id)) && readFile(archivo(id, 'memoria.pdf'));
    },
  };
}
