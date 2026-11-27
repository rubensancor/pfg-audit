import { useEffect, useRef, useState } from 'react';
import type { Mensaje } from '../server/chat.ts';
import { MOTIVOS, type EntradaGuion } from '../server/preguntas.ts';
import { MensajeDelHilo } from './Chat.tsx';

// How long the docente stops writing before an apunte is saved.
const ESPERA_MS = 500;
// Every apunte save not yet answered: the sheet waits for them, so it never shows an older apunte than the docente wrote.
let guardando: Promise<unknown> = Promise.resolve();

// The switch between the reading and the modo defensa, in the same place in both.
export function Modo({ defensa, cambiar }: { defensa: boolean; cambiar: (defensa: boolean) => void }) {
  return (
    <div className="modo" role="group" aria-label="Modo">
      <button aria-pressed={!defensa} onClick={() => cambiar(false)}>
        Lectura
      </button>
      <button aria-pressed={defensa} onClick={() => cambiar(true)}>
        Modo defensa
      </button>
    </div>
  );
}

// As GET /guion gives it: the preguntas in the guion in reading order, each with its apunte.
type Hoja = { general: string; preguntas: (EntradaGuion & { apunte: string })[] };

type Props = {
  id: string;
  nombre: string;
  activa?: string;
  activar: (pregunta: EntradaGuion) => void;
  irA: (pagina: number) => void;
  repaso: boolean;
  setRepaso: (repaso: boolean) => void;
};

// «Guion vivo»: the preguntas in the guion with everything the docente prepared, a read-only hilo and an apunte each,
// beside the memoria. Only the apuntes are written here; the preguntas are changed in the reading,
// so the sheet is loaded once on entering.
export function Defensa({ id, nombre, activa, activar, irA, repaso, setRepaso }: Props) {
  const [hoja, setHoja] = useState<Hoja>();
  const [error, setError] = useState(false);

  useEffect(() => {
    guardando
      .then(() => fetch(`/api/memorias/${id}/guion`))
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setHoja, () => setError(true));
  }, [id]);

  return (
    <section className={`izquierda defensa${repaso ? ' en-repaso' : ''}`} aria-label="Modo defensa">
      <label className="repaso no-imprimir">
        <input type="checkbox" checked={repaso} onChange={(e) => setRepaso(e.target.checked)} /> Repaso: solo formulaciones,
        repreguntas y apuntes
      </label>
      <button className="secundario imprimir no-imprimir" onClick={() => print()}>
        Imprimir el guion
      </button>
      <article className="hoja">
        <h2>{nombre}</h2>
        {/* Without the saved apuntes, no box: writing in an empty one would overwrite them. */}
        {error && <p role="alert">No se ha podido recuperar el guion.</p>}
        {hoja && (
          <Apunte
            ruta={`/api/memorias/${id}/apuntes/general`}
            inicial={hoja.general}
            etiqueta="Apunte general"
            filas={3}
            ayuda="La exposición, las preguntas del resto del tribunal, lo que surja…"
          />
        )}
        {hoja?.preguntas.length === 0 && (
          <p className="nota">Aún no hay preguntas en el guion. Las que crees en la lectura, y las propuestas que lleves al guion, aparecerán aquí.</p>
        )}
        {!!hoja?.preguntas.length && (
          <ol>
            {hoja.preguntas.map((p, i) => (
              // Clicking or writing in a pregunta takes the memoria to its cita (tabIndex: a click anywhere focuses it).
              <li key={p.id} tabIndex={-1} className={p.id === activa ? 'activa' : undefined} onFocus={() => activar(p)}>
                <h3>
                  {i + 1} · <i className={`punto m-${p.motivo}`} />
                  {MOTIVOS[p.motivo]} · p. {p.pagina}
                </h3>
                {p.contexto && (
                  <p className="contexto">
                    <span>Contexto</span>
                    {p.contexto}
                  </p>
                )}
                <p className="formulacion">{p.formulacion}</p>
                {p.repreguntas.length > 0 && (
                  <ul className="repreguntas" aria-label="Repreguntas">
                    {p.repreguntas.map((r, j) => (
                      <li key={j}>{r}</li>
                    ))}
                  </ul>
                )}
                {p.cita ? <blockquote>{p.cita}</blockquote> : <p className="porque">Página entera</p>}
                {p.porque && <p className="porque">{p.porque}</p>}
                {p.hilo && <HiloLeido ruta={`/api/memorias/${id}/hilos/${p.hilo}`} irA={irA} />}
                <Apunte
                  ruta={`/api/memorias/${id}/preguntas/${p.id}/apunte`}
                  inicial={p.apunte}
                  etiqueta="Apunte"
                  filas={2}
                  ayuda="Lo que responde el estudiante…"
                />
              </li>
            ))}
          </ol>
        )}
      </article>
    </section>
  );
}

