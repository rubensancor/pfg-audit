// Domain rules for hilos. No Node imports: the reader shares this module.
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

// A hilo as the model proposes it, before it is checked.
export type HiloCandidato = { pagina: number; cita: string; motivo: Motivo; porque: string; pregunta: string };

export type Hilo = HiloCandidato & {
  id: string;
  origen: 'propuesto' | 'propio';
  estado: 'pendiente' | 'elegido' | 'descartado';
};

export type Generacion = { estado: 'generando' } | { estado: 'lista' } | { estado: 'fallida'; error: string };

export const MAX_HILOS = 10;

// Ligatures (NFKC), soft hyphens, end-of-line hyphens and whitespace differ between how the PDF
// stores the text and how the model quotes it. A hyphen at the end of a line can split a word
// ("algo-" "ritmo") or end a real compound ("machine-" "learning"), so both readings are tried.
function normalizar(texto: string, unirGuiones: boolean): string {
  return texto
    .normalize('NFKC')
    .replace(/\u00AD/g, '')
    .replace(/(\p{L})-\s+(\p{L})/gu, unirGuiones ? '$1$2' : '$1-$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function estaEn(cita: string, texto: string): boolean {
  return [true, false].some((unir) => {
    const buscada = normalizar(cita, unir);
    return buscada !== '' && normalizar(texto, unir).includes(buscada);
  });
}

// Keeps, in the model's priority order, at most 10 candidates whose quote is really on their page.
export function aceptarPropuestos(candidatos: HiloCandidato[], paginas: Pagina[]): Hilo[] {
  const aceptados: Hilo[] = [];
  for (const c of candidatos) {
    if (aceptados.length === MAX_HILOS) break;
    const pagina = paginas.find((p) => p.numero === c.pagina);
    const valido =
      pagina &&
      Object.hasOwn(MOTIVOS, c.motivo) &&
      [c.cita, c.porque, c.pregunta].every((t) => typeof t === 'string') &&
      estaEn(c.cita, pagina.parrafos.join(' '));
    if (!valido) continue;
    const { pagina: numero, cita, motivo, porque, pregunta } = c;
    aceptados.push({
      id: crypto.randomUUID(),
      pagina: numero,
      cita,
      motivo,
      porque,
      pregunta,
      origen: 'propuesto',
      estado: 'pendiente',
    });
  }
  return aceptados;
}
