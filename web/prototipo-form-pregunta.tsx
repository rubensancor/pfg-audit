// PROTOTIPO, desechable (rama prototipo/form-pregunta): 4 variantes del formulario de pregunta propia,
// sobre el margen real, con ?v=0|A|B|C|D y una barra flotante abajo que solo sale en desarrollo.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { MOTIVOS, type Motivo } from '../server/preguntas.ts';
import { citaDelAmbito, type Crear } from './Margen.tsx';
import './prototipo-form-pregunta.css';

export const VARIANTES = {
  '0': 'Actual',
  A: 'Tarjeta (Liveblocks)',
  B: 'Chips de motivo (Zotero)',
  C: 'Popover junto al texto (Readwise)',
  D: 'Frase + botón doble (Hypothesis/GitHub)',
} as const;
type Clave = keyof typeof VARIANTES;
const CLAVES = Object.keys(VARIANTES) as Clave[];

const leer = (): Clave => {
  const v = new URLSearchParams(location.search).get('v') as Clave | null;
  return import.meta.env.DEV && v && v in VARIANTES ? v : '0';
};
const suscribir = (f: () => void) => {
  addEventListener('popstate', f);
  addEventListener('variante', f);
  return () => {
    removeEventListener('popstate', f);
    removeEventListener('variante', f);
  };
};
export const useVariante = () => useSyncExternalStore(suscribir, leer);
const ir = (v: Clave) => {
  const url = new URL(location.href);
  url.searchParams.set('v', v);
  history.replaceState(null, '', url);
  dispatchEvent(new Event('variante'));
};

export function ConmutadorPrototipo() {
  const v = useVariante();
  const mover = (d: number) => ir(CLAVES[(CLAVES.indexOf(v) + d + CLAVES.length) % CLAVES.length]);
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowLeft') mover(-1);
      if (e.key === 'ArrowRight') mover(1);
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  });
  return (
    <div className="proto-conmutador" role="group" aria-label="Variante del prototipo">
      <button onClick={() => mover(-1)} aria-label="Variante anterior">←</button>
      <span>
        <b>{v}</b> {VARIANTES[v]}
      </span>
      <button onClick={() => mover(1)} aria-label="Variante siguiente">→</button>
    </div>
  );
}

export type PropsForm = {
  pagina: number;
  parrafos: string[];
  fijada: string;
  crear: Crear;
  cerrar: () => void;
  porque?: string;
  nota?: string;
  enfocar?: boolean;
};

// The state every variant shares; only how it is shown changes.
function useForm({ pagina, parrafos, fijada, crear, cerrar, porque: inicial }: PropsForm) {
  const [ambito, setAmbito] = useState(fijada ? 'seleccion' : 'pagina');
  const [parrafo, setParrafo] = useState(0);
  const [motivo, setMotivo] = useState<Motivo>('explicacion');
  const [formulacion, setFormulacion] = useState('');
  const [porque, setPorque] = useState(inicial);
  const [error, setError] = useState<string>();
  const cita = citaDelAmbito(ambito, fijada, parrafos[parrafo]);

  async function enviar(e?: FormEvent, seguir = false) {
    e?.preventDefault();
    if (!formulacion.trim()) return;
    setError(undefined);
    try {
      await crear({ ambito, pagina, cita, motivo, formulacion, ...(porque !== undefined && { porque }) });
      if (seguir) setFormulacion('');
      else cerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido crear la pregunta.');
    }
  }
  // ⌘/Ctrl+Enter crea; Esc cancela.
  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void enviar();
    if (e.key === 'Escape') cerrar();
  };
  const ambitos = [
    ...(fijada ? [['seleccion', 'Selección']] : []),
    ...(parrafos.length ? [['parrafo', 'Párrafo']] : []),
    ['pagina', 'Página'],
  ] as [string, string][];
  return { ambito, setAmbito, parrafo, setParrafo, motivo, setMotivo, formulacion, setFormulacion, porque, setPorque, error, cita, enviar, teclas, ambitos };
}
type F = ReturnType<typeof useForm>;

const Cita = ({ texto, lineas = 1 }: { texto?: string; lineas?: number }) =>
  texto ? (
    <blockquote className="proto-cita" style={{ WebkitLineClamp: lineas }} title={texto}>
      {texto}
    </blockquote>
  ) : null;

function SelectorParrafo({ f, parrafos }: { f: F; parrafos: string[] }) {
  if (f.ambito !== 'parrafo') return null;
  return (
    <select className="proto-parrafo" aria-label="Párrafo" value={f.parrafo} onChange={(e) => f.setParrafo(Number(e.target.value))}>
      {parrafos.map((p, i) => (
        <option key={i} value={i}>
          {p.slice(0, 60)}
        </option>
      ))}
    </select>
  );
}

