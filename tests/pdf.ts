import { PDFDocument, PDFHexString, PDFName, PDFNull, StandardFonts, type PDFRef } from 'pdf-lib';

// A bookmark of the PDF's outline: its title and the page (from 1) it leads to.
export type Marcador = { titulo: string; pagina: number };

// Each page is a list of paragraphs; each paragraph is a list of lines.
export async function crearPdf(paginas: string[][][], marcadores: Marcador[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  for (const parrafos of paginas) {
    const pagina = doc.addPage([595, 842]);
    let y = 780;
    for (const lineas of parrafos) {
      for (const linea of lineas) {
        pagina.drawText(linea, { x: 72, y, size: 12, font: fuente });
        y -= 15;
      }
      y -= 20; // blank space between paragraphs
    }
  }
  if (marcadores.length) anadirMarcadores(doc, marcadores);
  return doc.save();
}

// pdf-lib has no outline API: a flat outline built from its low-level objects.
export function anadirMarcadores(doc: PDFDocument, marcadores: Marcador[]) {
  const ctx = doc.context;
  const raiz = ctx.nextRef();
  const refs: PDFRef[] = marcadores.map(() => ctx.nextRef());
  marcadores.forEach(({ titulo, pagina }, i) => {
    const destino = ctx.obj([doc.getPage(pagina - 1).ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]);
    const item = ctx.obj({ Title: PDFHexString.fromText(titulo), Parent: raiz, Dest: destino });
    if (i > 0) item.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < refs.length - 1) item.set(PDFName.of('Next'), refs[i + 1]);
    ctx.assign(refs[i], item);
  });
  ctx.assign(raiz, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1)!, Count: refs.length }));
  doc.catalog.set(PDFName.of('Outlines'), raiz);
}
