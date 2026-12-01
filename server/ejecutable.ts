// The published executable (npm run ejecutables): the published config, with its fixed models, and the data in the
// system's app folder. npm start and npm run dev still use server/index.ts.
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error pdfjs-dist ships no types for its worker.
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import config from '../config.json' with { type: 'json' };
import { abrirEnElNavegador, arrancarOAbrir, carpetaDeLaAplicacion } from './arranque.ts';
import { conMemoriaDeEjemplo } from './ejemplo.ts';
import { crearModeloAgy } from './modelo.ts';

// pdf.js imports its worker by a path outside the executable unless it finds this one.
Object.assign(globalThis, { pdfjsWorker });

// PFG_AUDIT_DATOS: a temporary folder for tests, which never use the machine's app folder.
const carpetaDatos = process.env.PFG_AUDIT_DATOS ?? carpetaDeLaAplicacion();
const puerto = 5180;
const resultado = await arrancarOAbrir(
  // The built reader, embedded with --asset next to the entry.
  {
    ...(await conMemoriaDeEjemplo({ carpetaDatos, modelo: crearModeloAgy(config) })),
    interfaz: fileURLToPath(new URL('dist', import.meta.url)),
  },
  puerto,
  abrirEnElNavegador,
);

if (resultado === 'ya-abierta') process.exit(0);
if (resultado === 'ocupado') {
  // No console to say it in (Windows hides it, the Mac app has none): say it in the browser.
  const aviso = join(tmpdir(), 'pfg-audit-puerto-ocupado.html');
  await writeFile(
    aviso,
    '<!doctype html><meta charset="utf-8"><title>PFG Audit no puede arrancar</title>' +
      `<p>PFG Audit no puede arrancar: el puerto ${puerto} de este equipo lo usa otro programa o el sistema lo tiene reservado. ` +
      'Cierra ese programa, o reinicia el equipo, y vuelve a abrir PFG Audit.</p>',
  );
  abrirEnElNavegador(aviso);
  process.exit(1);
}
