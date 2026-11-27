import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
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

type Props = { marcadores: Marcador[]; estado?: Estado; pagina: number; irA: (pagina: number) => void };

// The memoria's índice above the chat, with a divider between them. Folding it and the divider are remembered.
export function Indice({ marcadores, estado, pagina, irA }: Props) {
  const [plegado, setPlegado] = useState<boolean>(() => leer<unknown>('indice-plegado', false) === true);
  const [alto, setAlto] = useState<number>(() => {
    const guardado = leer<unknown>('indice-alto', 260);
    return typeof guardado === 'number' ? guardado : 260;
  });
  const caja = useRef<HTMLDetailsElement>(null);
  const arrastre = useRef<{ y: number; alto: number }>(undefined);

  useEffect(() => guardar('indice-plegado', plegado), [plegado]);
  useEffect(() => guardar('indice-alto', alto), [alto]);

  const vivos = estado?.preguntas.filter((p) => p.estado !== 'descartada') ?? [];
  // A chapter whose first subsection starts on its page gets an empty range, as in the B5 mock: its preguntas count under the subsection.
  const secciones: Seccion[] = marcadores.length
    ? marcadores.map((m, i) => ({ ...m, hasta: marcadores[i + 1]?.pagina ?? Infinity }))
    : [...new Set(vivos.map((p) => p.pagina))]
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
          <ol>
            {secciones.map((s, i) => {
              const deEsta = vivos.filter((p) => p.pagina >= s.pagina && p.pagina < s.hasta);
              const elegidas = deEsta.filter((p) => p.estado === 'elegida').length;
              const actual = pagina >= s.pagina && pagina < s.hasta;
              return (
                <li key={i} style={{ paddingLeft: s.nivel * 12 }}>
                  <button aria-current={actual ? 'location' : undefined} onClick={() => irA(s.pagina)}>
                    <span className="titulo">{s.titulo}</span>
                    {deEsta.length > 0 && (
                      <i>
                        {deEsta.length}
                        <span className="solo-lectores"> {deEsta.length === 1 ? 'pregunta' : 'preguntas'}</span>
                      </i>
                    )}
                    {elegidas > 0 && (
                      <i className="elegidas">
                        {elegidas}
                        <span className="solo-lectores"> {elegidas === 1 ? 'elegida' : 'elegidas'}</span>
                        <span aria-hidden="true"> ✓</span>
                      </i>
                    )}
                    {marcadores.length > 0 && <small>p. {s.pagina}</small>}
                  </button>
                </li>
              );
            })}
          </ol>
          {!secciones.length && <p className="nota">Todavía no hay preguntas.</p>}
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
