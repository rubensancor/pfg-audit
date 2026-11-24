import { PDFDocument, StandardFonts } from 'pdf-lib';

// Each page is a list of paragraphs; each paragraph is a list of lines.
export async function crearPdf(paginas: string[][][]): Promise<Uint8Array> {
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
  return doc.save();
}
