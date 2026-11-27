import { expect, test } from 'vitest';
import { localizarCita } from '../server/preguntas.ts';

// pdf.js text items of a page: a word split across items, a hyphenated line break and a ligature.
const items = [
  { str: 'Los resultados con el al', hasEOL: false },
  { str: 'go-', hasEOL: true },
  { str: 'ritmo propuesto mejoran la ﬁabilidad del machine-', hasEOL: true },
  { str: 'learning.', hasEOL: true },
];

test('una cita se localiza en los items de texto de pdf.js', () => {
  expect(localizarCita('resultados con', items)).toEqual([{ item: 0, desde: 4, hasta: 18 }]);
});

test('una cita que cruza un guion de fin de línea abarca los dos items', () => {
  expect(localizarCita('el algoritmo propuesto', items)).toEqual([
    { item: 0, desde: 19, hasta: 24 },
    { item: 1, desde: 0, hasta: 3 },
    { item: 2, desde: 0, hasta: 15 },
  ]);
});

test('una cita con ligaduras, espacios distintos o una palabra compuesta partida también se localiza', () => {
  expect(localizarCita('mejoran   la fiabilidad', items)).toEqual([{ item: 2, desde: 16, hasta: 36 }]);
  expect(localizarCita('del machine-learning.', items)).toEqual([
    { item: 2, desde: 37, hasta: 49 },
    { item: 3, desde: 0, hasta: 9 },
  ]);
});

test('una cita que no está en la página no se localiza', () => {
  expect(localizarCita('redes neuronales', items)).toEqual([]);
  expect(localizarCita('   ', items)).toEqual([]);
});
