import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { FalloModelo, causaDelFallo, crearModeloAgy, enPartes, type CausaFallo, type Sistema } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

test('la API dice si Antigravity está disponible, y lo vuelve a comprobar en cada consulta', async () => {
  for (const disponibilidad of [
    { estado: 'no-instalado' },
    { estado: 'instalando' },
    { estado: 'sin-sesion', detalle: 'Please sign in to view available models.' },
    { estado: 'sin-licencia' },
    { estado: 'sin-modelo', detalle: 'gemini-chat' },
    { estado: 'error', detalle: 'Error: timed out waiting for available models' },
    { estado: 'listo' },
  ] as const) {
    s.disponibilidad = async () => disponibilidad;

    const res = await fetch(`${s.base}/api/antigravity`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(disponibilidad);
  }
});

test('la API instala Antigravity y responde con la disponibilidad de después', async () => {
  let instalando = false;
  s.instalar = () => (instalando = true);
  s.disponibilidad = async () => ({ estado: instalando ? 'instalando' : 'no-instalado' });

  const res = await fetch(`${s.base}/api/antigravity/instalar`, { method: 'POST' });

  expect(await res.json()).toEqual({ estado: 'instalando' });
});

test('la API abre el inicio de sesión de Antigravity, y dice por qué si no puede', async () => {
  let abierto = false;
  s.iniciarSesion = async () => void (abierto = true);
  expect((await fetch(`${s.base}/api/antigravity/sesion`, { method: 'POST' })).status).toBe(204);
  expect(abierto).toBe(true);

  s.iniciarSesion = async () => {
    throw new Error('spawn open ENOENT');
  };
  const res = await fetch(`${s.base}/api/antigravity/sesion`, { method: 'POST' });
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: expect.stringMatching(/iniciar sesión.*ENOENT/) });
});

test('otra página web no puede instalar Antigravity ni abrir su inicio de sesión', async () => {
  const instalar = vi.fn();
  const iniciarSesion = vi.fn(async () => {});
  s.instalar = instalar;
  s.iniciarSesion = iniciarSesion;

  for (const ruta of ['instalar', 'sesion']) {
    const res = await fetch(`${s.base}/api/antigravity/${ruta}`, { method: 'POST', headers: { Origin: 'https://otra-web.example' } });
    expect(res.status).toBe(403);
  }
  expect(instalar).not.toHaveBeenCalled();
  expect(iniciarSesion).not.toHaveBeenCalled();
  expect((await fetch(`${s.base}/api/antigravity/sesion`, { method: 'POST', headers: { Origin: s.base } })).status).toBe(204);
});

// crearModeloAgy with doubles of the computer: no test runs the real installer or touches agy's session.
const MODELOS = { modeloPreguntas: 'gemini-preguntas', modeloChat: 'gemini-chat' };
const SIN_SESION = 'Error: Please sign in to view available models.';
const AGY_INSTALADO = '/home/docente/.local/bin/agy';
const noEsta = Object.assign(new Error('spawn agy ENOENT'), { code: 'ENOENT' });

function sistema(cambios: Partial<Sistema>): Sistema {
  return {
    agy: () => 'agy',
    ejecutar: async () => ({ salida: 'gemini-preguntas\ngemini-chat\n', errores: '' }),
    instalarAgy: async () => {},
    abrirTerminal: async () => {},
    ...cambios,
  };
}

test('la disponibilidad da sin-modelo si agy models no trae un modelo configurado, y listo si trae los dos', async () => {
  const con = (salida: string) => crearModeloAgy(MODELOS, sistema({ ejecutar: async () => ({ salida, errores: '' }) })).disponibilidad();

  expect(await con('gemini-preguntas\ngemini-chat-preview\n')).toEqual({ estado: 'sin-modelo', detalle: 'gemini-chat' });
  expect(await con('Modelos:\n  gemini-chat (por defecto)\n  gemini-preguntas\n')).toEqual({ estado: 'listo' });
});

