import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { crearApagado } from '../server/apagado.ts';
import { arrancar } from '../server/app.ts';
import type { Modelo, RespuestaChat } from '../server/modelo.ts';

const MINUTO = 60_000;
let salir = vi.fn();

beforeEach(() => {
  salir = vi.fn();
});
afterEach(() => vi.useRealTimers());

test('cada pestaña da su latido a la API', async () => {
  const carpetaDatos = await mkdtemp(join(tmpdir(), 'pfg-audit-'));
  const latido = vi.fn();
  const servidor = arrancar({ carpetaDatos, modelo: {} as Modelo, latido }, 0);
  await new Promise((r) => servidor.once('listening', r));

  const res = await fetch(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/latido`, { method: 'POST' });

  expect(res.status).toBe(204);
  expect(latido).toHaveBeenCalledOnce();
  servidor.close();
  await rm(carpetaDatos, { recursive: true, force: true });
});

test('sin latidos durante el plazo, la herramienta sale; cada latido le da otro plazo', () => {
  vi.useFakeTimers();
  const { latido } = crearApagado({} as Modelo, salir);

  vi.advanceTimersByTime(4 * MINUTO);
  latido();
  vi.advanceTimersByTime(4 * MINUTO);
  expect(salir).not.toHaveBeenCalled();

  vi.advanceTimersByTime(MINUTO);
  expect(salir).toHaveBeenCalledOnce();
});

test('con una llamada al modelo en curso, no sale hasta que la llamada termina', async () => {
  vi.useFakeTimers();
  let terminar = (_: RespuestaChat) => {};
  const { modelo } = crearApagado({ conversar: () => new Promise((r) => (terminar = r)) } as Partial<Modelo> as Modelo, salir);

  const llamada = modelo.conversar({} as never);
  vi.advanceTimersByTime(20 * MINUTO);
  expect(salir).not.toHaveBeenCalled();

  terminar({ respuesta: 'r', conversacion: 'c' });
  expect(await llamada).toEqual({ respuesta: 'r', conversacion: 'c' });
  vi.advanceTimersByTime(5 * MINUTO);
  expect(salir).toHaveBeenCalledOnce();
});
