import { createContext, useEffect, useState, type CSSProperties } from 'react';

// ancla: the data-recorrido of the element the step points at. mensaje: written for the docente in the hilo they open.
type Paso = { ancla: string; titulo: string; texto: string; mensaje?: string };

export const PASOS: Paso[] = [
  {
    ancla: 'paginas',
    titulo: 'Selecciona un texto',
    texto: 'Arrastra el ratón sobre una frase de la memoria. Junto a ella aparece una barra con lo que puedes hacer con ese texto.',
  },
  {
    ancla: 'barra',
    titulo: 'Pide preguntas',
    texto: 'Pulsa «Preguntar al agente». Se abre un hilo sobre el texto con el mensaje ya escrito: envíalo, y las preguntas que proponga el agente aparecen en el margen.',
    mensaje: 'Dame preguntas sobre este texto.',
  },
  {
    ancla: 'margen',
    titulo: 'Lleva una al guion',
    texto: 'Elige una de las preguntas propuestas del margen y pulsa «Al guion». El guion es lo que preguntarás en la defensa; las que no te sirvan, descártalas.',
  },
  {
    ancla: 'chat',
    titulo: 'Abre un hilo sobre la memoria',
    texto: 'Pulsa + para abrir un hilo sobre toda la memoria y envía el mensaje, que ya viene escrito. El agente responde citando las páginas: púlsalas para ir a ellas.',
    mensaje: '¿Qué dice la memoria sobre el recuento de los animales?',
  },
  {
    ancla: 'anotacion',
    titulo: 'Mira la anotación',
    texto: 'Una anotación es un texto de la memoria que marcas para fijarte en él, con un comentario tuyo si quieres. Sale en el margen y en el guion de la defensa. Para crear otra, selecciona un texto y pulsa «Anotar».',
  },
  {
    ancla: 'defensa',
    titulo: 'Entra en el modo defensa',
    texto: 'Pulsa el atril. Verás el guion en orden de lectura, con sitio para tus apuntes: es lo que tendrás delante en la defensa.',
  },
  {
    ancla: 'inicio',
    titulo: 'Vuelve al inicio',
    texto: 'Pulsa el birrete para volver a la lista de memorias, y así no la dejas abierta. La memoria de ejemplo sigue ahí para cuando quieras practicar.',
  },
];

// What the current step has written for the next hilo, if anything.
export const MensajeDelRecorrido = createContext<string | undefined>(undefined);

const ANCHO = 320;
const MARGEN = 16;

// Where the card goes: under the element, or over it if there is no room; inside, at its foot, if it fills the window.
function lugar(r: DOMRect | undefined): CSSProperties {
  if (!r) return { bottom: MARGEN * 2, left: (window.innerWidth - ANCHO) / 2 };
  const left = Math.max(MARGEN, Math.min(r.left + r.width / 2 - ANCHO / 2, window.innerWidth - ANCHO - MARGEN));
  if (r.height > window.innerHeight * 0.5) return { bottom: Math.max(MARGEN, window.innerHeight - r.bottom + MARGEN * 4), left };
  if (r.bottom + 220 < window.innerHeight) return { top: r.bottom + 10, left };
  return { bottom: window.innerHeight - r.top + 10, left };
}

// The recorrido's card, beside what each step points at. Not a modal: the docente does what it says on the tool.
export function Recorrido({ paso, pasar, cerrar }: { paso: number; pasar: () => void; cerrar: () => void }) {
  const { ancla, titulo, texto } = PASOS[paso];
  const ultimo = paso === PASOS.length - 1;
  const [caja, setCaja] = useState<DOMRect>();

  // Looked for again and again: the element comes and goes (the bar, with the selection) and moves with the scroll.
  // shortcut: polls every 200 ms; switch to observers if it ever shows in a profile.
  useEffect(() => {
    let actual: Element | null = null;
    const buscar = () => {
      const el = document.querySelector(`[data-recorrido="${ancla}"]`);
      if (el !== actual) {
        actual?.removeAttribute('data-recorrido-actual');
        el?.setAttribute('data-recorrido-actual', '');
        el?.scrollIntoView({ block: 'nearest' });
        actual = el;
      }
      setCaja(el?.getBoundingClientRect());
    };
    buscar();
    const intervalo = setInterval(buscar, 200);
    return () => {
      clearInterval(intervalo);
      actual?.removeAttribute('data-recorrido-actual');
    };
  }, [ancla]);

  return (
    <div
      role="dialog"
      aria-label="Recorrido"
      className="recorrido no-imprimir"
      style={{ ...lugar(caja), width: ANCHO }}
      // Its buttons mustn't drop the text the docente selected.
      onMouseDown={(e) => e.preventDefault()}
    >
      <small>
        Paso {paso + 1} de {PASOS.length}
      </small>
      <h2>{titulo}</h2>
      <p>{texto}</p>
      <div className="acciones">
        {!ultimo && (
          <button className="secundario" onClick={cerrar}>
            Saltar
          </button>
        )}
        <button className="principal" onClick={ultimo ? cerrar : pasar}>
          {ultimo ? 'Volver al inicio' : 'Siguiente'}
        </button>
      </div>
    </div>
  );
}
