import { expect, test } from 'vitest';
import { CANDIDATAS, ID_EJEMPLO, conMemoriaDeEjemplo } from '../server/ejemplo.ts';
import { aceptarPropuestos, type Pregunta } from '../server/preguntas.ts';
import type { Anotacion } from '../server/anotaciones.ts';
import type { Pagina } from '../server/extraccion.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba({ ejemplo: true });

// The real model, for the tests: records every call and, like agy without a session, fails.
function modeloReal() {
  const llamadas: string[] = [];
  const falla = (nombre: string) => async () => {
    llamadas.push(nombre);
    throw new Error('Antigravity no tiene la sesión iniciada.');
  };
  s.proponerPreguntas = falla('proponerPreguntas');
  s.conversar = falla('conversar');
  s.redactarBorrador = falla('redactarBorrador');
  s.disponibilidad = async () => ({ estado: 'no-instalado' });
  return llamadas;
}

const ruta = `/api/memorias/${ID_EJEMPLO}`;

test('la primera vez sale en el inicio con sus preguntas propuestas, la del guion, la anotación y el hilo', async () => {
  const lista = await s.get('/api/memorias');
  expect(lista).toMatchObject([{ id: ID_EJEMPLO, nombre: 'Memoria de ejemplo.pdf', numPaginas: 12, enGuion: 1 }]);

  const { paginas }: { paginas: Pagina[] } = await s.get(ruta);
  const { preguntas }: { preguntas: Pregunta[] } = await s.get(`${ruta}/preguntas`);
  const { anotaciones }: { anotaciones: Anotacion[] } = await s.get(`${ruta}/anotaciones`);
  expect(preguntas.filter((p) => p.estado === 'propuesta').length).toBeGreaterThanOrEqual(3);
  expect(preguntas.filter((p) => p.estado === 'guion')).toHaveLength(1);
  expect(anotaciones).toHaveLength(1);
  // Each cita is still in the PDF as it is now.
  const texto = (pagina: number) => paginas.find((p) => p.numero === pagina)!.parrafos.join(' ');
  for (const { pagina, cita } of [...preguntas, ...anotaciones]) expect(texto(pagina)).toContain(cita);

  const { hilos } = await s.get(`${ruta}/hilos`);
  expect(hilos).toHaveLength(1);
  expect((await s.get(`${ruta}/hilos/${hilos[0].id}`)).mensajes.length).toBeGreaterThan(1);
  const { entradas } = await s.get(`${ruta}/guion`);
  expect(entradas).toHaveLength(2);
});

test('todo lo que propone el modelo grabado está en la memoria de ejemplo', async () => {
  const { paginas } = await s.get(ruta);
  for (const c of CANDIDATAS) expect(aceptarPropuestos([c], paginas), c.cita).toHaveLength(1);
});

test('pedir preguntas, el chat y el borrador sobre la memoria de ejemplo responden con el modelo grabado, sin Antigravity', async () => {
  const llamadas = modeloReal();
  expect(await s.get('/api/antigravity')).toEqual({ estado: 'no-instalado' });
  const { ruta: rutaHilo, enviar } = await s.abrirHilo(ID_EJEMPLO);

  const respuesta = await enviar({ mensaje: '¿Qué dice sobre el recuento?', pagina: 7 });
  expect(respuesta.status).toBe(201);
  expect((await respuesta.json()).partes).toContainEqual({ pagina: 7, existe: true });

  const pedidas = await (await enviar({ mensaje: 'Dame preguntas sobre esta página', pagina: 9 })).json();
  expect(pedidas.preguntas.map((p: Pregunta) => p.motivo)).toContain('limite');
  // A page without preguntas of its own gets one too.
  const otras = await (await enviar({ mensaje: 'Dame preguntas sobre esta página', pagina: 2 })).json();
  expect(otras.preguntas).toHaveLength(1);
  expect((await s.get(rutaHilo)).mensajes).toHaveLength(6);

  const { preguntas }: { preguntas: Pregunta[] } = await s.get(`${ruta}/preguntas`);
  for (const p of [preguntas[0], otras.preguntas[0]]) {
    const borrador = await fetch(`${s.base}${ruta}/preguntas/${p.id}/borrador`, { method: 'POST' });
    expect(borrador.status).toBe(200);
    expect((await borrador.json()).formulacion).toBeTruthy();
  }

  expect(llamadas).toEqual([]);
});

