// Domain rules for anotaciones. No Node imports: the reader shares this module.
import type { Pagina } from './extraccion.ts';
import { leerAmbito } from './preguntas.ts';

// A text the docente selects while reading, with their comment if they want one. Never a pregunta:
// it is not sent to the model and goes to the guion without an apunte, but it can become a pregunta propia.
// hilo: the one opened on it, which goes with it when it becomes a pregunta.
export type Anotacion = { id: string; pagina: number; cita: string; comentario: string; hilo?: string };

// A comentario as the docente sends it, or why it is not valid. Absent, it is empty.
export function leerComentario(comentario: unknown = ''): string | { error: string } {
  return typeof comentario === 'string' ? comentario.trim() : { error: 'El comentario debe ser un texto.' };
}

// An anotación as the docente sends it: always on a selection, whose text is its cita.
export function crearAnotacion(datos: unknown, paginas: Pagina[]): Anotacion | string {
  const d = (datos ?? {}) as Record<string, unknown>;
  const donde = leerAmbito({ ...d, ambito: 'seleccion' }, paginas);
  if (typeof donde === 'string') return donde;
  const comentario = leerComentario(d.comentario);
  if (typeof comentario !== 'string') return comentario.error;
  return { id: crypto.randomUUID(), pagina: donde.pagina.numero, cita: d.cita as string, comentario };
}
