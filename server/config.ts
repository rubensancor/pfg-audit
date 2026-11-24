import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export type Config = { carpetaDatos: string };

// carpetaDatos is resolved relative to the config file, not to the cwd.
export async function leerConfig(ruta: string): Promise<Config> {
  const { carpetaDatos } = JSON.parse(await readFile(ruta, 'utf8'));
  if (typeof carpetaDatos !== 'string' || !carpetaDatos) {
    throw new Error(`${ruta}: falta "carpetaDatos", la carpeta donde se guardan las memorias.`);
  }
  return { carpetaDatos: resolve(dirname(ruta), carpetaDatos) };
}
