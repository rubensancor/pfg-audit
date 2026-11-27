import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import trabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { localizarCita, type Pregunta, type Tramo, type ItemTexto } from '../server/preguntas.ts';
import { useAnotaciones } from './Anotaciones.tsx';
import { BarraSeleccion } from './BarraSeleccion.tsx';
import { Chat, useHilos } from './Chat.tsx';
import { Defensa, Modo } from './Defensa.tsx';
import { Indice, leerMarcadores, type Marcador } from './Indice.tsx';
import { Margen, preguntasDeLaPagina, usePreguntas } from './Margen.tsx';
import { guardar, leer } from './preferencias.ts';

GlobalWorkerOptions.workerSrc = trabajador;
const ANCHO_MARGEN = 336; // .margen (20rem) plus the gap beside the page
const [ESCALA_MIN, ESCALA_MAX] = [0.3, 4];

// The page of the continuous scroll that holds a node, counted from 1; 0 if none does.
const paginaDe = (paginas: HTMLElement, nodo: Node | null | undefined) => {
  const caja = (nodo instanceof Element ? nodo : nodo?.parentElement)?.closest('.pagina');
  return caja ? Array.from(paginas.children).indexOf(caja) + 1 : 0;
};

// The text layer drawn for a page: one pdf.js element per text item.
type TextoPintado = { items: ItemTexto[]; divs: HTMLElement[] };
// A page's size at 100 %.
type Tamano = { ancho: number; alto: number };

// A cita to highlight and the classes that say what it is: a pregunta's motivo and whether it is in the guion,
// or an anotación.
type Marca = { cita: string; clase: string };

// Highlights the tramos as pdf.js's own viewer does, splitting each item's element so the
// highlight sits on the same coordinates pdf.js uses for the text.
function resaltar({ items, divs }: TextoPintado, tramos: (Tramo & { clase: string })[]) {
  divs.forEach((div, i) => (div.textContent = items[i].str));
  for (const item of new Set(tramos.map((t) => t.item))) {
    const deEste = tramos.filter((t) => t.item === item);
    const { str } = items[item];
    // Overlapping citas (an anotación inside a pregunta's paragraph) split the text where any starts or ends;
    // each piece carries the classes of every cita over it.
    const cortes = [...new Set([0, str.length, ...deEste.flatMap((t) => [t.desde, t.hasta])])].sort((a, b) => a - b);
    const partes: (string | HTMLElement)[] = [];
    for (let k = 0; k < cortes.length - 1; k++) {
      const [desde, hasta] = [cortes[k], cortes[k + 1]];
      const clases = deEste.filter((t) => t.desde <= desde && t.hasta >= hasta).map((t) => t.clase);
      if (!clases.length) {
        partes.push(str.slice(desde, hasta));
        continue;
      }
      const marca = document.createElement('span');
      marca.className = `highlight appended ${clases.join(' ')}`;
      marca.textContent = str.slice(desde, hasta);
      partes.push(marca);
    }
    divs[item].replaceChildren(...partes);
  }
}

type PropsPagina = { pdf: PDFDocumentProxy; numero: number; tamano: Tamano; escala: number; marcas: Marca[] };