// A pregunta's hilo, folded, to read: no box to write in.
function HiloLeido({ ruta, irA }: { ruta: string; irA: (pagina: number) => void }) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  useEffect(() => {
    fetch(ruta)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((h) => setMensajes(h.mensajes), () => {});
  }, [ruta]);

  if (!mensajes.length) return null;
  return (
    <details className="hilo-leido no-imprimir">
      <summary>
        Hilo · {mensajes.length} {mensajes.length === 1 ? 'mensaje' : 'mensajes'} · solo lectura
      </summary>
      <ol role="log" className="mensajes" aria-label="Hilo de la pregunta">
        {mensajes.map((m, i) => (
          <MensajeDelHilo key={i} m={m} irA={irA} />
        ))}
      </ol>
    </details>
  );
}

type PropsApunte = { ruta: string; inicial: string; etiqueta: string; filas: number; ayuda: string };

// Saved on its own a moment after the docente stops writing, and when they leave the page or the modo defensa.
function Apunte({ ruta, inicial, etiqueta, filas, ayuda }: PropsApunte) {
  const [texto, setTexto] = useState(inicial);
  const [estado, setEstado] = useState<'guardando' | 'guardado' | 'error'>();
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const porGuardar = useRef<string>(undefined);
  // One save after another, so an older text never lands after a newer one.
  const cola = useRef<Promise<unknown>>(Promise.resolve());

  const guardar = useRef(() => {});
  guardar.current = () => {
    clearTimeout(espera.current);
    const pendiente = porGuardar.current;
    if (pendiente === undefined) return;
    porGuardar.current = undefined;
    cola.current = cola.current
      // keepalive: a save sent as the page closes still arrives.
      .then(() => fetch(ruta, { method: 'PUT', keepalive: true, body: JSON.stringify({ texto: pendiente }) }))
      .then(
        (r) => setEstado(!r.ok ? 'error' : porGuardar.current === undefined ? 'guardado' : 'guardando'),
        () => setEstado('error'),
      );
    guardando = Promise.all([guardando, cola.current]);
  };

  // Through the ref, the latest guardar (and its ruta) runs on leaving.
  useEffect(() => {
    const alSalir = () => guardar.current();
    addEventListener('pagehide', alSalir);
    return () => {
      removeEventListener('pagehide', alSalir);
      alSalir();
    };
  }, []);

  return (
    <div className="apunte">
      <label>
        <span className="etiqueta">{etiqueta}</span>
        <textarea
          className="no-imprimir"
          rows={filas}
          value={texto}
          placeholder={ayuda}
          onChange={(e) => {
            setTexto(e.target.value);
            setEstado('guardando');
            porGuardar.current = e.target.value;
            clearTimeout(espera.current);
            espera.current = setTimeout(() => guardar.current(), ESPERA_MS);
          }}
        />
      </label>
      <p className="impreso">{texto}</p>
      <small role="status" className="no-imprimir">
        {estado === 'guardando' && 'Guardando…'}
        {estado === 'guardado' && 'Guardado'}
        {estado === 'error' && 'No se ha podido guardar el apunte.'}
      </small>
    </div>
  );
}
