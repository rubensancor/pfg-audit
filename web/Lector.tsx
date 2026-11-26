import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import trabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { useEffect, useRef, useState } from 'react';
import { localizarCita, type Tramo, type ItemTexto } from '../server/hilos.ts';
import { Chat } from './Chat.tsx';
import { Guion } from './Guion.tsx';
import { Margen, hilosDeLaPagina, useHilos } from './Margen.tsx';

GlobalWorkerOptions.workerSrc = trabajador;
const ESCALA_MAX = 1.5;
const ANCHO_MARGEN = 336; // .margen (20rem) plus the gap beside the page

// The text layer drawn for a page: one pdf.js element per text item.
type TextoPintado = { pagina: number; items: ItemTexto[]; divs: HTMLElement[] };

// Highlights the tramos as pdf.js's own viewer does, splitting each item's element so the
// highlight sits on the same coordinates pdf.js uses for the text.
function resaltar({ items, divs }: TextoPintado, tramos: Tramo[]) {
  divs.forEach((div, i) => (div.textContent = items[i].str));
  for (const item of new Set(tramos.map((t) => t.item))) {
    const deEste = tramos.filter((t) => t.item === item);
    const { str } = items[item];
    const partes: (string | HTMLElement)[] = [];
    let cursor = 0;
    for (const { desde, hasta } of deEste.sort((a, b) => a.desde - b.desde)) {
      if (hasta <= cursor) continue; // overlapping citas
      partes.push(str.slice(cursor, Math.max(cursor, desde)));
      const marca = document.createElement('span');
      marca.className = 'highlight appended';
      marca.textContent = str.slice(Math.max(cursor, desde), hasta);
      partes.push(marca);
      cursor = hasta;
    }
    partes.push(str.slice(cursor));
    divs[item].replaceChildren(...partes);
  }
}

type Props = { id: string; nombre: string; paginasSinTexto: number[]; alCambiarEstado: () => void };

export function Lector({ id, nombre, paginasSinTexto, alCambiarEstado }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pagina, setPagina] = useState(1);
  const [error, setError] = useState(false);
  const [verGuion, setVerGuion] = useState(false);
  const [pintado, setPintado] = useState<TextoPintado>();
  const { estado, reintentar, cambiar, crear, pedir, anadir } = useHilos(id, alCambiarEstado);
  const [parrafos, setParrafos] = useState<string[][]>([]);
  const [seleccion, setSeleccion] = useState('');
  const lienzo = useRef<HTMLCanvasElement>(null);
  const capaTexto = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tarea = getDocument({ url: `/api/memorias/${id}/pdf` });
    tarea.promise.then(setPdf, () => setError(true));
    return () => void tarea.destroy();
  }, [id]);

  useEffect(() => {
    void fetch(`/api/memorias/${id}`)
      .then((r) => r.json())
      .then((m) => setParrafos(m.paginas.map((p: { parrafos: string[] }) => p.parrafos)))
      // Without them the form just doesn't offer the paragraph ámbito.
      .catch(() => {});
  }, [id]);

  // The text selected in the page, kept for the form of a hilo propio.
  useEffect(() => {
    const alSeleccionar = () => {
      const sel = document.getSelection();
      const dentro = !!sel && !sel.isCollapsed && !!capaTexto.current?.contains(sel.anchorNode);
      setSeleccion(dentro ? sel.toString().trim() : '');
    };
    document.addEventListener('selectionchange', alSeleccionar);
    return () => document.removeEventListener('selectionchange', alSeleccionar);
  }, []);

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
      const contenido = await pag.getTextContent();
      if (cancelado) return;
      const texto = new TextLayer({ textContentSource: contenido, container: capa, viewport });
      cancelar = () => {
        render.cancel();
        texto.cancel();
      };
      await Promise.all([render.promise, texto.render()]);
      if (cancelado) return;
      // Marked-content items carry no text and get no element.
      const items = (contenido.items as TextItem[]).filter((i) => i.str !== undefined);
      setPintado({ pagina, items, divs: texto.textDivs });
    };
    // A render cancelled by a quick page change rejects; nothing to report.
    pintar().catch(() => {});
    return () => {
      cancelado = true;
      cancelar();
    };
  }, [pdf, pagina]);

  // Keyed on the citas, not on every poll, so re-highlighting doesn't clear the docente's selection.
  const citas = pintado ? hilosDeLaPagina(estado, pintado.pagina).map((h) => h.cita) : [];
  const claveCitas = JSON.stringify(citas);
  useEffect(() => {
    // shortcut: pdf.js caps the text elements on huge pages and then nothing is highlighted; map items to divs if real memorias hit it.
    if (!pintado || pintado.divs.length < pintado.items.length) return;
    resaltar(pintado, citas.flatMap((c) => localizarCita(c, pintado.items)));
  }, [pintado, claveCitas]);

  if (error) return <p role="alert">No se ha podido abrir la memoria.</p>;
  if (!pdf) return <p>Abriendo la memoria…</p>;

  return (
    <section className="lector">
      {verGuion && <Guion id={id} nombre={nombre} volver={() => setVerGuion(false)} />}
      {/* Hidden rather than unmounted, so the page stays drawn for when the docente comes back. */}
      <div hidden={verGuion}>
        <div className="con-chat">
          <div className="lectura">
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
              <button onClick={() => setVerGuion(true)}>Ver el guion</button>
            </nav>
            {paginasSinTexto.length > 0 && (
              <p role="status" className="aviso">
                Páginas sin texto: {paginasSinTexto.join(', ')}. Suelen ser figuras o tablas a página completa. La
                herramienta no las ha leído, así que revísalas tú.
              </p>
            )}
            <div className="cuerpo" ref={cuerpo}>
              <div className="pagina">
                <canvas ref={lienzo} />
                <div ref={capaTexto} className="textLayer" />
              </div>
              <Margen estado={estado} pagina={pagina} reintentar={reintentar} cambiar={cambiar}
                crear={crear}
                pedir={pedir}
                parrafos={parrafos[pagina - 1] ?? []}
                seleccion={seleccion}
              />
            </div>
          </div>
          <Chat
            id={id}
            pagina={pagina}
            seleccion={seleccion}
            parrafos={parrafos[pagina - 1] ?? []}
            irA={setPagina}
            crear={crear}
            alRecibirHilos={anadir}
          />
        </div>
      </div>
    </section>
  );
}
