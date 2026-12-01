import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Anotacion } from '../server/anotaciones.ts';
import { Atril } from './Atril.tsx';
import type { ResumenHilo } from '../server/chat.ts';
import type { Estado } from './Margen.tsx';
import { guardar, leer } from './preferencias.ts';

// A section of the memoria: from its page up to, not including, `hasta`.
type Seccion = { titulo: string; pagina: number; nivel: number; hasta: number };
export type Marcador = Omit<Seccion, 'hasta'>;

// The PDF's bookmarks, flattened in reading order, each resolved to its page. Those that lead nowhere in the PDF are left out.
export async function leerMarcadores(pdf: PDFDocumentProxy): Promise<Marcador[]> {
  const planos: { titulo: string; destino: unknown; nivel: number }[] = [];
  type Item = { title: string; dest: unknown; items?: Item[] };
  const recorrer = (items: Item[] | null | undefined, nivel: number) =>
    items?.forEach((i) => {
      planos.push({ titulo: i.title, destino: i.dest, nivel });
      recorrer(i.items, nivel + 1);
    });
  recorrer(await pdf.getOutline(), 0);
  const resueltos = await Promise.all(
    planos.map(async ({ titulo, destino, nivel }) => {
      try {
        const d = typeof destino === 'string' ? await pdf.getDestination(destino) : destino;
        if (!Array.isArray(d)) return undefined;
        const pagina = typeof d[0] === 'number' ? d[0] + 1 : (await pdf.getPageIndex(d[0])) + 1;
        return { titulo, pagina, nivel };
      } catch {
        return undefined;
      }
    }),
  );
  return resueltos.filter((m) => m !== undefined);
}

// The section the índice marks for a page: the bookmark whose range holds it, if any does.
export const seccionDe = (marcadores: Marcador[], pagina: number) =>
  marcadores.find((m, i) => pagina >= m.pagina && pagina < (marcadores[i + 1]?.pagina ?? Infinity));

const ALTO_MIN = 80;
const ALTO_CHAT = 160; // room always left in the column for the chat below

// The work done on a section, each kind counted only when there is some; screen readers hear what each number is.
// Discarded preguntas don't count, nor a hilo without an ámbito.
const CONTADORES = [
  { clase: 'en-guion', uno: 'en el guion', varios: 'en el guion', icono: <Atril tamano={11} /> },
  { clase: 'propuestas', uno: 'propuesta', varios: 'propuestas' },
  { clase: 'anotaciones', uno: 'anotación', varios: 'anotaciones', icono: ' ✎' },
  { clase: 'hilos', uno: 'hilo', varios: 'hilos', icono: ' 💬' },
] as const;

type Props = {
  marcadores: Marcador[];
  estado?: Estado;
  anotaciones?: Anotacion[];
  hilos: ResumenHilo[];
  pagina: number;
  irA: (pagina: number) => void;
};

// The memoria's índice above the chat, with a divider between them. Folding it and the divider are remembered.
export function Indice({ marcadores, estado, anotaciones = [], hilos, pagina, irA }: Props) {
  const [plegado, setPlegado] = useState<boolean>(() => leer<unknown>('indice-plegado', false) === true);
  const [alto, setAlto] = useState<number>(() => {
    const guardado = leer<unknown>('indice-alto', 260);
    return typeof guardado === 'number' ? guardado : 260;
  });
  const caja = useRef<HTMLDetailsElement>(null);
  const arrastre = useRef<{ y: number; alto: number }>(undefined);

  useEffect(() => guardar('indice-plegado', plegado), [plegado]);
  useEffect(() => guardar('indice-alto', alto), [alto]);

  // The page each piece of work is on, by kind, in the order of CONTADORES. A hilo counts on its ámbito's page, as in the margin.
  const preguntas = estado?.preguntas ?? [];
  const trabajo = [
    preguntas.filter((p) => p.estado === 'guion').map((p) => p.pagina),
    preguntas.filter((p) => p.estado === 'propuesta').map((p) => p.pagina),
    anotaciones.map((a) => a.pagina),
    hilos.flatMap((h) => (h.ambito ? [h.ambito.pagina] : [])),
  ];
  // A chapter whose first subsection starts on its page gets an empty range, as in the B5 mock: its work counts under the subsection.
  // Without bookmarks, the pages with work stand in for the sections.
  const secciones: Seccion[] = marcadores.length
    ? marcadores.map((m, i) => ({ ...m, hasta: marcadores[i + 1]?.pagina ?? Infinity }))
    : [...new Set(trabajo.flat())]
        .sort((a, b) => a - b)
        .map((p) => ({ titulo: `Página ${p}`, pagina: p, nivel: 0, hasta: p + 1 }));

  // Kept within the column, so the chat below always has room. Before the first paint there is no column yet.
  const maximo = caja.current?.parentElement ? Math.max(ALTO_MIN, caja.current.parentElement.clientHeight - ALTO_CHAT) : alto;
  const fijarAlto = (nuevo: number) => setAlto(Math.round(Math.max(ALTO_MIN, Math.min(maximo, nuevo))));
  const alPulsar = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { y: e.clientY, alto: caja.current!.offsetHeight };
  };
  const alMover = (e: PointerEvent) => {
    if (arrastre.current) fijarAlto(arrastre.current.alto + e.clientY - arrastre.current.y);
  };
  const alTeclear = (e: KeyboardEvent) => {
    const paso = { ArrowUp: -20, ArrowDown: 20 }[e.key];
    if (!paso) return;
    e.preventDefault();
    fijarAlto(alto + paso);
  };

  return (
    <>
      <details
        ref={caja}
        className="indice"
        open={!plegado}
        onToggle={(e) => setPlegado(!e.currentTarget.open)}
        style={plegado ? undefined : { height: alto }}
      >
        <summary>Índice</summary>
        <nav aria-label="Índice">
          {!marcadores.length && <p className="nota">Esta memoria no tiene índice.</p>}
          <ol>
            {secciones.map((s, i) => {
              const cuentas = trabajo.map((paginas) => paginas.filter((p) => p >= s.pagina && p < s.hasta).length);
              const actual = pagina >= s.pagina && pagina < s.hasta;
              return (
                <li key={i} style={{ paddingLeft: s.nivel * 12 }}>
                  <button aria-current={actual ? 'location' : undefined} onClick={() => irA(s.pagina)}>
                    <span className="titulo">{s.titulo}</span>
                    {CONTADORES.map(
                      (c, k) =>
                        cuentas[k] > 0 && (
                          <i key={c.clase} className={c.clase}>
                            {cuentas[k]}
                            <span className="solo-lectores"> {cuentas[k] === 1 ? c.uno : c.varios}</span>
                            {'icono' in c && <span aria-hidden="true" className="icono">{c.icono}</span>}
                          </i>
                        ),
                    )}
                    {marcadores.length > 0 && <small>p. {s.pagina}</small>}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </details>
      {!plegado && (
        // A pointer-driven splitter, reachable by keyboard too (↑/↓).
        <div
          className="divisor"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Altura del índice"
          aria-valuenow={Math.min(alto, maximo)}
          aria-valuemin={ALTO_MIN}
          aria-valuemax={maximo}
          tabIndex={0}
          onPointerDown={alPulsar}
          onPointerMove={alMover}
          onPointerUp={() => (arrastre.current = undefined)}
          onKeyDown={alTeclear}
        />
      )}
    </>
  );
}
