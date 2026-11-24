import { readdir } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();
test('cargar un PDF devuelve la memoria con sus páginas separadas en párrafos', async () => {
  const pdf = await crearPdf([
    [
      ['Primera línea del primer párrafo', 'y su segunda línea.'],
      ['Un segundo párrafo.'],
    ],
    [['Texto de la segunda página.']],
  ]);

  const res = await s.cargar(pdf, 'Memoria de Ana.pdf');

  expect(res.status).toBe(201);
  const memoria = await res.json();
  expect(memoria.nombre).toBe('Memoria de Ana.pdf');
  expect(memoria.paginas).toEqual([
    {
      numero: 1,
      parrafos: ['Primera línea del primer párrafo y su segunda línea.', 'Un segundo párrafo.'],
    },
    { numero: 2, parrafos: ['Texto de la segunda página.'] },
  ]);
});

test('la lista muestra las memorias cargadas y cada una se puede abrir', async () => {
  const primera = await (await s.cargar(await crearPdf([[['Uno.']]]), 'primera.pdf')).json();
  const segunda = await (await s.cargar(await crearPdf([[['Dos.']], [['Tres.']]]), 'segunda.pdf')).json();

  const lista = await (await fetch(`${s.base}/api/memorias`)).json();

  expect(lista.map((m: { nombre: string; numPaginas: number }) => [m.nombre, m.numPaginas]).sort()).toEqual([
    ['primera.pdf', 1],
    ['segunda.pdf', 2],
  ]);
  const abierta = await (await fetch(`${s.base}/api/memorias/${segunda.id}`)).json();
  expect(abierta.paginas).toEqual(segunda.paginas);
  expect(primera.id).not.toBe(segunda.id);
});

test('el servidor sirve el PDF de una memoria tal como se cargó', async () => {
  const pdf = await crearPdf([[['Contenido.']]]);
  const { id } = await (await s.cargar(pdf)).json();

  const res = await fetch(`${s.base}/api/memorias/${id}/pdf`);

  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('application/pdf');
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(pdf);
});

test('una memoria que no existe da 404', async () => {
  for (const id of ['00000000-0000-0000-0000-000000000000', '..%2F..%2Fetc']) {
    expect((await fetch(`${s.base}/api/memorias/${id}`)).status).toBe(404);
    expect((await fetch(`${s.base}/api/memorias/${id}/pdf`)).status).toBe(404);
  }
});

test('un archivo que no es PDF se rechaza y no aparece en la lista', async () => {
  const res = await s.cargar(new TextEncoder().encode('no soy un pdf'), 'notas.txt');

  expect(res.status).toBe(400);
  expect((await res.json()).error).toMatch(/PDF/);
  expect(await (await fetch(`${s.base}/api/memorias`)).json()).toEqual([]);
});

test('una memoria sin texto en ninguna página se rechaza con un motivo y no se guarda', async () => {
  const res = await s.cargar(await crearPdf([[], []]), 'escaneada.pdf');

  expect(res.status).toBe(422);
  expect((await res.json()).error).toMatch(/ninguna página tiene texto/i);
  expect(await (await fetch(`${s.base}/api/memorias`)).json()).toEqual([]);
});

test('una memoria con algunas páginas sin texto se carga y dice cuáles son', async () => {
  const pdf = await crearPdf([[['Introducción.']], [], [['Resultados.']], []]);

  const memoria = await (await s.cargar(pdf)).json();

  expect(memoria.paginasSinTexto).toEqual([2, 4]);
  expect((await (await fetch(`${s.base}/api/memorias/${memoria.id}`)).json()).paginasSinTexto).toEqual([2, 4]);
});

test('borrar una memoria la quita de la lista y no deja nada de ella', async () => {
  const { id } = await (await s.cargar(await crearPdf([[['Datos del estudiante.']]]))).json();

  expect((await fetch(`${s.base}/api/memorias/${id}`, { method: 'DELETE' })).status).toBe(204);

  expect(await (await fetch(`${s.base}/api/memorias`)).json()).toEqual([]);
  expect((await fetch(`${s.base}/api/memorias/${id}`)).status).toBe(404);
  expect((await fetch(`${s.base}/api/memorias/${id}/pdf`)).status).toBe(404);
  expect((await fetch(`${s.base}/api/memorias/${id}`, { method: 'DELETE' })).status).toBe(404);
  // Student data protection: nothing generated from the memoria may stay on disk.
  expect(await readdir(s.carpetaDatos)).toEqual([]);
});
