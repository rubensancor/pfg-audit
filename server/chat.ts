// Chat rules. No Node imports: the reader shares this module.
import type { Pagina } from './extraccion.ts';
import type { CausaFallo } from './modelo.ts';
import { leerAmbito, type Pregunta } from './preguntas.ts';

// An answer split at its page marks; a mark to a page the memoria doesn't have stays, marked.
// hasta: the last page of a range ([p. 22-23]), which leads to its first one.
export type Parte = string | { pagina: number; hasta?: number; existe: boolean };

// A page mark as the reader shows it: 22 or 22–23.
export const paginasDeCita = (c: Exclude<Parte, string>) => (c.hasta ? `${c.pagina}–${c.hasta}` : `${c.pagina}`);

export type Mensaje =
  | { rol: 'docente'; texto: string; pagina: number; seleccion?: string }
  // fallo: why the preguntas it asked for couldn't be proposed, for the informe de problemas.
  | { rol: 'chat'; partes: Parte[]; fallo?: { causa: CausaFallo; detalle: string } };

// The part of the memoria a hilo is about, fixed when it opens. A page-wide one has no cita.
export type AmbitoHilo = { tipo: 'seleccion' | 'parrafo' | 'pagina'; pagina: number; cita: string };

// A conversation with the chat; without ámbito, about the whole memoria.
// conversacion: the Antigravity conversation the next message continues. pregunta: the one it was opened on, if any.
export type Hilo = { id: string; titulo: string; ambito?: AmbitoHilo; pregunta?: string; conversacion?: string; mensajes: Mensaje[] };

// What the list of hilos shows of each one.
export type ResumenHilo = Pick<Hilo, 'id' | 'titulo' | 'ambito'>;

const LARGO_TITULO = 60;

// The start of the hilo's first message, cut at a word. The model is never asked for one.
export function tituloDe(texto: string): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  if (limpio.length <= LARGO_TITULO) return limpio;
  const corte = limpio.slice(0, LARGO_TITULO);
  const espacio = corte.lastIndexOf(' ');
  return `${espacio > 0 ? corte.slice(0, espacio) : corte}…`;
}

// The ámbito a hilo opens on, sent like a pregunta's (ambito, pagina, cita), or why it is not valid.
export function leerAmbitoHilo(datos: Record<string, unknown>, paginas: Pagina[]): AmbitoHilo | string {
  const donde = leerAmbito(datos, paginas);
  if (typeof donde === 'string') return donde;
  const tipo = datos.ambito as AmbitoHilo['tipo'];
  return { tipo, pagina: donde.pagina.numero, cita: tipo === 'pagina' ? '' : (datos.cita as string) };
}

// A hilo opened on a pregunta or an anotación is about its cita or, without one, its page.
export const ambitoDePregunta = ({ pagina, cita }: Pick<Pregunta, 'pagina' | 'cita'>): AmbitoHilo => ({ tipo: cita ? 'seleccion' : 'pagina', pagina, cita });

// A hilo opened and left without messages has no title yet: numbered by its place among all hilos, so two don't look alike.
// shortcut (PROTOTIPO): the number shifts when an earlier hilo is deleted; a stored número would keep it.
export function tituloVisible(hilo: ResumenHilo, todos: ResumenHilo[] = []): string {
  if (hilo.titulo) return hilo.titulo;
  const n = todos.findIndex((h) => h.id === hilo.id) + 1;
  return n ? `Hilo nuevo #${n}` : 'Hilo nuevo';
}

// The model names the hilo in its first answer with [título: …]; the mark never reaches the docente.
export function extraerTitulo(respuesta: string): { texto: string; titulo?: string } {
  const m = /\[t[ií]tulo:\s*([^\]]+)\]/i.exec(respuesta);
  return m ? { texto: respuesta.replace(m[0], '').trim(), titulo: m[1].trim() } : { texto: respuesta };
}

// What a hilo is about, in a few words.
export function describirAmbito(ambito?: AmbitoHilo): string {
  if (!ambito) return 'Toda la memoria';
  if (ambito.tipo === 'pagina') return `Página ${ambito.pagina}`;
  const cita = ambito.cita.length > 50 ? `${ambito.cita.slice(0, 50)}…` : ambito.cita;
  return `Página ${ambito.pagina} · «${cita}»`;
}

// A hilo's new title, or why it is not valid.
export function leerTitulo(datos: unknown): { titulo: string } | string {
  const { titulo } = (datos ?? {}) as Record<string, unknown>;
  if (typeof titulo !== 'string' || !titulo.trim()) return 'El título no puede quedar vacío.';
  return { titulo: titulo.replace(/\s+/g, ' ').trim() };
}

// The docente's message as sent to the API, or why it is not valid.
export function leerMensaje(datos: unknown, paginas: Pagina[]): Extract<Mensaje, { rol: 'docente' }> | string {
  const { mensaje, pagina, seleccion } = (datos ?? {}) as Record<string, unknown>;
  if (typeof mensaje !== 'string' || !mensaje.trim()) return 'El mensaje no puede estar vacío.';
  if (!paginas.some((p) => p.numero === pagina)) return 'Esa página no existe.';
  if (seleccion !== undefined && typeof seleccion !== 'string') return 'La selección debe ser un texto.';
  const texto = mensaje.trim();
  return seleccion?.trim() ? { rol: 'docente', texto, pagina: pagina as number, seleccion: seleccion.trim() } : { rol: 'docente', texto, pagina: pagina as number };
}

// When the docente asks for preguntas, the model answers with [preguntas p. A-B] (or [preguntas p. A]) instead of writing them.
export function pedidoDePreguntas(respuesta: string): { marca: string; desde: number; hasta: number } | undefined {
  const m = /\[preguntas p\.\s*(\d+)(?:\s*[-–]\s*(\d+))?\]/.exec(respuesta);
  if (!m) return undefined;
  const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
  return { marca: m[0], desde: Math.min(a, b), hasta: Math.max(a, b) };
}

// What replaces the mark in the answer: what came of the request for preguntas on those pages.
export function avisoDePreguntas(desde: number, hasta: number, resultado: number | Error): string {
  const paginas = desde === hasta ? `[p. ${desde}]` : `[p. ${desde}]–[p. ${hasta}]`;
  if (resultado instanceof Error) return `No he podido proponer preguntas sobre ${paginas}: ${resultado.message}`;
  if (!resultado) return `No he encontrado preguntas nuevas sobre ${paginas}.`;
  return `He propuesto ${resultado} ${resultado === 1 ? 'pregunta nueva' : 'preguntas nuevas'} sobre ${paginas}.`;
}

// The model marks each page it cites as [p. N], and sometimes a range as [p. N-M].
export function partes(respuesta: string, paginas: Pagina[]): Parte[] {
  return respuesta
    .split(/\[p\.\s*(\d+(?:\s*[-–]\s*\d+)?)\]/)
    .map((trozo, i) => {
      if (i % 2 === 0) return trozo;
      const [pagina, hasta] = trozo.split(/\s*[-–]\s*/).map(Number);
      const existe = paginas.some((p) => p.numero === pagina);
      return hasta > pagina ? { pagina, hasta, existe } : { pagina, existe };
    })
    .filter((p) => p !== '');
}

// Answers saved before ranges were marks keep them as text; marking their text again finds them.
export const marcarRangos = (m: Mensaje, paginas: Pagina[]): Mensaje =>
  m.rol === 'chat' ? { ...m, partes: m.partes.flatMap((p) => (typeof p === 'string' ? partes(p, paginas) : [p])) } : m;
