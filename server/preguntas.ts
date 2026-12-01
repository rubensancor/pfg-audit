// Domain rules for preguntas. No Node imports: the reader shares this module.
import type { Mensaje } from './chat.ts';
import type { Pagina } from './extraccion.ts';

export const MOTIVOS = {
  decision: 'Decisión',
  'afirmacion-sin-respaldo': 'Afirmación sin respaldo',
  contradiccion: 'Contradicción',
  resultado: 'Resultado',
  explicacion: 'Explicación',
  limite: 'Límite',
} as const;
export type Motivo = keyof typeof MOTIVOS;

// A pregunta as the model proposes it, before it is checked.
export type PreguntaCandidata = { pagina: number; cita: string; motivo: Motivo; porque: string; formulacion: string };

// A pregunta propia is born in the guion; a propuesta waits for the docente to decide (ADR 0005).
const ESTADOS = ['guion', 'propuesta', 'descartada'] as const;

// contexto: what the docente tells the estudiante before the formulación; empty until they write one.
// hilo: the hilo it comes from, if any; lost when that hilo is deleted.
// copiaHilo: that hilo's messages when the pregunta was created from it; kept when the hilo is deleted.
export type Pregunta = PreguntaCandidata & {
  id: string;
  contexto: string;
  origen: 'propuesto' | 'propio';
  estado: (typeof ESTADOS)[number];
  repreguntas: string[];
  hilo?: string;
  copiaHilo?: Mensaje[];
};

// What the docente can change of a pregunta. Only the docente writes repreguntas.
export type CambiosPregunta = Partial<Pick<Pregunta, 'estado' | 'formulacion' | 'contexto' | 'repreguntas'>>;

// The valid cambios sent to the API, only the docente's fields, or why they are not valid.
export function leerCambios(datos: unknown): CambiosPregunta | string {
  if (typeof datos !== 'object' || datos === null) return 'Faltan los cambios de la pregunta.';
  const { estado, formulacion, contexto, repreguntas } = datos as Record<string, unknown>;
  const cambios: CambiosPregunta = {};
  if (estado !== undefined) {
    if (!ESTADOS.includes(estado as Pregunta['estado'])) return 'Ese estado no existe.';
    cambios.estado = estado as Pregunta['estado'];
  }
  if (formulacion !== undefined) {
    if (typeof formulacion !== 'string' || !formulacion.trim()) return 'La formulación no puede quedar vacía.';
    cambios.formulacion = formulacion.trim();
  }
  if (contexto !== undefined) {
    if (typeof contexto !== 'string') return 'El contexto debe ser un texto.';
    cambios.contexto = contexto.trim();
  }
  if (repreguntas !== undefined) {
    if (!Array.isArray(repreguntas) || !repreguntas.every((r) => typeof r === 'string'))
      return 'Las repreguntas deben ser una lista de textos.';
    cambios.repreguntas = repreguntas.map((r) => r.trim()).filter(Boolean);
  }
  return cambios;
}

// The ámbito the docente points at: a selection, a paragraph or a page. A page-wide one has no cita;
// a paragraph's cita is the whole paragraph; a selection's is any text found on the page.
// Gives the page and the text a pregunta there must stay inside, or why the ámbito is not valid.
// A hilo opens on an ámbito read the same way.
export function leerAmbito(datos: Record<string, unknown>, paginas: Pagina[]): { pagina: Pagina; texto: string } | string {
  const { ambito, pagina, cita } = datos;
  const p = paginas.find((p) => p.numero === pagina);
  if (!p) return 'Esa página no existe.';
  if (ambito === 'pagina') {
    if (cita) return 'Un ámbito de página entera no lleva cita.';
    return { pagina: p, texto: p.parrafos.join(' ') };
  }
  if (ambito === 'parrafo') {
    if (typeof cita !== 'string' || !p.parrafos.includes(cita)) return 'Esa cita no es un párrafo de la página.';
    return { pagina: p, texto: cita };
  }
  if (ambito === 'seleccion') {
    if (typeof cita !== 'string' || !estaEn(cita, p.parrafos.join(' '))) return 'Esa cita no está en la página.';
    return { pagina: p, texto: cita };
  }
  return 'Ese ámbito no existe.';
}

