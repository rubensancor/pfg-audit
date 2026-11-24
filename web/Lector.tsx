import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import trabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { useEffect, useRef, useState } from 'react';

GlobalWorkerOptions.workerSrc = trabajador;
const ESCALA = 1.5;

export function Lector({ id, paginasSinTexto }: { id: string; paginasSinTexto: number[] }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pagina, setPagina] = useState(1);
  const [error, setError] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const capaTexto = useRef<HTMLDivElement>(null);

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
      const viewport = pag.getViewport({ scale: ESCALA });
      const canvas = lienzo.current!;
      const capa = capaTexto.current!;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      capa.replaceChildren();
      const render = pag.render({ canvas, viewport });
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
      <div className="pagina" style={{ '--scale-factor': ESCALA } as React.CSSProperties}>
        <canvas ref={lienzo} />
        <div ref={capaTexto} className="textLayer" />
      </div>
    </section>
  );
}