test('las otras memorias siguen llamando al modelo real', async () => {
  const llamadas = modeloReal();
  const { id } = await (await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']]]))).json();
  const { enviar } = await s.abrirHilo(id);

  expect((await enviar({ mensaje: '¿Qué elige?', pagina: 1 })).status).toBe(502);
  s.conversar = async () => ({ respuesta: '[preguntas p. 1]', conversacion: 'c' });
  await enviar({ mensaje: 'Dame preguntas', pagina: 1 });
  const propia = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
      method: 'POST',
      body: JSON.stringify({ ambito: 'pagina', pagina: 1, motivo: 'decision', formulacion: '¿Por qué?' }),
    })
  ).json();
  expect((await fetch(`${s.base}/api/memorias/${id}/preguntas/${propia.id}/borrador`, { method: 'POST' })).status).toBe(502);

  expect(llamadas).toEqual(['conversar', 'proponerPreguntas', 'redactarBorrador']);
});

test('se borra como cualquier otra memoria y no vuelve al reiniciar', async () => {
  expect((await fetch(`${s.base}${ruta}`, { method: 'DELETE' })).status).toBe(204);

  await conMemoriaDeEjemplo({ carpetaDatos: s.carpetaDatos, modelo: modeloRealSinUso() });

  expect(await s.get('/api/memorias')).toEqual([]);
});

test('repetir el recorrido devuelve la memoria de ejemplo a como venía, también si se había borrado', async () => {
  const como = async () => ({
    preguntas: (await s.get(`${ruta}/preguntas`)).preguntas,
    anotaciones: (await s.get(`${ruta}/anotaciones`)).anotaciones,
    hilos: await Promise.all((await s.get(`${ruta}/hilos`)).hilos.map((h: { id: string }) => s.get(`${ruta}/hilos/${h.id}`))),
    guion: await s.get(`${ruta}/guion`),
  });
  const venia = await como();
  const repetir = () => fetch(`${s.base}/api/memoria-de-ejemplo`, { method: 'POST' });

  // The docente works on it: takes a propuesta to the guion, deletes the anotación, opens a hilo.
  const propuesta = venia.preguntas.find((p: Pregunta) => p.estado === 'propuesta');
  await fetch(`${s.base}${ruta}/preguntas/${propuesta.id}`, { method: 'PATCH', body: JSON.stringify({ estado: 'guion' }) });
  await fetch(`${s.base}${ruta}/anotaciones/${venia.anotaciones[0].id}`, { method: 'DELETE' });
  await s.abrirHilo(ID_EJEMPLO);
  expect(await como()).not.toEqual(venia);

  const res = await repetir();
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ id: ID_EJEMPLO });
  expect(await como()).toEqual(venia);

  expect((await fetch(`${s.base}${ruta}`, { method: 'DELETE' })).status).toBe(204);
  expect((await repetir()).status).toBe(201);
  expect(await s.get('/api/memorias')).toMatchObject([{ id: ID_EJEMPLO, enGuion: 1 }]);
  expect(await como()).toEqual(venia);
});

function modeloRealSinUso() {
  const nunca = () => Promise.reject(new Error('no se usa'));
  return { proponerPreguntas: nunca, conversar: nunca, redactarBorrador: nunca, disponibilidad: nunca, instalar: () => {}, iniciarSesion: nunca, versionAgy: nunca };
}
