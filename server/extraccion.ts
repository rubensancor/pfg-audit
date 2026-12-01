import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';

export type Pagina = { numero: number; parrafos: string[] };

type Linea = { y: number; alto: number; texto: string };

// The executable (Bun) embeds the folder with --asset next to its entry, whose URL every module has there.
// pdf.js wants it to end in '/', and Windows paths end in '\': Windows reads '/' too.
const fuentesEstandar = fileURLToPath(
  new URL('Bun' in globalThis ? './standard_fonts/' : '../node_modules/pdfjs-dist/standard_fonts/', import.meta.url),
).replaceAll('\\', '/');

// Pages without text are usually full-page figures or tables the tool cannot read.
export type Extraccion = { paginas: Pagina[]; paginasSinTexto: number[] };

// No OCR: a memoria with no text at all (a scan) cannot be read, so it is rejected.
export class MemoriaSinTexto extends Error {
  constructor() {
    super(
      'Ninguna página tiene texto: parece una memoria escaneada. La herramienta solo lee el texto del PDF y no hace OCR, así que necesita la versión del PDF con texto.',
    );
  }
}

export async function extraer(pdf: Uint8Array): Promise<Extraccion> {
  const paginas = await extraerPaginas(pdf);
  const paginasSinTexto = paginas.filter((p) => p.parrafos.length === 0).map((p) => p.numero);
  if (paginasSinTexto.length === paginas.length) throw new MemoriaSinTexto();
  return { paginas, paginasSinTexto };
}

async function extraerPaginas(pdf: Uint8Array): Promise<Pagina[]> {
  // pdf.js takes ownership of the buffer it is given, so pass a copy.
  const tarea = getDocument({ data: pdf.slice(), standardFontDataUrl: fuentesEstandar });
  try {
    const doc = await tarea.promise;
    const paginas: Pagina[] = [];
    for (let numero = 1; numero <= doc.numPages; numero++) {
      const contenido = await (await doc.getPage(numero)).getTextContent();
      paginas.push({ numero, parrafos: parrafos(lineas(contenido.items as TextItem[])) });
    }
    return paginas;
  } finally {
    await tarea.destroy();
  }
}

function lineas(items: TextItem[]): Linea[] {
  const resultado: Linea[] = [];
  let actual: Linea | undefined;
  for (const item of items) {
    if (item.str === undefined) continue; // marked-content items carry no text
    actual ??= { y: item.transform[5], alto: item.height, texto: '' };
    actual.texto += item.str;
    actual.alto = Math.max(actual.alto, item.height);
    if (item.hasEOL) {
      resultado.push(actual);
      actual = undefined;
    }
  }
  if (actual) resultado.push(actual);
  return resultado
    .map((l) => ({ ...l, texto: l.texto.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.texto);
}

// A paragraph ends where the gap to the next line is clearly larger than the page's line gap,
// or where the text jumps back up (a new column).
// shortcut: paragraphs marked only by indentation, with no extra space, stay merged; revisit if real memorias need it.
function parrafos(lineas: Linea[]): string[] {
  const huecos = lineas.slice(1).map((l, i) => lineas[i].y - l.y);
  // Ignore tiny gaps (sub/superscripts) when measuring the normal line gap.
  const interlineado = Math.min(...huecos.filter((h, i) => h >= 0.5 * lineas[i].alto));
  const resultado: string[][] = [];
  lineas.forEach((linea, i) => {
    const anterior = lineas[i - 1];
    const hueco = anterior && anterior.y - linea.y;
    const salto = anterior && (hueco < 0 || hueco > 1.3 * interlineado);
    if (!anterior || salto) resultado.push([]);
    resultado.at(-1)!.push(linea.texto);
  });
  return resultado.map((p) => p.join(' '));
}