// One page of the continuous scroll. It is drawn only near the view; elsewhere it just keeps its size.
function Pagina({ pdf, numero, tamano, escala, marcas }: PropsPagina) {
  const caja = useRef<HTMLDivElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const capaTexto = useRef<HTMLDivElement>(null);
  const [cerca, setCerca] = useState(false);
  const [pintado, setPintado] = useState<TextoPintado>();

  useEffect(() => {
    // A screen above and below, so the next page is usually drawn before it shows.
    // root: main scrolls the pages; with the viewport as root its clipping would cancel the margin.
    const observador = new IntersectionObserver(([e]) => setCerca(e.isIntersecting), {
      root: caja.current!.closest('main'),
      rootMargin: '100% 0px',
    });
    observador.observe(caja.current!);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    setPintado(undefined);
    if (!cerca) return;
    let cancelado = false;
    let cancelar = () => {};
    const pintar = async () => {
      const pag = await pdf.getPage(numero);
      if (cancelado) return;
      const viewport = pag.getViewport({ scale: escala });
      const canvas = lienzo.current!;
      // Draw at the screen's pixel density so the text stays sharp on high-resolution screens.
      const densidad = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * densidad);
      canvas.height = Math.floor(viewport.height * densidad);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      capaTexto.current!.replaceChildren();
      const transform = densidad === 1 ? undefined : [densidad, 0, 0, densidad, 0, 0];
      const render = pag.render({ canvas, viewport, transform });
      const contenido = await pag.getTextContent();
      if (cancelado) return;
      const texto = new TextLayer({ textContentSource: contenido, container: capaTexto.current!, viewport });
      cancelar = () => {
        render.cancel();
        texto.cancel();
      };
      await Promise.all([render.promise, texto.render()]);
      if (cancelado) return;
      // Marked-content items carry no text and get no element.
      const items = (contenido.items as TextItem[]).filter((i) => i.str !== undefined);
      setPintado({ items, divs: texto.textDivs });
    };
    // A render cancelled by a quick scroll or resize rejects; nothing to report.
    pintar().catch(() => {});
    return () => {
      cancelado = true;
      cancelar();
    };
  }, [pdf, numero, escala, cerca]);

  // Keyed on the marcas, not on every poll, so re-highlighting doesn't clear the docente's selection.
  const claveMarcas = JSON.stringify(marcas);
  useEffect(() => {
    // shortcut: pdf.js caps the text elements on huge pages and then nothing is highlighted; map items to divs if real memorias hit it.
    if (!pintado || pintado.divs.length < pintado.items.length) return;
    resaltar(pintado, marcas.flatMap(({ cita, clase }) => localizarCita(cita, pintado.items).map((t) => ({ ...t, clase }))));
  }, [pintado, claveMarcas]);

  const estilo = { width: tamano.ancho * escala, height: tamano.alto * escala, '--scale-factor': escala } as CSSProperties;
  return (
    <div ref={caja} className="pagina" style={estilo}>
      {cerca && (
        <>
          <canvas ref={lienzo} />
          <div ref={capaTexto} className="textLayer" />
        </>
      )}
    </div>
  );
}

type Props = { id: string; nombre: string; paginasSinTexto: number[]; alCambiarEstado: () => void };

