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

test('sin «modeloPreguntas» la configuración no se acepta, aunque traiga el «modeloHilos» de la v1', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pfg-audit-config-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ carpetaDatos: 'datos', modeloHilos: 'm', modeloChat: 'c' }));

  await expect(leerConfig(join(dir, 'config.json'))).rejects.toThrow(/modeloPreguntas/);
});
