// The update button (spec #51): downloads the executable of a version for this system and puts it in place of the
// running one. Only the executable updates; restarting is up to it.
import { rename, rm, writeFile } from 'node:fs/promises';
import { REPOSITORIO } from './informe.ts';

// PFG_AUDIT_DESCARGAS: another address with the same layout, to try the update by hand.
const DESCARGAS = process.env.PFG_AUDIT_DESCARGAS ?? `${REPOSITORIO}/releases/download`;

// The fixed names of each version's files in GitHub Releases (see instalar.sh).
export function nombreDelEjecutable(plataforma = process.platform, arquitectura = process.arch) {
  return plataforma === 'win32' ? 'pfg-audit-windows-x64.exe' : `pfg-audit-mac-${arquitectura === 'arm64' ? 'arm64' : 'x64'}`;
}

// Puts datos in place of ejecutable, which never stays half written: the new one is whole before it takes its name.
// Windows doesn't let a running executable be overwritten, but does let it be renamed: the old one goes to .viejo,
// which the next start deletes.
export async function sustituir(ejecutable: string, datos: Uint8Array, plataforma = process.platform) {
  const nuevo = `${ejecutable}.nuevo`;
  const viejo = `${ejecutable}.viejo`;
  await writeFile(nuevo, datos, { mode: 0o755 });
  if (plataforma !== 'win32') return rename(nuevo, ejecutable);
  await rm(viejo, { force: true });
  await rename(ejecutable, viejo);
  try {
    await rename(nuevo, ejecutable);
  } catch (e) {
    await rename(viejo, ejecutable);
    throw e;
  }
}

// What the tool's actualizar does: download, replace and, once the tab has its answer, reiniciar.
export function crearActualizador(reiniciar: () => void, ejecutable = process.execPath) {
  return async (version: string) => {
    const res = await fetch(`${DESCARGAS}/v${version}/${nombreDelEjecutable()}`).catch(() => {
      throw new Error('no hay conexión con GitHub.');
    });
    if (!res.ok) throw new Error(`GitHub no da la versión ${version} (${res.status}).`);
    await sustituir(ejecutable, new Uint8Array(await res.arrayBuffer()));
    setTimeout(reiniciar, 500);
  };
}
