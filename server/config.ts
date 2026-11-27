import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export type Config = { carpetaDatos: string; modeloPreguntas: string; modeloChat: string };

// carpetaDatos is resolved relative to the config file, not to the cwd.
// modeloHilos is how the v1 called modeloPreguntas; it is still accepted.
export async function leerConfig(ruta: string): Promise<Config> {
  const { carpetaDatos, modeloPreguntas, modeloHilos, modeloChat } = JSON.parse(await readFile(ruta, 'utf8'));
  const modelo = modeloPreguntas ?? modeloHilos;
  if (typeof carpetaDatos !== 'string' || !carpetaDatos) {
    throw new Error(`${ruta}: falta "carpetaDatos", la carpeta donde se guardan las memorias.`);
  }
  if (typeof modelo !== 'string' || !modelo) {
    throw new Error(`${ruta}: falta "modeloPreguntas", el modelo de Antigravity que propone las preguntas (ver «agy models»).`);
  }
  if (typeof modeloChat !== 'string' || !modeloChat) {
    throw new Error(`${ruta}: falta "modeloChat", el modelo de Antigravity del chat (ver «agy models»).`);
  }
  return { carpetaDatos: resolve(dirname(ruta), carpetaDatos), modeloPreguntas: modelo, modeloChat };
}
