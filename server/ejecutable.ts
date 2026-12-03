// The published executable (npm run ejecutables): the published config, with its fixed models, and the data in the
// system's app folder. npm start and npm run dev still use server/index.ts.
import { spawn } from 'node:child_process';
import { rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error pdfjs-dist ships no types for its worker.
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import config from '../config.json' with { type: 'json' };
import { crearActualizador } from './actualizacion.ts';
import { crearApagado } from './apagado.ts';
import { abrirEnElNavegador, arrancarOAbrir, carpetaDeLaAplicacion } from './arranque.ts';
import { conMemoriaDeEjemplo } from './ejemplo.ts';
import { crearModeloAgy } from './modelo.ts';

// pdf.js imports its worker by a path outside the executable unless it finds this one.
Object.assign(globalThis, { pdfjsWorker });

// PFG_AUDIT_DATOS: a temporary folder for tests, which never use the machine's app folder.
const carpetaDatos = process.env.PFG_AUDIT_DATOS ?? carpetaDeLaAplicacion();
const puerto = 5180;
// Started by an update: the tab is already open and reloads itself when this one answers.
const reiniciado = process.env.PFG_AUDIT_REINICIADO === '1';
let servidor: Server | undefined;
let llamadasEnCurso = () => 0;
// What Windows left after the last update (sustituir); while the old one still runs it can't go, and the next start retries.
await rm(`${process.execPath}.viejo`, { force: true }).catch(() => {});
try {
  const opciones = await conMemoriaDeEjemplo({ carpetaDatos, modelo: crearModeloAgy(config) });
  // Only the executable shuts down on its own, when the docente closes the last tab.
  const { latido, modelo, enCurso } = crearApagado(opciones.modelo, () => process.exit(0));
  llamadasEnCurso = enCurso;
  const resultado = await arrancarOAbrir(
    // The built reader, embedded with --asset next to the entry.
    { ...opciones, modelo, latido, actualizar: crearActualizador(reiniciar), interfaz: fileURLToPath(new URL('dist', import.meta.url)) },
    puerto,
    reiniciado ? () => {} : abrirEnElNavegador,
  );
  if (resultado === 'ya-abierta') process.exit(0);
  // serve() without options gives an HTTP server.
  if (typeof resultado !== 'string') servidor = resultado as Server;
  if (resultado === 'ocupado') {
    await avisar(
      `PFG Audit no puede arrancar: el puerto ${puerto} de este equipo lo usa otro programa o el sistema lo tiene reservado. ` +
        'Cierra ese programa, o reinicia el equipo, y vuelve a abrir PFG Audit.',
    );
  }
} catch (e) {
  await avisar(
    `PFG Audit no puede arrancar por un error: ${e instanceof Error ? e.message : e}. ` +
      'Vuelve a abrir PFG Audit y, si sigue pasando, envía este mensaje al responsable.',
  );
}

// The new executable, once this one has let go of the port: else it would find the tool there and only open a tab.
// A call to the model that started during the download ends first.
function reiniciar() {
  if (llamadasEnCurso() > 0) return void setTimeout(reiniciar, 1000);
  servidor?.close(() => {
    const env = { ...process.env, PFG_AUDIT_REINICIADO: '1' };
    spawn(process.execPath, [], { detached: true, stdio: 'ignore', windowsHide: true, env }).unref();
    process.exit(0);
  });
  servidor?.closeAllConnections();
}

// No console to say it in (Windows hides it, the Mac app has none): say it in the browser, and stop.
async function avisar(texto: string): Promise<never> {
  const aviso = join(tmpdir(), 'pfg-audit-no-arranca.html');
  const escapado = texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  await writeFile(aviso, `<!doctype html><meta charset="utf-8"><title>PFG Audit no puede arrancar</title><p>${escapado}</p>`);
  abrirEnElNavegador(aviso);
  process.exit(1);
}