test('la disponibilidad da sin-sesion con el texto de agy sin sesión, error con otro y no-instalado sin agy', async () => {
  const con = (respuesta: Awaited<ReturnType<Sistema['ejecutar']>>) =>
    crearModeloAgy(MODELOS, sistema({ ejecutar: async () => respuesta })).disponibilidad();

  expect(await con({ salida: '', errores: SIN_SESION, error: new Error('Command failed') })).toEqual({ estado: 'sin-sesion' });
  expect(await con({ salida: '', errores: 'Error: timed out waiting for available models', error: new Error('Command failed') })).toEqual({
    estado: 'error',
    detalle: 'Error: timed out waiting for available models',
  });
  expect(await con({ salida: '', errores: '', error: noEsta })).toEqual({ estado: 'no-instalado' });
});

test('sin agy, instalar lo instala una vez en segundo plano y después lo llama por su ruta conocida, que pide la sesión', async () => {
  let instalado = false;
  let acabar = () => {};
  const instalarAgy = vi.fn(() => new Promise<void>((r) => (acabar = () => ((instalado = true), r()))));
  const modelo = crearModeloAgy(
    MODELOS,
    sistema({
      agy: () => (instalado ? AGY_INSTALADO : 'agy'),
      ejecutar: async (comando) =>
        comando === AGY_INSTALADO ? { salida: '', errores: SIN_SESION, error: new Error('Command failed') } : { salida: '', errores: '', error: noEsta },
      instalarAgy,
    }),
  );
  expect(await modelo.disponibilidad()).toEqual({ estado: 'no-instalado' });

  modelo.instalar();
  modelo.instalar();
  expect(await modelo.disponibilidad()).toEqual({ estado: 'instalando' });
  acabar();

  await vi.waitFor(async () => expect(await modelo.disponibilidad()).toEqual({ estado: 'sin-sesion' }));
  expect(instalarAgy).toHaveBeenCalledTimes(1);
});

test('si la instalación falla, la disponibilidad lo dice una vez con su motivo, y después vuelve a no-instalado', async () => {
  const modelo = crearModeloAgy(
    MODELOS,
    sistema({
      ejecutar: async () => ({ salida: '', errores: '', error: noEsta }),
      instalarAgy: async () => {
        throw new Error('curl: (6) Could not resolve host: antigravity.google');
      },
    }),
  );

  modelo.instalar();

  await vi.waitFor(async () =>
    expect(await modelo.disponibilidad()).toEqual({ estado: 'error', detalle: expect.stringMatching(/instalar Antigravity.*Could not resolve host/) }),
  );
  expect(await modelo.disponibilidad()).toEqual({ estado: 'no-instalado' });
});

test('si el instalador acaba sin dejar agy, se dice en vez de instalarlo una y otra vez', async () => {
  const modelo = crearModeloAgy(MODELOS, sistema({ ejecutar: async () => ({ salida: '', errores: '', error: noEsta }) }));

  modelo.instalar();

  await vi.waitFor(async () => expect(await modelo.disponibilidad()).toEqual({ estado: 'error', detalle: expect.stringMatching(/no se encuentra agy/) }));
});

test('iniciar sesión abre un terminal con agy, por su ruta conocida', async () => {
  const abrirTerminal = vi.fn(async () => {});
  await crearModeloAgy(MODELOS, sistema({ agy: () => AGY_INSTALADO, abrirTerminal })).iniciarSesion();

  expect(abrirTerminal).toHaveBeenCalledWith(AGY_INSTALADO);
});

const FALLOS: [Error, CausaFallo, RegExp][] = [
  [new FalloModelo('cuota', 'RESOURCE_EXHAUSTED'), 'cuota', /cuota.*espera/i],
  [new FalloModelo('red', 'UNAVAILABLE'), 'red', /conexión/i],
  [new FalloModelo('sesion', 'authentication failed'), 'sesion', /sesión/i],
  [new Error('algo raro'), 'otro', /algo raro/],
];

