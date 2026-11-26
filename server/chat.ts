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

// The model marks each page it cites as [p. N].
export function partes(respuesta: string, paginas: Pagina[]): Parte[] {
  return respuesta
    .trim()
    .split(/\[p\.\s*(\d+)\]/)
    .map((trozo, i) => (i % 2 ? { pagina: Number(trozo), existe: paginas.some((p) => p.numero === Number(trozo)) } : trozo))
    .filter((p) => p !== '');
}