const Porque = ({ f }: { f: F }) =>
  f.porque === undefined ? null : (
    <textarea className="proto-porque" aria-label="Porqué" placeholder="Porqué (lo que te ayudó a ver el agente)" value={f.porque} onChange={(e) => f.setPorque(e.target.value)} rows={2} />
  );

const Fallo = ({ f }: { f: F }) => (f.error ? <p role="alert">{f.error}</p> : null);

// A: one quiet card — cita in a line, no labels, the motivo and ámbito as small menus in the footer, one primary.
function VarianteA(p: PropsForm) {
  const f = useForm(p);
  return (
    <form className="proto-a" aria-label="Nueva pregunta" onSubmit={(e) => void f.enviar(e)} onKeyDown={f.teclas}>
      {p.nota && <p className="nota">{p.nota}</p>}
      <Cita texto={f.cita} />
      <Porque f={f} />
      <textarea
        value={f.formulacion}
        onChange={(e) => f.setFormulacion(e.target.value)}
        placeholder="Escribe la pregunta…"
        aria-label="Formulación"
        rows={3}
        required
        autoFocus={p.enfocar}
      />
      <SelectorParrafo f={f} parrafos={p.parrafos} />
      <Fallo f={f} />
      <div className="proto-pie">
        <select className={`proto-mini m-${f.motivo}`} aria-label="Motivo" value={f.motivo} onChange={(e) => f.setMotivo(e.target.value as Motivo)}>
          {Object.entries(MOTIVOS).map(([c, n]) => (
            <option key={c} value={c}>
              {n}
            </option>
          ))}
        </select>
        {f.ambitos.length > 1 && (
          <select className="proto-mini" aria-label="Ámbito" value={f.ambito} onChange={(e) => f.setAmbito(e.target.value)}>
            {f.ambitos.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        )}
        <span className="proto-hueco" />
        <button type="button" className="proto-texto" onClick={p.cerrar}>
          Cancelar
        </button>
        <button type="submit" className="proto-enviar" disabled={!f.formulacion.trim()} title="Crear pregunta (⌘↵)">
          Crear
        </button>
      </div>
    </form>
  );
}

// B: the motivo is the first thing chosen, as six coloured chips; the card takes its colour. Ámbito as a segmented control.
function VarianteB(p: PropsForm) {
  const f = useForm(p);
  return (
    <form className={`proto-b m-${f.motivo}`} aria-label="Nueva pregunta" onSubmit={(e) => void f.enviar(e)} onKeyDown={f.teclas}>
      {p.nota && <p className="nota">{p.nota}</p>}
      <div className="proto-chips" role="radiogroup" aria-label="Motivo">
        {Object.entries(MOTIVOS).map(([c, n]) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={f.motivo === c}
            className={`m-${c}`}
            onClick={() => f.setMotivo(c as Motivo)}
          >
            {n}
          </button>
        ))}
      </div>
      {f.ambitos.length > 1 && (
        <div className="proto-segmentos" role="radiogroup" aria-label="Ámbito">
          {f.ambitos.map(([c, n]) => (
            <button key={c} type="button" role="radio" aria-checked={f.ambito === c} onClick={() => f.setAmbito(c)}>
              {n}
            </button>
          ))}
        </div>
      )}
      <SelectorParrafo f={f} parrafos={p.parrafos} />
      <Cita texto={f.cita} lineas={2} />
      <Porque f={f} />
      <textarea
        value={f.formulacion}
        onChange={(e) => f.setFormulacion(e.target.value)}
        placeholder={`Pregunta de ${MOTIVOS[f.motivo].toLowerCase()}…`}
        aria-label="Formulación"
        rows={3}
        required
        autoFocus={p.enfocar}
      />
      <Fallo f={f} />
      <div className="proto-pie">
        <small className="proto-pista">⌘↵ crea · Esc cancela</small>
        <span className="proto-hueco" />
        <button type="button" className="proto-texto" onClick={p.cerrar}>
          Cancelar
        </button>
        <button type="submit" className="proto-enviar" disabled={!f.formulacion.trim()}>
          Crear pregunta
        </button>
      </div>
    </form>
  );
}

// Where the popover goes: under the selection still on the page, if there is one.
function junto() {
  const sel = document.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return undefined;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  if (!r.width) return undefined;
  return { top: Math.min(r.bottom + 8, innerHeight - 150), left: Math.max(8, Math.min(r.left, innerWidth - 400)) };
}

