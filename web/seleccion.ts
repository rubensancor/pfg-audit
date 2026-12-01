import { useEffect } from 'react';

type Punto = { x: number; y: number };
// A line of text on a page, in px from the page's corner.
export type Linea = { x: number; y: number; w: number; h: number };

// Boxes of characters on screen, joined line by line: one band per line, however many words and spaces it has.
export function unirPorLinea(cajas: DOMRect[], origen: DOMRect): Linea[] {
  const res: Linea[] = [];
  for (const c of cajas) {
    if (!c.width || !c.height) continue;
    const [x, y] = [c.left - origen.left, c.top - origen.top];
    const mitad = y + c.height / 2;
    const l = res.find((l) => mitad > l.y && mitad < l.y + l.h);
    if (!l) {
      res.push({ x, y, w: c.width, h: c.height });
      continue;
    }
    const [derecha, abajo] = [Math.max(l.x + l.w, x + c.width), Math.max(l.y + l.h, y + c.height)];
    [l.x, l.y] = [Math.min(l.x, x), Math.min(l.y, y)];
    [l.w, l.h] = [derecha - l.x, abajo - l.y];
  }
  return res;
}

const capaDe = (n: Node | null | undefined) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('.textLayer');

// The character of a page's text nearest a point: on the nearest line, the nearest to the point along it.
function caracterMasCercano(capa: HTMLElement, { x, y }: Punto) {
  let mejor: { texto: Text; r: DOMRect; dy: number; dx: number } | undefined;
  for (const span of capa.querySelectorAll('span')) {
    const texto = span.firstChild;
    if (!(texto instanceof Text) || !texto.data.trim()) continue;
    const r = span.getBoundingClientRect();
    const [dy, dx] = [Math.max(r.top - y, 0, y - r.bottom), Math.max(r.left - x, 0, x - r.right)];
    // 2 px: the words of one line don't all have exactly the same box.
    if (!mejor || dy < mejor.dy - 2 || (dy <= mejor.dy + 2 && dx < mejor.dx)) mejor = { texto, r, dy, dx };
  }
  if (!mejor) return undefined;
  const { texto, r } = mejor;
  if (x <= r.left) return { nodo: texto, offset: 0 };
  if (x >= r.right) return { nodo: texto, offset: texto.length };
  const pos = document.caretPositionFromPoint(x, r.top + r.height / 2);
  return { nodo: texto, offset: pos?.offsetNode === texto ? pos.offset : texto.length };
}

// The selection's lines on a page.
function lineasSeleccionadas(rango: Range, capa: HTMLElement) {
  const cajas: DOMRect[] = [];
  const trozo = document.createRange();
  for (const span of capa.querySelectorAll('span')) {
    const texto = span.firstChild;
    if (!(texto instanceof Text) || !rango.intersectsNode(texto)) continue;
    trozo.setStart(texto, texto === rango.startContainer ? rango.startOffset : 0);
    trozo.setEnd(texto, texto === rango.endContainer ? rango.endOffset : texto.length);
    cajas.push(...trozo.getClientRects());
  }
  return unirPorLinea(cajas, capa.getBoundingClientRect());
}

const SVG = 'http://www.w3.org/2000/svg';

// The selection drawn on each page as a band per line (the browser's own is hidden on the pages): the boxes of the
// words neither overlap in darker stripes nor leave the spaces between them blank.
function dibujarSeleccion() {
  const sel = document.getSelection();
  const rango = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : undefined;
  for (const pagina of document.querySelectorAll<HTMLElement>('.pagina')) {
    const capa = pagina.querySelector<HTMLElement>(':scope > .textLayer');
    const lineas = rango && capa && rango.intersectsNode(capa) ? lineasSeleccionadas(rango, capa) : [];
    let dibujo = pagina.querySelector(':scope > svg.seleccion');
    if (!lineas.length) {
      dibujo?.remove();
      continue;
    }
    if (!dibujo) {
      dibujo = document.createElementNS(SVG, 'svg');
      dibujo.setAttribute('class', 'seleccion');
      dibujo.setAttribute('aria-hidden', 'true');
      dibujo.append(document.createElementNS(SVG, 'path'));
      pagina.append(dibujo);
    }
    dibujo.firstElementChild!.setAttribute('d', lineas.map((l) => `M${l.x} ${l.y}h${l.w}v${l.h}h${-l.w}Z`).join(''));
  }
}

// Dragging from a page's text over a gap (between lines, between paragraphs, off the page), the browser puts the
// end of the selection at the end of the page, past it, or at the end of some line. Off the words, the end goes
// instead to the character nearest the pointer, as in a PDF reader. And the selection is drawn on the pages.
export function useSeleccionSobreElTexto() {
  useEffect(() => {
    let puntero: Punto | undefined;
    const pulsar = (e: PointerEvent) => {
      puntero = e.button === 0 && capaDe(e.target as Node) ? { x: e.clientX, y: e.clientY } : undefined;
    };
    const mover = (e: PointerEvent) => {
      if (puntero) puntero = { x: e.clientX, y: e.clientY };
    };
    const soltar = () => (puntero = undefined);
    const corregir = () => {
      const sel = document.getSelection();
      if (!puntero || !sel?.anchorNode) return;
      const bajo = document.elementsFromPoint(puntero.x, puntero.y);
      // On a word, the browser's own; unless it put the end off that word: past its last letter, where the word's
      // box is wider than its letters (another font), Chromium puts it at the end of the page.
      if (bajo[0]?.matches('.textLayer span') && bajo[0].contains(sel.focusNode)) return;
      const pagina = bajo.find((e) => e.classList.contains('pagina'));
      const capa = pagina?.querySelector<HTMLElement>('.textLayer') ?? capaDe(sel.anchorNode);
      const destino = capa && caracterMasCercano(capa, puntero);
      // Moving it fires selectionchange again: only if it isn't there yet.
      if (destino && (sel.focusNode !== destino.nodo || sel.focusOffset !== destino.offset)) sel.extend(destino.nodo, destino.offset);
    };
    const cambiar = () => {
      corregir();
      dibujarSeleccion();
    };
    document.addEventListener('pointerdown', pulsar);
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar);
    document.addEventListener('pointercancel', soltar);
    document.addEventListener('selectionchange', cambiar);
    return () => {
      document.removeEventListener('pointerdown', pulsar);
      document.removeEventListener('pointermove', mover);
      document.removeEventListener('pointerup', soltar);
      document.removeEventListener('pointercancel', soltar);
      document.removeEventListener('selectionchange', cambiar);
    };
  }, []);
}
