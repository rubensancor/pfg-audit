import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import trabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { useEffect, useRef, useState } from 'react';
import { Margen } from './Margen.tsx';

GlobalWorkerOptions.workerSrc = trabajador;
const ESCALA_MAX = 1.5;
const ANCHO_MARGEN = 336; // .margen (20rem) plus the gap beside the page

export function Lector({ id, paginasSinTexto }: { id: string; paginasSinTexto: number[] }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pagina, setPagina] = useState(1);
  const [error, setError] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const capaTexto = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tarea = getDocument({ url: `/api/memorias/${id}/pdf` });
    tarea.promise.then(setPdf, () => setError(true));
    return () => void tarea.destroy();
  }, [id]);

  useEffect(() => {
    if (!pdf) return;
    let cancelado = false;
    let cancelar = () => {};
    const pintar = async () => {
      const pag = await pdf.getPage(pagina);
      if (cancelado) return;
      // Fit the page beside its margin.
      // shortcut: not recomputed when the window is resized; add a ResizeObserver if docentes ask.
      const disponible = cuerpo.current!.clientWidth - ANCHO_MARGEN;
      const escala = Math.min(ESCALA_MAX, Math.max(0.5, disponible / pag.getViewport({ scale: 1 }).width));
      const viewport = pag.getViewport({ scale: escala });
      const canvas = lienzo.current!;
      const capa = capaTexto.current!;
      // Draw at the screen's pixel density so the text stays sharp on high-resolution screens.
      const densidad = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * densidad);
      canvas.height = Math.floor(viewport.height * densidad);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      capa.parentElement!.style.setProperty('--scale-factor', String(escala));
      capa.replaceChildren();
      const transform = densidad === 1 ? undefined : [densidad, 0, 0, densidad, 0, 0];
      const render = pag.render({ canvas, viewport, transform });
      const texto = new TextLayer({ textContentSource: pag.streamTextContent(), container: capa, viewport });
      cancelar = () => {
        render.cancel();
        texto.cancel();
      };
      await Promise.all([render.promise, texto.render()]);
    };
    // A render cancelled by a quick page change rejects; nothing to report.
    pintar().catch(() => {});
    return () => {
      cancelado = true;
      cancelar();
    };
  }, [pdf, pagina]);

  if (error) return <p role="alert">No se ha podido abrir la memoria.</p>;
  if (!pdf) return <p>Abriendo la memoria…</p>;

  return (
    <section className="lector">
      <nav>
        <button disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
          Anterior
        </button>
        <span>
          Página {pagina} de {pdf.numPages}
        </span>
        <button disabled={pagina >= pdf.numPages} onClick={() => setPagina(pagina + 1)}>
          Siguiente
        </button>
      </nav>
      {paginasSinTexto.length > 0 && (
        <p role="status" className="aviso">
          Páginas sin texto: {paginasSinTexto.join(', ')}. Suelen ser figuras o tablas a página completa. La herramienta
          no las ha leído, así que revísalas tú.
        </p>
      )}
      <div className="cuerpo" ref={cuerpo}>
        <div className="pagina">
          <canvas ref={lienzo} />
          <div ref={capaTexto} className="textLayer" />
        </div>
        <Margen id={id} pagina={pagina} />
      </div>
    </section>
  );
}