test.each(FALLOS)('un fallo del modelo (%s) llega al lector con su causa al conversar, y con su mensaje al pedir preguntas', async (fallo, causa, mensaje) => {
  s.proponerPreguntas = async () => {
    throw fallo;
  };
  s.conversar = async () => {
    throw fallo;
  };
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const { enviar } = await s.abrirHilo(id);
  const res = await enviar({ mensaje: 'Hola', pagina: 1 });
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ causa, error: expect.stringMatching(mensaje), detalle: expect.any(String) });

  // Asked for in the chat, the failure is told in the answer, so the rest of it is kept.
  s.conversar = async () => ({ respuesta: '[preguntas p. 1]', conversacion: 'c' });
  const { partes } = await (await enviar({ mensaje: 'Dame preguntas', pagina: 1 })).json();
  expect(partes.join('')).toMatch(mensaje);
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

// agy keeps 191 580 bytes of each message and drops the rest without failing.
const LIMITE_AGY = 191_580;
const memoriaLarga = Array.from({ length: 200 }, (_, i) => ({ numero: i + 1, parrafos: [`Párrafo ${i + 1}. ${'Diseño, evaluación y conclusión. '.repeat(60)}`] }));

test('un mensaje largo se parte sin perder ni una línea y cada parte cabe en agy; uno corto va tal cual', () => {
  expect(enPartes('Hola\n\n¿Qué tal?')).toEqual(['Hola\n\n¿Qué tal?']);

  const mensaje = memoriaLarga.map((p) => `=== Página ${p.numero} ===\n${p.parrafos[0]}`).join('\n\n');
  const partes = enPartes(mensaje);

  expect(partes.length).toBeGreaterThan(1);
  for (const p of partes) expect(Buffer.byteLength(p)).toBeLessThan(LIMITE_AGY);
  expect(partes.map((p) => p.slice(p.indexOf('\n\n') + 2)).join('\n')).toBe(mensaje);
});

// A stand-in for agy: one result per message, as agy 1.6.4 gives them. responder: the body of (mensaje, i) => result.
async function conAgyFalso(responder: string, probar: (conversar: () => Promise<{ respuesta: string }>) => Promise<void>) {
  const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-falso-'));
  try {
    const agy = join(carpeta, 'agy.cjs');
    await writeFile(
      agy,
      `#!/usr/bin/env node
const responder = (mensaje, i) => { ${responder} };
const lineas = require('node:fs').readFileSync(0, 'utf8').trim().split('\\n');
lineas.forEach((l, i) => {
  const result = responder(JSON.parse(l).message.content, i);
  if (result) console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'c', ...result } }));
});
`,
      { mode: 0o755 },
    );
    const modelo = crearModeloAgy(MODELOS, sistema({ agy: () => agy }));
    await probar(() => modelo.conversar({ paginas: memoriaLarga, carpeta, mensaje: '¿Puntos débiles?', pagina: 1 }));
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

test('con una memoria larga, la respuesta es la de la última parte, que lleva la última página y la pregunta del docente', () =>
  conAgyFalso(
    `return { status: 'SUCCESS', response: mensaje.includes('=== Página 200 ===') && mensaje.includes('¿Puntos débiles?') ? 'Respuesta ' + i : 'OK' };`,
    async (conversar) => expect((await conversar()).respuesta).toMatch(/^Respuesta [1-9]/),
  ));

test('si una parte falla, o agy se para antes de la última, es un fallo y no se da por respuesta un «OK»', async () => {
  await conAgyFalso(`return i ? { status: 'SUCCESS', response: 'Sí.' } : { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' };`, async (conversar) =>
    expect(conversar()).rejects.toMatchObject({ causa: 'cuota' }),
  );
  await conAgyFalso(`return i ? undefined : { status: 'SUCCESS', response: 'OK' };`, async (conversar) =>
    expect(conversar()).rejects.toBeInstanceOf(FalloModelo),
  );
});
