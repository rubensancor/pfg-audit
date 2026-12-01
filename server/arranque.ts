import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { arrancar, type Opciones } from './app.ts';

// Outside Documents and the Desktop, so memorias (personal data) do not end up synced to a personal cloud.
export function carpetaDeLaAplicacion(plataforma = process.platform, env = process.env, inicio = homedir()): string {
  if (plataforma === 'win32') return join(env.LOCALAPPDATA ?? join(inicio, 'AppData', 'Local'), 'PFG Audit');
  return join(inicio, 'Library', 'Application Support', 'PFG Audit');
}

// Starts the tool on puerto and opens a tab on it. If the tool already answers there, only opens another tab;
// if another program holds the port, says so with 'ocupado'.
export function arrancarOAbrir(
  opciones: Opciones,
  puerto: number,
  abrir: (url: string) => void,
): Promise<ReturnType<typeof arrancar> | 'ya-abierta' | 'ocupado'> {
  const url = `http://127.0.0.1:${puerto}`;
  const servidor = arrancar(opciones, puerto);
  return new Promise((resolve, reject) => {
    servidor.once('listening', () => {
      abrir(url);
      resolve(servidor);
    });
    servidor.once('error', async (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EADDRINUSE') return reject(e);
      if (!(await esLaHerramienta(url))) return resolve('ocupado');
      abrir(url);
      resolve('ya-abierta');
    });
  });
}

async function esLaHerramienta(url: string) {
  try {
    const res = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(2000) });
    return typeof (await res.json()).version === 'string';
  } catch {
    return false;
  }
}

// Opens url, or a file, with the system's default program, without a console window on Windows.
export function abrirEnElNavegador(url: string) {
  const [orden, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['/usr/bin/open', url];
  spawn(orden, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', console.error).unref();
}
