import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Extraccion } from './extraccion.ts';

export type Memoria = { id: string; nombre: string; cargada: string } & Extraccion;
export type ResumenMemoria = Omit<Memoria, 'paginas'> & { numPaginas: number };

// One subfolder per memoria; ids are UUIDs, so anything else can never name a folder.
const ID = /^[0-9a-f-]{36}$/;

export function crearAlmacen(carpetaDatos: string) {
  const carpeta = (id: string) => join(carpetaDatos, id);

  async function obtener(id: string): Promise<Memoria | undefined> {
    if (!ID.test(id)) return undefined;
    try {
      // Memorias saved before paginasSinTexto existed have no such field.
      return { paginasSinTexto: [], ...JSON.parse(await readFile(join(carpeta(id), 'memoria.json'), 'utf8')) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  return {
    obtener,

    async guardar(nombre: string, pdf: Uint8Array, extraccion: Extraccion): Promise<Memoria> {
      const memoria = { id: randomUUID(), nombre, cargada: new Date().toISOString(), ...extraccion };
      await mkdir(carpeta(memoria.id), { recursive: true });
      await writeFile(join(carpeta(memoria.id), 'memoria.pdf'), pdf);
      await writeFile(join(carpeta(memoria.id), 'memoria.json'), JSON.stringify(memoria));
      return memoria;
    },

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
      return (await obtener(id)) && readFile(join(carpeta(id), 'memoria.pdf'));
    },
  };
}