// C: a small dark popover beside the text, like a note on a highlight; one field, the motivo as a cycling pill.
function VarianteC(p: PropsForm) {
  const f = useForm(p);
  const [donde] = useState(junto);
  const campo = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = campo.current;
    if (t) (t.style.height = 'auto'), (t.style.height = `${t.scrollHeight}px`);
  }, [f.formulacion]);
  const claves = Object.keys(MOTIVOS) as Motivo[];
  const siguiente = () => f.setMotivo(claves[(claves.indexOf(f.motivo) + 1) % claves.length]);
  const forma = (
    <form
      className={`proto-c m-${f.motivo}${donde ? ' flota' : ''}`}
      style={donde}
      aria-label="Nueva pregunta"
      onSubmit={(e) => void f.enviar(e)}
      onKeyDown={(e) => {
        // Enter crea, Mayús+Enter salta de línea.
        if (e.key === 'Enter' && !e.shiftKey && e.target === campo.current) void f.enviar(e);
        else f.teclas(e);
      }}
    >
      {p.nota && <p className="nota">{p.nota}</p>}
      {!donde && <Cita texto={f.cita} />}
      <Porque f={f} />
      <textarea
        ref={campo}
        value={f.formulacion}
        onChange={(e) => f.setFormulacion(e.target.value)}
        placeholder="¿Qué le preguntarías?"
        aria-label="Formulación"
        rows={1}
        required
        autoFocus
      />
      <SelectorParrafo f={f} parrafos={p.parrafos} />
      <Fallo f={f} />
      <div className="proto-pie">
        <button type="button" className="proto-pastilla" onClick={siguiente} title="Cambiar motivo">
          <i /> {MOTIVOS[f.motivo]}
        </button>
        {f.ambitos.length > 1 && (
          <button
            type="button"
            className="proto-texto"
            onClick={() => f.setAmbito(f.ambitos[(f.ambitos.findIndex(([c]) => c === f.ambito) + 1) % f.ambitos.length][0])}
            title="Cambiar ámbito"
          >
            sobre {f.ambitos.find(([c]) => c === f.ambito)![1].toLowerCase()}
          </button>
        )}
        <span className="proto-hueco" />
        <button type="button" className="proto-texto" onClick={p.cerrar}>
          Cancelar
        </button>
        <button type="submit" className="proto-enviar" disabled={!f.formulacion.trim()}>
          Guardar
        </button>
      </div>
    </form>
  );
  return donde ? createPortal(forma, document.body) : forma;
}

// D: the settings read as one sentence above the field; a split button keeps «create and write another» a click away.
function VarianteD(p: PropsForm) {
  const f = useForm(p);
  return (
    <form className="proto-d" aria-label="Nueva pregunta" onSubmit={(e) => void f.enviar(e)} onKeyDown={f.teclas}>
      {p.nota && <p className="nota">{p.nota}</p>}
      <p className="proto-frase">
        Pregunta de{' '}
        <select className={`m-${f.motivo}`} aria-label="Motivo" value={f.motivo} onChange={(e) => f.setMotivo(e.target.value as Motivo)}>
          {Object.entries(MOTIVOS).map(([c, n]) => (
            <option key={c} value={c}>
              {n.toLowerCase()}
            </option>
          ))}
        </select>{' '}
        sobre{' '}
        <select aria-label="Ámbito" value={f.ambito} onChange={(e) => f.setAmbito(e.target.value)} disabled={f.ambitos.length < 2}>
          {f.ambitos.map(([c, n]) => (
            <option key={c} value={c}>
              {c === 'pagina' ? `la página ${p.pagina}` : `${c === 'seleccion' ? 'la selección' : 'el párrafo'}`}
            </option>
          ))}
        </select>
      </p>
      <SelectorParrafo f={f} parrafos={p.parrafos} />
      <Cita texto={f.cita} lineas={2} />
      <Porque f={f} />
      <div className="proto-caja">
        <textarea
          value={f.formulacion}
          onChange={(e) => f.setFormulacion(e.target.value)}
          placeholder="Escribe la pregunta…"
          aria-label="Formulación"
          rows={3}
          required
          autoFocus={p.enfocar}
        />
        <div className="proto-pie">
          <small className="proto-pista">⌘↵</small>
          <span className="proto-hueco" />
          <button type="button" className="proto-texto" onClick={p.cerrar}>
            Cancelar
          </button>
          <span className="proto-doble">
            <button type="submit" className="proto-enviar" disabled={!f.formulacion.trim()}>
              Crear pregunta
            </button>
            <button type="button" className="proto-enviar" popoverTarget="proto-mas" aria-label="Más formas de crear">
              ▾
            </button>
          </span>
          <div id="proto-mas" className="pop menu" popover="auto">
            <button popoverTarget="proto-mas" popoverTargetAction="hide" onClick={() => void f.enviar(undefined, true)}>
              Crear y escribir otra sobre lo mismo
            </button>
          </div>
        </div>
      </div>
      <Fallo f={f} />
    </form>
  );
}

export const VARIANTES_FORM = { A: VarianteA, B: VarianteB, C: VarianteC, D: VarianteD };
