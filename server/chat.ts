// Chat rules. No Node imports: the reader shares this module.
import type { Pagina } from './extraccion.ts';

// An answer split at its page marks; a mark to a page the memoria doesn't have stays, marked.
export type Parte = string | { pagina: number; existe: boolean };

export type Mensaje =
  | { rol: 'docente'; texto: string; pagina: number; seleccion?: string }
  | { rol: 'chat'; partes: Parte[] };

// conversacion: the Antigravity conversation the next message continues.
export type Chat = { conversacion?: string; mensajes: Mensaje[] };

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
// A conversation started by the v1 was told to answer [hilos p. A-B], and keeps doing so.
export function pedidoDePreguntas(respuesta: string): { marca: string; desde: number; hasta: number } | undefined {
  const m = /\[(?:preguntas|hilos) p\.\s*(\d+)(?:\s*[-–]\s*(\d+))?\]/.exec(respuesta);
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

// The model marks each page it cites as [p. N].
export function partes(respuesta: string, paginas: Pagina[]): Parte[] {
  return respuesta
    .trim()
    .split(/\[p\.\s*(\d+)\]/)
    .map((trozo, i) => (i % 2 ? { pagina: Number(trozo), existe: paginas.some((p) => p.numero === Number(trozo)) } : trozo))
    .filter((p) => p !== '');
}
