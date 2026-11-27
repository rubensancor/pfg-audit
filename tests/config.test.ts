import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { leerConfig } from '../server/config.ts';

test('la carpeta de datos se toma del archivo de configuración, relativa a él', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pfg-audit-config-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ carpetaDatos: 'mis-datos', modeloPreguntas: 'm', modeloChat: 'c' }));

  expect(await leerConfig(join(dir, 'config.json'))).toEqual({ carpetaDatos: join(dir, 'mis-datos'), modeloPreguntas: 'm', modeloChat: 'c' });
});

test('una configuración de la v1, con «modeloHilos», sigue funcionando', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pfg-audit-config-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ carpetaDatos: 'datos', modeloHilos: 'm', modeloChat: 'c' }));

  expect(await leerConfig(join(dir, 'config.json'))).toMatchObject({ modeloPreguntas: 'm' });
});
