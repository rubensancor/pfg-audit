import { expect, test, vi } from 'vitest';
import { FalloModelo, causaDelFallo, type CausaFallo } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

test('la API dice si Antigravity está disponible, y lo vuelve a comprobar en cada consulta', async () => {
  for (const disponibilidad of [
    { estado: 'no-instalado' },
    { estado: 'sin-sesion', detalle: 'Please sign in to view available models.' },
    { estado: 'error', detalle: 'Error: timed out waiting for available models' },
    { estado: 'listo' },
  ] as const) {
    s.disponibilidad = async () => disponibilidad;

    const res = await fetch(`${s.base}/api/antigravity`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(disponibilidad);
  }
});

const FALLOS: [Error, CausaFallo, RegExp][] = [
  [new FalloModelo('cuota', 'RESOURCE_EXHAUSTED'), 'cuota', /cuota.*espera/i],
  [new FalloModelo('red', 'UNAVAILABLE'), 'red', /conexión/i],
  [new FalloModelo('sesion', 'authentication failed'), 'sesion', /sesión/i],
  [new Error('algo raro'), 'otro', /algo raro/],
];

test.each(FALLOS)('un fallo del modelo (%s) llega al lector con su causa al generar, al conversar y al pedir preguntas', async (fallo, causa, mensaje) => {
  s.proponerPreguntas = async () => {
    throw fallo;
  };
  s.conversar = async () => {
    throw fallo;
  };
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const post = (ruta: string, cuerpo: unknown) =>
    fetch(`${s.base}/api/memorias/${id}${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo) });

  const { generacion } = await vi.waitFor(async () => {
    const r = await s.get(`/api/memorias/${id}/preguntas`);
    if (r.generacion.estado === 'generando') throw new Error('aún generando');
    return r;
  });
  expect(generacion).toEqual({ estado: 'fallida', causa, error: expect.stringMatching(mensaje) });

  const { enviar } = await s.abrirHilo(id);
  for (const res of [await enviar({ mensaje: 'Hola', pagina: 1 }), await post('/preguntas/proponer', { ambito: 'pagina', pagina: 1 })]) {
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ causa, error: expect.stringMatching(mensaje) });
  }
});

// The sesion, 'timed out' and 'otro' texts are what agy 1.5.18 printed, captured by hand; quota and
// lost connection could not be provoked, so those use the gRPC status names agy puts in AGY_ERROR.
test('la causa de un fallo se deduce de lo que dice agy', () => {
  expect(causaDelFallo('error: authentication failed or timed out')).toBe('sesion');
  expect(causaDelFallo('Error: Please sign in to view available models.')).toBe('sesion');
  expect(causaDelFallo('AGY_ERROR: {"short_error":"quota exceeded","status":"RESOURCE_EXHAUSTED"}')).toBe('cuota');
  expect(causaDelFallo('Error: timed out waiting for available models')).toBe('red');
  expect(causaDelFallo('AGY_ERROR: {"short_error":"connection lost","status":"UNAVAILABLE"}')).toBe('red');
  expect(causaDelFallo('failed to construct executor: plan model not specified')).toBe('otro');
});
