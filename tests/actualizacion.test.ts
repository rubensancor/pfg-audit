import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { sustituir } from '../server/actualizacion.ts';
import type { RespuestaChat } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

describe('el botón «Actualizar» en el servidor', () => {
  const actualizar = vi.fn(async (_: string) => {});
  const s = servidorDePrueba({ actualizar });
  beforeEach(() => actualizar.mockClear());
  const pedir = (cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
    fetch(`${s.base}/api/actualizar`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo) });

  test('pone la versión pedida', async () => {
    expect(await s.get('/api/version')).toMatchObject({ actualizable: true, ocupado: false });

    const res = await pedir({ version: '0.2.0' });

    expect(res.status).toBe(204);
    expect(actualizar).toHaveBeenCalledWith('0.2.0');
  });

  test('con el agente respondiendo, no actualiza', async () => {
    let terminar = (_: RespuestaChat) => {};
    s.conversar = () => new Promise((r) => (terminar = r));
    const { id } = await (await s.cargar(await crearPdf([[['Texto.']]]))).json();
    const { enviar } = await s.abrirHilo(id);
    const respuesta = enviar({ mensaje: 'Hola', pagina: 1 });
    await vi.waitFor(async () => expect(await s.get('/api/version')).toMatchObject({ ocupado: true }));

    const res = await pedir({ version: '0.2.0' });

    expect(res.status).toBe(409);
    expect(actualizar).not.toHaveBeenCalled();
    terminar({ respuesta: 'Ya.', conversacion: 'c' });
    await respuesta;
    expect(await s.get('/api/version')).toMatchObject({ ocupado: false });
  });

  test('no actualiza a una versión que no es x.y.z, que iría en la dirección de descarga', async () => {
    for (const version of ['../../otra', '0.2', 'v0.2.0', 2]) expect((await pedir({ version })).status).toBe(400);
    expect(actualizar).not.toHaveBeenCalled();
  });

  test('otra página web abierta en el navegador no puede pedirlo', async () => {
    const res = await pedir({ version: '0.2.0' }, { Origin: 'https://otra.example' });

    expect(res.status).toBe(403);
    expect(actualizar).not.toHaveBeenCalled();
  });
});

describe('sin ejecutable (en desarrollo)', () => {
  const s = servidorDePrueba();

  test('no se actualiza', async () => {
    expect(await s.get('/api/version')).toMatchObject({ actualizable: false });
    const res = await fetch(`${s.base}/api/actualizar`, { method: 'POST', body: JSON.stringify({ version: '0.2.0' }) });
    expect(res.status).toBe(404);
  });
});

describe('sustituir el ejecutable', () => {
  let carpeta = '';
  let ejecutable = '';
  beforeEach(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-'));
    ejecutable = join(carpeta, 'pfg-audit');
    await writeFile(ejecutable, 'viejo', { mode: 0o755 });
  });
  afterEach(() => rm(carpeta, { recursive: true, force: true }));

  test('en Mac, el nuevo queda en su sitio y se puede ejecutar', async () => {
    await sustituir(ejecutable, new TextEncoder().encode('nuevo'), 'darwin');

    expect(await readFile(ejecutable, 'utf8')).toBe('nuevo');
    expect((await stat(ejecutable)).mode & 0o111).toBeTruthy();
    expect(await readdir(carpeta)).toEqual(['pfg-audit']);
  });

  test('en Windows, el que está en marcha pasa a .viejo, también si ya había uno, y el nuevo ocupa su nombre', async () => {
    await writeFile(`${ejecutable}.viejo`, 'de la vez anterior');

    await sustituir(ejecutable, new TextEncoder().encode('nuevo'), 'win32');

    expect(await readFile(ejecutable, 'utf8')).toBe('nuevo');
    expect(await readFile(`${ejecutable}.viejo`, 'utf8')).toBe('viejo');
    expect((await readdir(carpeta)).sort()).toEqual(['pfg-audit', 'pfg-audit.viejo']);
  });
});
