import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pagina } from './extraccion.ts';

export type Memoria = { id: string; nombre: string; cargada: string; paginas: Pagina[] };
export type ResumenMemoria = Omit<Memoria, 'paginas'> & { numPaginas: number };

// One subfolder per memoria; ids are UUIDs, so anything else can never name a folder.
const ID = /^[0-9a-f-]{36}$/;

export function crearAlmacen(carpetaDatos: string) {
  const carpeta = (id: string) => join(carpetaDatos, id);

  async function obtener(id: string): Promise<Memoria | undefined> {
    if (!ID.test(id)) return undefined;
    try {
      return JSON.parse(await readFile(join(carpeta(id), 'memoria.json'), 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  return {
    obtener,

    async guardar(nombre: string, pdf: Uint8Array, paginas: Pagina[]): Promise<Memoria> {
      const memoria = { id: randomUUID(), nombre, cargada: new Date().toISOString(), paginas };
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

    async pdf(id: string): Promise<Buffer | undefined> {
      return (await obtener(id)) && readFile(join(carpeta(id), 'memoria.pdf'));
    },
  };
}