// A pregunta propia as the docente sends it. porque: the chat answer it comes from, if any.
export function crearPropio(datos: unknown, paginas: Pagina[]): Pregunta | string {
  const d = (datos ?? {}) as Record<string, unknown>;
  const { ambito, cita, motivo, formulacion, porque = '' } = d;
  const donde = leerAmbito(d, paginas);
  if (typeof donde === 'string') return donde;
  if (typeof motivo !== 'string' || !Object.hasOwn(MOTIVOS, motivo)) return 'Ese motivo no existe.';
  if (typeof formulacion !== 'string' || !formulacion.trim()) return 'La formulación no puede quedar vacía.';
  if (typeof porque !== 'string') return 'El porqué debe ser un texto.';
  return {
    id: crypto.randomUUID(),
    pagina: donde.pagina.numero,
    cita: ambito === 'pagina' ? '' : (cita as string),
    motivo: motivo as Motivo,
    porque: porque.trim(),
    formulacion: formulacion.trim(),
    contexto: '',
    origen: 'propio',
    estado: 'guion',
    repreguntas: [],
  };
}

// The page and text where the docente asks for preguntas, as a one-page memoria the candidates are checked
// against; or why the ámbito is not valid.
export function ambitoPedido(datos: unknown, paginas: Pagina[]): Pagina | string {
  const donde = leerAmbito((datos ?? {}) as Record<string, unknown>, paginas);
  return typeof donde === 'string' ? donde : { numero: donde.pagina.numero, parrafos: [donde.texto] };
}

// Per request, so the docente chooses calmly instead of sifting a batch.
export const MAX_PREGUNTAS = 3;

// Ligatures (NFKC), soft hyphens, end-of-line hyphens and whitespace differ between how the PDF
// stores the text and how the model quotes it. A hyphen at the end of a line can split a word
// ("algo-" "ritmo") or end a real compound ("machine-" "learning"), so both readings are tried.
// Each normalized character keeps the span [ini, fin) of the original text it comes from,
// so a quote found in the normalized text can be highlighted in the original.
type Caracter = { c: string; ini: number; fin: number };

function normalizarConOrigen(texto: string, unirGuiones: boolean): Caracter[] {
  const chars: Caracter[] = [];
  for (const { segment, index } of new Intl.Segmenter().segment(texto)) {
    for (const c of segment.normalize('NFKC').replace(/\u00AD/g, '').split(''))
      chars.push({ c, ini: index, fin: index + segment.length });
  }
  const espacio = (k: number) => /\s/.test(chars[k]?.c ?? '');
  const letra = (ch: Caracter | undefined) => !!ch && /\p{L}/u.test(ch.c);
  const salida: Caracter[] = [];
  for (let k = 0; k < chars.length; k++) {
    if (espacio(k)) {
      if (salida.length && salida.at(-1)!.c !== ' ') salida.push({ ...chars[k], c: ' ' });
      continue;
    }
    if (chars[k].c === '-' && letra(salida.at(-1)) && espacio(k + 1)) {
      let m = k + 1;
      while (espacio(m)) m++;
      if (letra(chars[m])) {
        if (!unirGuiones) salida.push(chars[k]);
        k = m - 1;
        continue;
      }
    }
    salida.push(chars[k]);
  }
  if (salida.at(-1)?.c === ' ') salida.pop();
  return salida;
}

function normalizar(texto: string, unirGuiones: boolean): string {
  return normalizarConOrigen(texto, unirGuiones)
    .map((ch) => ch.c)
    .join('');
}

// Where the quote starts in the original text, or -1 if it is not there (or empty).
// The offset is the original's, so quotes matched under different normalizations still compare.
function posicion(cita: string, texto: string): number {
  for (const unir of [true, false]) {
    const buscada = normalizar(cita, unir);
    const pagina = normalizarConOrigen(texto, unir);
    const i = buscada ? pagina.map((ch) => ch.c).join('').indexOf(buscada) : -1;
    if (i >= 0) return pagina[i].ini;
  }
  return -1;
}

function estaEn(cita: string, texto: string): boolean {
  return posicion(cita, texto) >= 0;
}

export type EntradaGuion = Pick<Pregunta, 'id' | 'pagina' | 'motivo' | 'porque' | 'contexto' | 'formulacion' | 'repreguntas' | 'hilo' | 'copiaHilo'> & {
  cita?: string;
};

