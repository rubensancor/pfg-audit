import { expect, test } from 'vitest';
import { informe } from '../server/informe.ts';
import { FalloModelo } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

test('el informe de un fallo no lleva el nombre de la memoria, su texto ni rutas por GitHub; el correo y el texto llevan el error completo de agy', async () => {
  const nombre = 'PFG de Lucía Etxeberria Goikoetxea.pdf';
  const { id } = await (await s.cargar(await crearPdf([[['El riego se programa con sensores de humedad.']]]), nombre)).json();
  const ruta = `${s.carpetaDatos}/${id}`;
  s.conversar = async () => {
    throw new FalloModelo('cuota', `RESOURCE_EXHAUSTED leyendo ${ruta}/memoria.txt (${nombre}): El riego se programa con sensores de humedad.`);
  };
  s.disponibilidad = async () => ({ estado: 'listo' });
  const { enviar } = await s.abrirHilo(id);

  const res = await enviar({ mensaje: '¿Qué sensores usa?', pagina: 1 });
  expect(res.status).toBe(502);
  const { causa, detalle } = await res.json();
  const { github, correo, texto } = informe(await s.get('/api/entorno'), { causa, paso: 'chat', error: detalle });

  const publico = decodeURIComponent(github);
  expect(github).toMatch(/^https:\/\/github\.com\/rubensancor\/pfg-audit\/issues\/new\?template=problema\.yml&/);
  expect(publico).toContain('causa=cuota');
  expect(publico).toContain('paso=chat');
  expect(publico).toContain('antigravity=listo');
  expect(publico).toMatch(/version=\d+\.\d+\.\d+/);
  for (const privado of ['Lucía', 'Etxeberria', 'riego', 'sensores', s.carpetaDatos, id]) expect(publico).not.toContain(privado);

  expect(correo).toMatch(/^mailto:/);
  for (const completo of [decodeURIComponent(correo), texto]) {
    expect(completo).toContain(`RESOURCE_EXHAUSTED leyendo ${ruta}/memoria.txt`);
    expect(completo).toContain('Causa del fallo: cuota');
    expect(completo).toContain('Paso: chat');
  }
});

test('si fallan las preguntas pedidas en el chat, la respuesta lleva el fallo para informar de él, y se guarda con ella', async () => {
  const { id } = await (await s.cargar(await crearPdf([[['Texto.']]]))).json();
  s.conversar = async () => ({ respuesta: '[preguntas p. 1]', conversacion: 'c' });
  s.proponerPreguntas = async () => {
    throw new FalloModelo('red', 'AGY_ERROR: {"status":"UNAVAILABLE"}');
  };
  const { ruta, enviar } = await s.abrirHilo(id);

  const respuesta = await (await enviar({ mensaje: 'Dame preguntas', pagina: 1 })).json();

  const fallo = { causa: 'red', detalle: 'AGY_ERROR: {"status":"UNAVAILABLE"}' };
  expect(respuesta.fallo).toEqual(fallo);
  expect((await s.get(ruta)).mensajes.at(-1).fallo).toEqual(fallo);
});