export function Lector({ id, nombre, paginasSinTexto, alCambiarEstado }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [tamanos, setTamanos] = useState<Tamano[]>();
  // The page that fills most of the view; the margin and the chat work on it.
  const [pagina, setPagina] = useState(1);
  const [campo, setCampo] = useState<string>();
  const [ajuste, setAjuste] = useState<number>();
  const [tamanoElegido, setTamanoElegido] = useState<number>();
  const [error, setError] = useState(false);
  // Remembered, so a reload during the defensa stays in it.
  const [defensa, setDefensa] = useState<boolean>(() => leer(`defensa:${id}`, false));
  const [repaso, setRepaso] = useState(false);
  // The pregunta being asked in the defensa, whose cita stands out.
  const [activa, setActiva] = useState<string>();
  // The page being read when the defensa started, to come back to it.
  const paginaLectura = useRef<number>(undefined);
  const [marcadores, setMarcadores] = useState<Marcador[]>([]);
  const { estado, cambiar, crear, borrar, pedir, borrador, anadir, ligar } = usePreguntas(id, alCambiarEstado);
  const hilos = useHilos(id);
  const anotaciones = useAnotaciones(id);
  const [parrafos, setParrafos] = useState<string[][]>([]);
  const [seleccion, setSeleccion] = useState('');
  // The selection the bar asked for a pregunta propia on, while its form is open in the margin.
  const [sobreSeleccion, setSobreSeleccion] = useState<{ cita: string; pagina: number; pedidaEn: number }>();
  const cuerpo = useRef<HTMLDivElement>(null);
  const paginas = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const escala = tamanoElegido ?? ajuste;

  useEffect(() => {
    const tarea = getDocument({ url: `/api/memorias/${id}/pdf` });
    tarea.promise.then(setPdf, () => setError(true));
    return () => void tarea.destroy();
  }, [id]);

  // Read once for the índice and the margin. Without bookmarks (or unreadable ones) both go by page.
  useEffect(() => {
    if (pdf) leerMarcadores(pdf).then(setMarcadores, () => setMarcadores([]));
  }, [pdf]);

  // Every page's size up front, so pages not yet drawn reserve their space and the scroll doesn't jump.
  useEffect(() => {
    if (!pdf) return;
    const todas = Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1));
    Promise.all(todas)
      .then((ps) => setTamanos(ps.map((p) => p.getViewport({ scale: 1 })).map((v) => ({ ancho: v.width, alto: v.height }))))
      .catch(() => setError(true));
  }, [pdf]);

  // Fit the widest page beside its margin.
  // shortcut: not recomputed when the window is resized; add a ResizeObserver if docentes ask.
  useLayoutEffect(() => {
    if (!tamanos) return;
    const ancho = (cuerpo.current!.clientWidth - ANCHO_MARGEN) / Math.max(...tamanos.map((t) => t.ancho));
    setAjuste(Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, ancho)));
  }, [tamanos]);

  useEffect(() => {
    void fetch(`/api/memorias/${id}`)
      .then((r) => r.json())
      .then((m) => setParrafos(m.paginas.map((p: { parrafos: string[] }) => p.parrafos)))
      // Without them the form just doesn't offer the paragraph ámbito.
      .catch(() => {});
  }, [id]);

  // The text selected in the pages, for the selection bar.
  useEffect(() => {
    const alSeleccionar = () => {
      const sel = document.getSelection();
      const enPagina = sel && !sel.isCollapsed ? paginaDe(paginas.current!, sel.anchorNode) : 0;
      setSeleccion(enPagina ? sel!.toString().trim() : '');
      // A pregunta on the selection belongs to the page it was selected on.
      if (enPagina) setPagina(enPagina);
    };
    document.addEventListener('selectionchange', alSeleccionar);
    return () => document.removeEventListener('selectionchange', alSeleccionar);
  }, []);

  // The current page follows the scroll.
  useEffect(() => {
    const calcular = () => {
      // The page holds still while text is selected on it or the docente writes in its margin
      // (the margin's forms are for the current page and would start over).
      const sel = document.getSelection();
      if (sel && !sel.isCollapsed && paginaDe(paginas.current!, sel.anchorNode)) return;
      if (document.activeElement?.closest('.margen :is(form, select)')) return;
      const arriba = nav.current?.getBoundingClientRect().bottom ?? 0;
      let actual = 0;
      let mejor = 0;
      Array.from(paginas.current?.children ?? []).forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const vista = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, arriba);
        if (vista > mejor) [actual, mejor] = [i + 1, vista];
      });
      // Nothing in view: keep the page.
      if (actual) setPagina(actual);
    };
    calcular();
    document.addEventListener('scroll', calcular, { capture: true, passive: true });
    window.addEventListener('resize', calcular);
    return () => {
      document.removeEventListener('scroll', calcular, { capture: true });
      window.removeEventListener('resize', calcular);
    };
  }, [escala, tamanos]);

  // The cita is highlighted only once its page is drawn near the view, so wait for it a moment.
  // shortcut: a cita that can't be located leaves the reader at the top of its page, silently; say so if docentes get lost.
  const buscando = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mostrar = (numero: number) => paginas.current?.children[numero - 1]?.scrollIntoView();
  const irA = (numero: number) => {
    clearTimeout(buscando.current); // a pregunta clicked before must not pull the view back
    setPagina(numero);
    mostrar(numero);
  };

  useEffect(() => () => clearTimeout(buscando.current), []);
  // A pregunta's or an anotación's: both mark their cita with their id.
  const irACita = (pregunta: Pick<Pregunta, 'id' | 'pagina'>) => {
    irA(pregunta.pagina);
    let intentos = 30;
    const buscar = () => {
      const marca = paginas.current?.children[pregunta.pagina - 1]?.querySelector(`.h-${CSS.escape(pregunta.id)}`);
      if (marca) marca.scrollIntoView({ block: 'center' });
      else if (--intentos > 0) buscando.current = setTimeout(buscar, 100);
    };
    buscar();
  };

  // Changing the size keeps the docente on the page they were reading.
  // shortcut: lands on the top of the page, not on the line being read; keep the offset within the page if docentes ask.
  // Also on «Ancho»; on mount there are no pages yet, so it does nothing.
  useLayoutEffect(() => {
    mostrar(pagina);
  }, [tamanoElegido]);

  function cambiarModo(enDefensa: boolean) {
    if (enDefensa === defensa) return;
    if (enDefensa) paginaLectura.current = pagina;
    setDefensa(enDefensa);
    setRepaso(false);
    setActiva(undefined);
    guardar(`defensa:${id}`, enDefensa);
  }
  // Back from the defensa, the reading is where it was.
  useLayoutEffect(() => {
    if (!defensa && paginaLectura.current) irA(paginaLectura.current);
  }, [defensa]);

  // The memoria comes back from the repaso on the pregunta being asked.
  function cambiarRepaso(enRepaso: boolean) {
    setRepaso(enRepaso);
    const actual = estado?.preguntas.find((p) => p.id === activa);
    if (!enRepaso && actual) setTimeout(() => irACita(actual));
  }
  function activar(pregunta: Pick<Pregunta, 'id' | 'pagina'>) {
    if (pregunta.id === activa) return;
    setActiva(pregunta.id);
    irACita(pregunta);
  }

  // In the defensa, only the citas of the guion, the one being asked standing out; the anotaciones stay out of it.
  const marcasDe = (numero: number): Marca[] => [
    ...(defensa ? [] : (anotaciones.anotaciones ?? []))
      .filter((a) => a.pagina === numero)
      .map((a) => ({ cita: a.cita, clase: `anotacion h-${a.id}` })),
    ...preguntasDeLaPagina(estado, numero)
      .filter((p) => !defensa || p.estado === 'guion')
      .map((p) => ({
        cita: p.cita,
        clase: `m-${p.motivo} h-${p.id}${p.estado === 'guion' ? ' en-guion' : ''}${defensa && p.id === activa ? ' actual' : ''}`,
      })),
  ];

  // Steps of 10 %, from whatever size the page has now.
  const cambiarTamano = (pasos: number, actual: number) =>
    setTamanoElegido(Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, Math.round(actual * 10 + pasos) / 10)));

  if (error) return <p role="alert">No se ha podido abrir la memoria.</p>;
  if (!pdf) return <p>Abriendo la memoria…</p>;

  return (
    <section className={`lector${repaso ? ' en-repaso' : ''}`}>
      <div>
        <div className="con-chat">
          {defensa ? (
            <Defensa
              id={id}
              nombre={nombre}
              activa={activa}
              activar={activar}
              irA={irA}
              repaso={repaso}
              setRepaso={cambiarRepaso}
            />
          ) : (
            <div className="izquierda no-imprimir">
              <Indice
                marcadores={marcadores}
                estado={estado}
                anotaciones={anotaciones.anotaciones}
                hilos={hilos.hilos}
                pagina={pagina}
                irA={irA}
              />
              <Chat
                id={id}
                hilos={hilos}
                pagina={pagina}
                seleccion={seleccion}
                parrafos={parrafos[pagina - 1] ?? []}
                irA={irA}
                crear={crear}
                alRecibirPreguntas={anadir}
              />
            </div>
          )}
          {/* The printed guion is the sheet alone. */}
          <div className={defensa ? 'lectura no-imprimir' : 'lectura'}>
            <nav ref={nav}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Math.round(Number(campo));
                  if (campo?.trim() && Number.isFinite(n)) irA(Math.min(pdf.numPages, Math.max(1, n)));
                  setCampo(undefined);
                }}
              >
                Página{' '}
                <input
                  aria-label="Página"
                  inputMode="numeric"
                  size={3}
                  value={campo ?? pagina}
                  onChange={(e) => setCampo(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onBlur={() => setCampo(undefined)}
                />{' '}
                de {pdf.numPages}
              </form>
              {escala && (
                <span className="tamano">
                  <button aria-label="Reducir" onClick={() => cambiarTamano(-1, escala)}>
                    −
                  </button>
                  <button onClick={() => setTamanoElegido(undefined)}>Ancho</button>
                  <span>{Math.round(escala * 100)} %</span>
                  <button aria-label="Ampliar" onClick={() => cambiarTamano(1, escala)}>
                    +
                  </button>
                </span>
              )}
              <Modo defensa={defensa} cambiar={cambiarModo} />
            </nav>
            {paginasSinTexto.length > 0 && (
              <p role="status" className="aviso">
                Páginas sin texto: {paginasSinTexto.join(', ')}. Suelen ser figuras o tablas a página completa. La
                herramienta no las ha leído, así que revísalas tú.
              </p>
            )}
            <div className="cuerpo" ref={cuerpo}>
              <div className="paginas" ref={paginas}>
                {tamanos &&
                  escala &&
                  tamanos.map((tamano, i) => (
                    <Pagina
                      key={i}
                      pdf={pdf}
                      numero={i + 1}
                      tamano={tamano}
                      escala={escala}
                      marcas={marcasDe(i + 1)}
                    />
                  ))}
              </div>
              {!defensa && seleccion && (
                <BarraSeleccion
                  anotar={() => anotaciones.anotar(pagina, seleccion)}
                  preguntar={async () => void (await hilos.nuevo({ ambito: 'seleccion', pagina, cita: seleccion }, seleccion))}
                  crearPregunta={() => setSobreSeleccion({ cita: seleccion, pagina, pedidaEn: Date.now() })}
                />
              )}
              {!defensa && (
                <Margen estado={estado} marcadores={marcadores} pagina={pagina} cambiar={cambiar}
                  borrar={borrar}
                  crear={crear}
                  pedir={pedir}
                  borrador={borrador}
                  irACita={irACita}
                  parrafos={parrafos[pagina - 1] ?? []}
                  sobreSeleccion={sobreSeleccion}
                  cerrarSobreSeleccion={() => setSobreSeleccion(undefined)}
                  hilos={hilos.hilos}
                  abrirHilo={hilos.abrir}
                  abrirHiloSobre={async (p) => ligar(p.id, (await hilos.nuevo({ pregunta: p.id })).id)}
                  anotaciones={anotaciones}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