// The preguntas in the guion, in reading order: by page and, within a page, by where the quote is.
// A pregunta de página entera has no quote and goes first on its page.
export function guion(preguntas: Pregunta[], paginas: Pagina[]): EntradaGuion[] {
  const textoDe = new Map(paginas.map((p) => [p.numero, p.parrafos.join(' ')]));
  return preguntas
    .filter((p) => p.estado === 'guion')
    .map((p) => ({ p, inicio: posicion(p.cita, textoDe.get(p.pagina) ?? '') }))
    .sort((a, b) => a.p.pagina - b.p.pagina || a.inicio - b.inicio)
    .map(({ p: { id, pagina, cita, motivo, porque, contexto, formulacion, repreguntas, hilo, copiaHilo } }) => ({
      id,
      pagina,
      ...(cita && { cita }),
      motivo,
      porque,
      contexto,
      formulacion,
      repreguntas,
      ...(hilo && { hilo }),
      ...(copiaHilo && { copiaHilo }),
    }));
}

// A text item of a page as pdf.js gives it: the reader draws one element per item.
export type ItemTexto = { str: string; hasEOL: boolean };
// The characters [desde, hasta) of one item.
export type Tramo = { item: number; desde: number; hasta: number };

// Where a quote is among a page's items. The items are joined as the extraction joins them
// (a space only at the end of a line), so every accepted quote is found.
export function localizarCita(cita: string, items: ItemTexto[]): Tramo[] {
  const posiciones: ({ item: number; offset: number } | undefined)[] = [];
  let texto = '';
  items.forEach((t, item) => {
    texto += t.str;
    for (let offset = 0; offset < t.str.length; offset++) posiciones.push({ item, offset });
    if (t.hasEOL) {
      texto += ' ';
      posiciones.push(undefined);
    }
  });
  for (const unir of [true, false]) {
    const buscada = normalizar(cita, unir);
    const pagina = normalizarConOrigen(texto, unir);
    const i = buscada ? pagina.map((ch) => ch.c).join('').indexOf(buscada) : -1;
    if (i < 0) continue;
    const tramos: Tramo[] = [];
    for (const p of posiciones.slice(pagina[i].ini, pagina[i + buscada.length - 1].fin)) {
      if (!p) continue;
      const ultimo = tramos.at(-1);
      if (ultimo?.item === p.item) ultimo.hasta = p.offset + 1;
      else tramos.push({ item: p.item, desde: p.offset, hasta: p.offset + 1 });
    }
    return tramos;
  }
  return [];
}

// Keeps, in the model's priority order, at most MAX_PREGUNTAS candidates whose quote is really in the memoria.
// The model sometimes gives the page number printed in the footer, or the next page for a quote
// at the end of one, so a pregunta goes on the page nearest to the model's where its quote really is.
// A quote that is already the cita of an existing pregunta (discarded ones included) is left out.
export function aceptarPropuestos(candidatos: PreguntaCandidata[], paginas: Pagina[], existentes: Pregunta[] = []): Pregunta[] {
  const aceptados: Pregunta[] = [];
  const vistas = new Set(existentes.map((p) => normalizar(p.cita, true)));
  for (const c of candidatos) {
    if (aceptados.length === MAX_PREGUNTAS) break;
    const valido =
      Object.hasOwn(MOTIVOS, c.motivo) &&
      [c.cita, c.porque, c.formulacion].every((t) => typeof t === 'string') &&
      !vistas.has(normalizar(c.cita, true));
    const pagina =
      valido &&
      [...paginas]
        .sort((a, b) => Math.abs(a.numero - c.pagina) - Math.abs(b.numero - c.pagina))
        .find((p) => estaEn(c.cita, p.parrafos.join(' ')));
    if (!pagina) continue;
    const { cita, motivo, porque, formulacion } = c;
    vistas.add(normalizar(cita, true));
    aceptados.push({
      id: crypto.randomUUID(),
      pagina: pagina.numero,
      cita,
      motivo,
      porque,
      formulacion,
      contexto: '',
      origen: 'propuesto',
      estado: 'propuesta',
      repreguntas: [],
    });
  }
  return aceptados;
}
