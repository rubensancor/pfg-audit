import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import paquete from '../package.json' with { type: 'json' };
import { arrancarOAbrir, carpetaDeLaAplicacion } from '../server/arranque.ts';
import type { Modelo } from '../server/modelo.ts';

// Starting the tool never calls the model.
const modelo = {} as Modelo;
let carpetaDatos = '';
let puerto = 0;
let url = '';
const cerrar: Server[] = [];

beforeEach(async () => {
  carpetaDatos = await mkdtemp(join(tmpdir(), 'pfg-audit-'));
  // A free port: the tool is started on a fixed one.
  const libre = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => libre.once('listening', r));
  puerto = (libre.address() as AddressInfo).port;
  await new Promise((r) => libre.close(r));
  url = `http://127.0.0.1:${puerto}`;
});

afterEach(async () => {
  for (const s of cerrar.splice(0)) s.close();
  await rm(carpetaDatos, { recursive: true, force: true, maxRetries: 3 });
});

test('arrancar la herramienta abre una pestaña y la API da su versión; arrancarla otra vez solo abre otra pestaña', async () => {
  const abiertas: string[] = [];

  const servidor = await arrancarOAbrir({ carpetaDatos, modelo }, puerto, (u) => abiertas.push(u));
  cerrar.push(servidor as Server);
  const otraVez = await arrancarOAbrir({ carpetaDatos, modelo }, puerto, (u) => abiertas.push(u));

  expect(otraVez).toBe('ya-abierta');
  expect(abiertas).toEqual([url, url]);
  expect(await (await fetch(`${url}/api/version`)).json()).toMatchObject({ version: paquete.version });
});

test('con el puerto ocupado por otro programa, lo dice y no abre ninguna pestaña', async () => {
  const otro = createServer((_, res) => res.end('otro programa')).listen(puerto, '127.0.0.1');
  cerrar.push(otro);
  await new Promise((r) => otro.once('listening', r));
  const abiertas: string[] = [];

  expect(await arrancarOAbrir({ carpetaDatos, modelo }, puerto, (u) => abiertas.push(u))).toBe('ocupado');
  expect(abiertas).toEqual([]);
});

test('los datos van en la carpeta de la aplicación del sistema, fuera de Documentos y del Escritorio', () => {
  expect(carpetaDeLaAplicacion('win32', { LOCALAPPDATA: 'C:\\Users\\ana\\AppData\\Local' }, 'C:\\Users\\ana')).toBe(
    join('C:\\Users\\ana\\AppData\\Local', 'PFG Audit'),
  );
  expect(carpetaDeLaAplicacion('darwin', {}, '/Users/ana')).toBe('/Users/ana/Library/Application Support/PFG Audit');
});
