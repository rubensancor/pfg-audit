import { spawn } from 'node:child_process';
import type { Pagina } from './extraccion.ts';
import { MAX_HILOS, MOTIVOS, type Hilo, type HiloCandidato } from './hilos.ts';

// carpeta: the memoria's own folder, where agy runs (Antigravity keeps conversations per directory).
// ambito: when the docente asks for hilos on a part of the memoria, with the hilos that already exist
// (discarded included) so the model repeats none.
export type EntradaHilos = {
  paginas: Pagina[];
  carpeta: string;
  ambito?: { pagina: number; texto: string; existentes: Hilo[] };
};

// The only interface the tests replace with a double.
export type Modelo = { proponerHilos(entrada: EntradaHilos): Promise<HiloCandidato[]> };

export function crearModeloAgy(opciones: { modeloHilos: string }): Modelo {
  return {
    async proponerHilos({ paginas, carpeta, ambito }) {
      const salida = await ejecutarAgy({
        carpeta,
        modelo: opciones.modeloHilos,
        mensaje: `${INSTRUCCIONES_HILOS}${ambito ? instruccionesAmbito(ambito) : ''}\n\n${textoPaginado(paginas)}`,
        esquema: ESQUEMA_HILOS,
      });
      return (salida as { hilos: HiloCandidato[] }).hilos;
    },
  };
}

// The model only sees text, each page marked with its PDF page number (the one the reader shows).
export function textoPaginado(paginas: Pagina[]): string {
  return paginas
    .map((p) => `=== Página ${p.numero} ===\n${p.parrafos.length ? p.parrafos.join('\n\n') : '(página sin texto)'}`)
    .join('\n\n');
}

function instruccionesAmbito(ambito: NonNullable<EntradaHilos['ambito']>): string {
  const existentes = ambito.existentes.map((h) => `- [${h.estado}] «${h.cita}» — ${h.pregunta}`).join('\n');
  return `

Esta vez el docente pide hilos solo sobre este texto de la página ${ambito.pagina}. La cita de cada hilo debe estar copiada literalmente dentro de él:
<<<
${ambito.texto}
>>>

Ya existen estos hilos, descartados incluidos. No repitas ninguno ni propongas otro sobre la misma cita:
${existentes || '(ninguno)'}`;
}

const INSTRUCCIONES_HILOS = `Eres un asistente que ayuda a un docente de un tribunal a preparar la defensa de un Proyecto Fin de Grado (PFG). La defensa comprueba el dominio del estudiante: que entiende, justifica y sabe defender lo que dice su memoria.

Debajo tienes el texto de la memoria, página a página. Cada página empieza con una línea «=== Página N ===».

Propón hasta ${MAX_HILOS} hilos: puntos concretos de la memoria donde conviene comprobar el dominio del estudiante. Ordénalos de más a menos revelador: primero los que más dirían del dominio del estudiante.

Cada hilo tiene:
- pagina: el número N de la línea «=== Página N ===» donde está la cita.
- cita: un fragmento copiado literalmente de esa página, sin cambiar ni una palabra, de una o dos frases como mucho.
- motivo: uno de estos:
  - decision: la memoria elige algo frente a otras opciones.
  - afirmacion-sin-respaldo: la memoria afirma algo sin evidencia, cita ni prueba.
  - contradiccion: dos partes de la memoria no casan. Cita una de ellas y menciona la otra, con su página, en el porqué.
  - resultado: una cifra o conclusión que el estudiante debe saber interpretar.
  - explicacion: algo concreto que el estudiante debería poder contar con sus palabras.
  - limite: qué pasa fuera del caso favorable.
- porque: una frase que explica por qué conviene tirar de ese hilo.
- pregunta: una pregunta de apertura que el docente pueda hacer en la defensa.

Reglas:
- Escribe el porqué y la pregunta en el idioma de la memoria.
- Básate solo en el texto de la memoria. No añadas conocimiento general como si lo dijera la memoria.
- Nunca afirmes, sugieras ni estimes que el estudiante ha usado inteligencia artificial o que no es el autor. La defensa comprueba el dominio, no la autoría.
- No califiques la memoria ni propongas notas.
- No propongas repreguntas: solo una pregunta de apertura por hilo.
- No uses herramientas ni leas archivos: todo lo que necesitas está en este mensaje.`;

const ESQUEMA_HILOS = {
  type: 'object',
  properties: {
    hilos: {
      type: 'array',
      maxItems: MAX_HILOS,
      items: {
        type: 'object',
        properties: {
          pagina: { type: 'integer' },
          cita: { type: 'string' },
          motivo: { type: 'string', enum: Object.keys(MOTIVOS) },
          porque: { type: 'string' },
          pregunta: { type: 'string' },
        },
        required: ['pagina', 'cita', 'motivo', 'porque', 'pregunta'],
        additionalProperties: false,
      },
    },
  },
  required: ['hilos'],
  additionalProperties: false,
};

// Minimum permissions for every run: the model gets everything in the message and needs no tools.
const AJUSTES = {
  permissions: {
    deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
  },
};

const LIMITE_MS = 15 * 60 * 1000;

// The memoria text goes through stdin (stream-json input), never as an argument: a long memoria
// exceeds the command-line limit on some systems (about 32 000 characters on Windows).
// Verified with agy 1.5.13: plain --print ignores stdin, so stream-json is required.
async function ejecutarAgy(opciones: { carpeta: string; modelo: string; mensaje: string; esquema: object }): Promise<unknown> {
  const args = [
    '--print=',
    '--model',
    opciones.modelo,
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--json-schema',
    JSON.stringify(opciones.esquema),
    '--settings',
    JSON.stringify(AJUSTES),
  ];
  const proceso = spawn('agy', args, { cwd: opciones.carpeta, timeout: LIMITE_MS });
  let salida = '';
  let errores = '';
  proceso.stdout.on('data', (d) => (salida += d));
  proceso.stderr.on('data', (d) => (errores += d));
  proceso.stdin.end(JSON.stringify({ event: 'user', message: { content: opciones.mensaje } }) + '\n');

  const codigo = await new Promise<number | null>((resolver, rechazar) => {
    proceso.on('error', (e) =>
      rechazar(
        (e as NodeJS.ErrnoException).code === 'ENOENT'
          ? new Error('No se encuentra Antigravity (agy). Instálalo e inicia sesión.')
          : e,
      ),
    );
    proceso.on('close', resolver);
  });

  const resultado = salida
    .split('\n')
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return []; // not an NDJSON event
      }
    })
    .find((e) => e.event === 'result')?.result;
  if (resultado?.status === 'SUCCESS' && resultado.structured_output) return resultado.structured_output;
  const causa = resultado?.error || errores.trim() || (codigo === null ? 'tardó demasiado y se detuvo' : `salió con código ${codigo}`);
  throw new Error(`Antigravity ha fallado: ${causa}`);
}
