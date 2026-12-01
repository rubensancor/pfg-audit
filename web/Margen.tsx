import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { describirAmbito, tituloDe, tituloVisible, type Mensaje, type ResumenHilo } from '../server/chat.ts';
import { TarjetaAnotacion, type Anotaciones } from './Anotaciones.tsx';
import type { Anotacion } from '../server/anotaciones.ts';
import { seccionDe, type Marcador } from './Indice.tsx';
import { Texto } from './Texto.tsx';
import type { Borrador } from '../server/modelo.ts';
import { MOTIVOS, type CambiosPregunta, type Pregunta, type Motivo } from '../server/preguntas.ts';

export type Estado = { preguntas: Pregunta[] };

// Discarded preguntas stay out of the reading so they don't distract it.
export const preguntasDeLaPagina = (estado: Estado | undefined, pagina: number) =>
  estado?.preguntas.filter((p) => p.pagina === pagina && p.estado !== 'descartada') ?? [];

// A pregunta propia as the reader sends it. hilo: the hilo it comes from; anotacion: the one it takes the place of.
export type DatosPregunta = {
  ambito: string;
  pagina: number;
  cita?: string;
  motivo: Motivo;
  formulacion: string;
  porque?: string;
  hilo?: string;
  anotacion?: string;
};
export type Crear = (datos: DatosPregunta) => Promise<void>;
export type Pedir = (cuerpo: unknown) => Promise<void>;
export type Cambiar = (pregunta: Pregunta, cambios: CambiosPregunta) => Promise<void>;
export type Borrar = (pregunta: Pregunta) => Promise<void>;
export type PedirBorrador = (pregunta: Pregunta) => Promise<Borrador>;

// What the server answers at url, asked for again every 2 s until it does; leer takes what is kept from its body.
export function useReintentado<T>(url: string, leer: (cuerpo: unknown) => T = (cuerpo) => cuerpo as T) {
  const [valor, setValor] = useState<T>();

  useEffect(() => {
    let activo = true;
    let temporizador: ReturnType<typeof setTimeout>;
    const consultar = async () => {
      const res = await fetch(url).catch(() => undefined);
      if (!activo) return;
      if (res?.ok) setValor(leer(await res.json()));
      else temporizador = setTimeout(consultar, 2000);
    };
    void consultar();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, [url]);

  return [valor, setValor] as const;
}

// The memoria's preguntas, retried until the server answers.
// alCambiarEstado lets the list of memorias recount the preguntas in the guion.
export function usePreguntas(id: string, alCambiarEstado: () => void) {
  const [estado, setEstado] = useReintentado<Estado>(`/api/memorias/${id}/preguntas`);

  const cambiar: Cambiar = async (pregunta, cambios) => {
    const res = await fetch(`/api/memorias/${id}/preguntas/${pregunta.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambios),
    });
    const cuerpo = await res.json();
    if (!res.ok) throw new Error(cuerpo.error);
    setEstado((e) => e && { ...e, preguntas: e.preguntas.map((p) => (p.id === cuerpo.id ? cuerpo : p)) });
    if (cambios.estado) alCambiarEstado();
  };

  const crear: Crear = async (cuerpo) => {
    const res = await fetch(`/api/memorias/${id}/preguntas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const pregunta = await res.json();
    if (!res.ok) throw new Error(pregunta.error);
    setEstado((e) => e && { ...e, preguntas: [...e.preguntas, pregunta] });
    // Born in the guion (ADR 0005).
    alCambiarEstado();
  };

  // A pregunta propia the docente no longer wants, with its apunte.
  const borrar: Borrar = async (pregunta) => {
    const res = await fetch(`/api/memorias/${id}/preguntas/${pregunta.id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error((await res.json()).error);
    setEstado((e) => e && { ...e, preguntas: e.preguntas.filter((p) => p.id !== pregunta.id) });
    alCambiarEstado();
  };

  // The model's answer takes a while, so the caller shows that it is waiting.
  const pedir: Pedir = async (cuerpo) => {
    const res = await fetch(`/api/memorias/${id}/preguntas/proponer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const nuevos = await res.json();
    if (!res.ok) throw new Error(nuevos.error);
    anadir(nuevos);
  };

  // The model's borrador of a pregunta's formulación and contexto, not saved.
  const borrador: PedirBorrador = async (pregunta) => {
    const res = await fetch(`/api/memorias/${id}/preguntas/${pregunta.id}/borrador`, { method: 'POST' });
    const cuerpo = await res.json();
    if (!res.ok) throw new Error(cuerpo.error);
    return cuerpo;
  };

  // Preguntas created elsewhere, such as those asked for in the chat.
  const anadir = (nuevos: Pregunta[]) => setEstado((e) => e && { ...e, preguntas: [...e.preguntas, ...nuevos] });

  // A hilo opened on a pregunta is linked to it.
  const ligar = (pregunta: string, hilo: string) =>
    setEstado((e) => e && { ...e, preguntas: e.preguntas.map((p) => (p.id === pregunta ? { ...p, hilo } : p)) });

  return { estado, cambiar, crear, borrar, pedir, borrador, anadir, ligar };
}

const ORIGENES = { propuesto: 'Propuesta', propio: 'Propia' } as const;

// cumple: the preguntas a filter shows; anotaciones, hilos: whether it shows the anotaciones and the hilos' marks.
// «Todas» shows everything but the descartadas: they are only seen on their own filter.
const ninguna = () => false;
const FILTROS = {
  todas: { nombre: 'Todas', cumple: (p: Pregunta) => p.estado !== 'descartada', anotaciones: true, hilos: true },
  guion: { nombre: 'En el guion', cumple: (p: Pregunta) => p.estado === 'guion', anotaciones: false, hilos: false },
  propuesta: { nombre: 'Propuestas', cumple: (p: Pregunta) => p.estado === 'propuesta', anotaciones: false, hilos: false },
  anotaciones: { nombre: 'Anotaciones', cumple: ninguna, anotaciones: true, hilos: false },
  hilos: { nombre: 'Hilos', cumple: ninguna, anotaciones: false, hilos: true },
  descartada: { nombre: 'Descartadas', cumple: (p: Pregunta) => p.estado === 'descartada', anotaciones: false, hilos: false },
} as const;

// The docente's form for the formulacion, the contexto and the repreguntas. A borrador from the model fills
// the formulacion and the contexto; discarded, they go back to what the docente had before asking, saved or not.
function Edicion({
  pregunta,
  cambiar,
  borrador,
  cerrar,
}: {
  pregunta: Pregunta;
  cambiar: Cambiar;
  borrador: PedirBorrador;
  cerrar: () => void;
}) {
  const [formulacion, setFormulacion] = useState(pregunta.formulacion);
  const [contexto, setContexto] = useState(pregunta.contexto);
  const [repreguntas, setRepreguntas] = useState(pregunta.repreguntas);
  const [redactando, setRedactando] = useState(false);
  // What the boxes had before the first borrador; set while a borrador is shown.
  const [antes, setAntes] = useState<{ formulacion: string; contexto: string }>();
  const [error, setError] = useState<string>();

  async function pedirBorrador() {
    setRedactando(true);
    setError(undefined);
    const previo = antes ?? { formulacion, contexto };
    try {
      const b = await borrador(pregunta);
      setFormulacion(b.formulacion);
      setContexto(b.contexto);
      setAntes(previo);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido redactar el borrador.');
    }
    setRedactando(false);
  }

  function descartarBorrador() {
    setFormulacion(antes!.formulacion);
    setContexto(antes!.contexto);
    setAntes(undefined);
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    try {
      await cambiar(pregunta, { formulacion, contexto, repreguntas });
      cerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se han podido guardar los cambios.');
    }
  }

  return (
    <form className="edicion" onSubmit={(e) => void guardar(e)}>
      <div className="acciones">
        <button type="button" disabled={redactando} onClick={() => void pedirBorrador()}>
          Pedir un borrador
        </button>
        {antes && (
          <button type="button" onClick={descartarBorrador}>
            Descartar el borrador
          </button>
        )}
      </div>
      {redactando && <p role="status" className="nota">Redactando el borrador…</p>}
      <label>
        Contexto
        <textarea value={contexto} onChange={(e) => setContexto(e.target.value)} />
      </label>
      <label>
        Formulación
        <textarea value={formulacion} onChange={(e) => setFormulacion(e.target.value)} required />
      </label>
      {repreguntas.map((r, i) => (
        <div key={i} className="repregunta">
          <label>
            Repregunta {i + 1}
            <textarea
              value={r}
              onChange={(e) => setRepreguntas(repreguntas.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </label>
          <button type="button" onClick={() => setRepreguntas(repreguntas.filter((_, j) => j !== i))}>
            Quitar repregunta {i + 1}
          </button>
        </div>
      ))}
      <button type="button" onClick={() => setRepreguntas([...repreguntas, ''])}>
        Añadir repregunta
      </button>
      {error && <p role="alert">{error}</p>}
      <div className="acciones">
        <button type="submit">Guardar</button>
        <button type="button" onClick={cerrar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// The cita a form sends for the ámbito chosen: the selection fixed when it opened, the paragraph
// chosen, or none for a page or the whole memoria.
export function citaDelAmbito(ambito: string, fijada: string, parrafo: string | undefined): string | undefined {
  if (ambito === 'seleccion') return fijada;
  if (ambito === 'parrafo') return parrafo;
  return undefined;
}

// The docente's button for a pregunta propia on the whole page, and its form; any text selected is not its cita.
function NuevaPregunta({ pagina, crear }: { pagina: number; crear: Crear }) {
  const [abierta, setAbierta] = useState(false);

  if (!abierta) return <button onClick={() => setAbierta(true)}>Nueva pregunta</button>;
  return <FormPregunta pagina={pagina} fijada="" crear={crear} cerrar={() => setAbierta(false)} />;
}

// A choice shown as a pill naming what is chosen; pressing it opens the options in a menu (a native popover).
function Eleccion<T extends string>({
  nombre,
  opciones,
  valor,
  elegir,
  marca,
}: {
  nombre: string;
  opciones: [T, string][];
  valor: T;
  elegir: (valor: T) => void;
  // The class that gives an option its colour, if options have one.
  marca?: (valor: T) => string;
}) {
  const id = useId();
  const elegida = opciones.find(([clave]) => clave === valor)?.[1];
  return (
    <>
      <button type="button" className={`pastilla ${marca?.(valor) ?? ''}`} popoverTarget={id} aria-label={`${nombre}: ${elegida}`}>
        {marca && <i className="punto" />}
        {elegida} <span aria-hidden="true">▾</span>
      </button>
      <div id={id} className="pop menu eleccion" popover="auto" role="menu" aria-label={nombre}>
        {opciones.map(([clave, texto]) => (
          <button
            key={clave}
            type="button"
            role="menuitemradio"
            aria-checked={clave === valor}
            className={marca?.(clave)}
            popoverTarget={id}
            popoverTargetAction="hide"
            onClick={() => elegir(clave)}
          >
            {marca && <i className="punto" />}
            {texto}
          </button>
        ))}
      </div>
    </>
  );
}

// Where a floating form goes: under the last line of the text it is on that is in view, kept inside the window.
function bajo(rango: Range, form: HTMLElement | null) {
  const caja = rango.getBoundingClientRect();
  const vistas = [...rango.getClientRects()].filter((l) => l.width && l.bottom > 0 && l.top < window.innerHeight);
  const r = { left: caja.left, bottom: vistas.at(-1)?.bottom ?? caja.bottom };
  const alto = form?.offsetHeight ?? 120;
  const ancho = form?.offsetWidth ?? 384;
  return {
    top: Math.max(8, Math.min(r.bottom + 8, window.innerHeight - alto - 8)),
    left: Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8)),
  };
}

// The form of a pregunta propia. fijada: the selection it is on, its ámbito; without one, it is on the page.
// porque: shown to edit only when given, as an anotación's comentario is.
// junto: opened on the text selected on the pages, it floats under it and follows it as they scroll;
// otherwise, or once that text is gone, it stays where it is rendered.
export function FormPregunta({
  pagina,
  fijada,
  crear,
  cerrar,
  porque: inicial,
  nota,
  enfocar,
  junto,
}: {
  pagina: number;
  fijada: string;
  crear: Crear;
  cerrar: () => void;
  porque?: string;
  nota?: string;
  // Focus on the formulación, the one thing left to write.
  enfocar?: boolean;
  junto?: boolean;
}) {
  const ambito = fijada ? 'seleccion' : 'pagina';
  const [motivo, setMotivo] = useState<Motivo>('explicacion');
  const [formulacion, setFormulacion] = useState('');
  const [porque, setPorque] = useState(inicial);
  const [error, setError] = useState<string>();
  // The selected text, kept: writing in the form takes the selection away from it.
  const [rango] = useState(() => {
    const sel = junto ? document.getSelection() : null;
    return sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : undefined;
  });
  const [donde, setDonde] = useState(() => rango && bajo(rango, null));
  const form = useRef<HTMLFormElement>(null);
  const cita = fijada || undefined;

  useLayoutEffect(() => {
    if (!rango) return;
    const mover = () => setDonde(bajo(rango, form.current));
    mover();
    document.addEventListener('scroll', mover, { capture: true, passive: true });
    window.addEventListener('resize', mover);
    return () => {
      document.removeEventListener('scroll', mover, { capture: true });
      window.removeEventListener('resize', mover);
    };
  }, [rango]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    try {
      await crear({ ambito, pagina, cita, motivo, formulacion, ...(porque !== undefined && { porque }) });
      cerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido crear la pregunta.');
    }
  }

  const flota = !!rango && !!donde;
  const formulario = (
    <form
      ref={form}
      className={`pregunta-nueva m-${motivo}${flota ? ' flota' : ''}`}
      style={flota ? donde : undefined}
      aria-label="Nueva pregunta"
      onSubmit={(e) => void enviar(e)}
      onKeyDown={(e) => e.key === 'Escape' && cerrar()}
    >
      {nota && <p className="nota">{nota}</p>}
      {cita && <blockquote title={cita}>{cita}</blockquote>}
      {porque !== undefined && (
        <textarea className="porque" aria-label="Porqué" placeholder="Porqué" value={porque} onChange={(e) => setPorque(e.target.value)} />
      )}
      <textarea
        aria-label="Formulación"
        placeholder="¿Qué le preguntarías?"
        value={formulacion}
        onChange={(e) => setFormulacion(e.target.value)}
        // Intro creates it; Mayús+Intro starts a new line.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            form.current?.requestSubmit();
          }
        }}
        required
        autoFocus={enfocar || flota}
      />
      {error && <p role="alert">{error}</p>}
      <div className="pie">
        <Eleccion nombre="Motivo" opciones={Object.entries(MOTIVOS) as [Motivo, string][]} valor={motivo} elegir={setMotivo} marca={(m) => `m-${m}`} />
        <span className="hueco" />
        <button type="button" className="secundario" onClick={cerrar}>
          Cancelar
        </button>
        <button type="submit" className="principal" disabled={!formulacion.trim()}>
          Crear pregunta
        </button>
      </div>
    </form>
  );
  return flota ? createPortal(formulario, document.body) : formulario;
}

// Asks the model for preguntas on a paragraph or the page being read; on the selection, it is asked in a hilo.
function PedirPreguntas({ pagina, parrafos, pedir }: { pagina: number; parrafos: string[]; pedir: Pedir }) {
  const [parrafo, setParrafo] = useState(0);
  const [pidiendo, setPidiendo] = useState(false);
  const [aviso, setAviso] = useState<string>();

  async function enviar(cuerpo: object) {
    setPidiendo(true);
    setAviso(undefined);
    try {
      await pedir({ pagina, ...cuerpo });
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se han podido pedir las preguntas.');
    }
    setPidiendo(false);
  }

  // The page and the paragraph in a menu (a native popover).
  return (
    <>
      <button popoverTarget="pedir-preguntas" disabled={pidiendo}>
        Pedir preguntas <span aria-hidden="true">▾</span>
      </button>
      <div id="pedir-preguntas" className="pop menu" popover="auto">
        <button popoverTarget="pedir-preguntas" popoverTargetAction="hide" onClick={() => void enviar({ ambito: 'pagina' })}>
          Pedir preguntas sobre la página
        </button>
        {parrafos.length > 0 && (
          <>
            <select aria-label="Párrafo" value={parrafo} onChange={(e) => setParrafo(Number(e.target.value))}>
              {parrafos.map((p, i) => (
                <option key={i} value={i}>
                  {p.slice(0, 60)}
                </option>
              ))}
            </select>
            <button
              popoverTarget="pedir-preguntas"
              popoverTargetAction="hide"
              onClick={() => void enviar({ ambito: 'parrafo', cita: parrafos[parrafo] })}
            >
              Pedir preguntas sobre el párrafo
            </button>
          </>
        )}
      </div>
      {pidiendo && <p role="status" className="nota">Pidiendo preguntas…</p>}
      {aviso && <p role="alert">{aviso}</p>}
    </>
  );
}

// hilo: what the card offers on the pregunta's hilo: open the one it has (titulo: its name), or open one on it.
// leerCopia: shows the copy of its hilo in the chat when that hilo was deleted.
function TarjetaPregunta({
  pregunta,
  cambiar,
  borrar,
  borrador,
  ir,
  deOtraPagina,
  hilo,
  leerCopia,
}: {
  pregunta: Pregunta;
  cambiar: Cambiar;
  borrar: Borrar;
  borrador: PedirBorrador;
  ir: () => void;
  deOtraPagina?: boolean;
  hilo: { tiene: boolean; titulo?: string; abrir: () => Promise<void> };
  leerCopia: (mensajes: Mensaje[]) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string>();
  const decidir = (estado: Pregunta['estado']) =>
    cambiar(pregunta, { estado }).then(
      () => setError(undefined),
      (e) => setError(e instanceof Error ? e.message : 'No se ha podido cambiar la pregunta.'),
    );
  const quitar = () => borrar(pregunta).catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido borrar la pregunta.'));
  // Only propuestas are decided (ADR 0005): a pregunta propia in the guion is deleted, one come from a propuesta discarded.
  const enGuion = pregunta.estado === 'guion';
  const propiaEnGuion = enGuion && pregunta.origen === 'propio';
  const copia = pregunta.copiaHilo?.length ? pregunta.copiaHilo : undefined;

  return (
    // Clicking the card (not one of its controls) or Enter on it takes the reader to its cita.
    <article
      className={`pregunta pregunta-${pregunta.origen} pregunta-${pregunta.estado}${deOtraPagina ? ' lejos' : ''}`}
      aria-label={`Pregunta: ${pregunta.formulacion}`}
      aria-description="Pulsa Intro para ir a su cita en la página"
      tabIndex={0}
      onClick={(e) => !(e.target as Element).closest('button, input, textarea, select, label') && ir()}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && ir()}
    >
      <span className={`motivo m-${pregunta.motivo}`}>
        <i className="punto" />
        {MOTIVOS[pregunta.motivo]}
      </span>{' '}
      <span className="origen">{ORIGENES[pregunta.origen]}</span>
      {enGuion && <span className="en-guion">En el guion</span>}
      {editando ? (
        <Edicion pregunta={pregunta} cambiar={cambiar} borrador={borrador} cerrar={() => setEditando(false)} />
      ) : (
        <>
          {pregunta.contexto && <Texto className="contexto" texto={pregunta.contexto} />}
          <Texto className="formulacion" texto={pregunta.formulacion} />
          {pregunta.repreguntas.length > 0 && (
            <ul className="repreguntas" aria-label="Repreguntas">
              {pregunta.repreguntas.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {pregunta.porque && <Texto className="porque" texto={pregunta.porque} />}
      {/* The hilo it comes from, in one line however long: it opens in the chat, or its copy if it was deleted. */}
      {copia && (
        <button
          className="linea-hilo"
          title={hilo.tiene ? 'Abrir el hilo en el chat' : 'El hilo se borró: leer la copia que guardó la pregunta'}
          onClick={() => (hilo.tiene ? void hilo.abrir() : leerCopia(copia))}
        >
          <span aria-hidden="true">💬</span>
          <span className="titulo">{hilo.titulo ?? tituloDe(copia.find((m) => m.rol === 'docente')?.texto ?? '')}</span>
          <small>
            {copia.length} {copia.length === 1 ? 'mensaje' : 'mensajes'}
          </small>
        </button>
      )}
      {pregunta.cita ? <blockquote>{pregunta.cita}</blockquote> : <p className="porque">Página entera</p>}
      {error && <p role="alert">{error}</p>}
      {/* Hidden while editing: a decision moves the card and would drop the unsaved draft. */}
      {!editando && (
        <div className="acciones">
          {!enGuion && <button className="principal" onClick={() => void decidir('guion')}>Al guion</button>}
          {propiaEnGuion && <button className="secundario" onClick={() => void quitar()}>Borrar</button>}
          {pregunta.estado !== 'descartada' && !propiaEnGuion && (
            <button className="secundario" onClick={() => void decidir('descartada')}>Descartar</button>
          )}
          <button className="secundario" onClick={() => setEditando(true)}>Editar</button>
          {/* The line of its hilo already opens it. */}
          {!(copia && hilo.tiene) && (
            <button
              className="secundario"
              onClick={() =>
                void hilo.abrir().catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido abrir el hilo.'))
              }
            >
              {hilo.tiene ? 'Ver el hilo' : 'Abrir un hilo'}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

// Every pregunta and anotación of the memoria, grouped by page; the list follows the page being read until the
// docente moves it by hand, and again from their next scroll of the pages.
export function Margen({
  estado,
  marcadores,
  pagina,
  cambiar,
  borrar,
  crear,
  pedir,
  borrador,
  irACita,
  parrafos,
  sobreSeleccion,
  cerrarSobreSeleccion,
  hilos,
  abrirHilo,
  abrirHiloSobre,
  abrirHiloSobreAnotacion,
  leerCopia,
  anotaciones,
}: {
  anotaciones: Anotaciones;
  hilos: ResumenHilo[];
  abrirHilo: (hilo: string) => void;
  leerCopia: (mensajes: Mensaje[]) => void;
  abrirHiloSobre: (pregunta: Pregunta) => Promise<void>;
  abrirHiloSobreAnotacion: (anotacion: Anotacion) => Promise<void>;
  estado?: Estado;
  marcadores: Marcador[];
  pagina: number;
  cambiar: Cambiar;
  borrar: Borrar;
  crear: Crear;
  pedir: Pedir;
  borrador: PedirBorrador;
  irACita: (marca: { id: string; pagina: number }) => void;
  parrafos: string[];
  // The selection the bar asked for a pregunta on, whose form is open; pedidaEn, when it was asked for, tells one
  // request from the next.
  sobreSeleccion?: { cita: string; pagina: number; pedidaEn: number };
  cerrarSobreSeleccion: () => void;
}) {
  const lista = useRef<HTMLDivElement>(null);
  const siguiendo = useRef(true);
  const esperado = useRef<number>(undefined); // where the list was moved to by following
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>('todas');

  const seguir = () => {
    const el = lista.current;
    const grupo = el?.querySelector<HTMLElement>('.grupo-actual');
    if (!el || !grupo || !siguiendo.current) return;
    el.scrollTop += grupo.getBoundingClientRect().top - el.getBoundingClientRect().top;
    esperado.current = el.scrollTop; // read back: the browser clamps it at the end of the list
  };
  // An anotación just made is shown, whatever the filter, so its comentario can be written.
  useEffect(() => {
    if (anotaciones.recien && !FILTROS[filtro].anotaciones) setFiltro('todas');
  }, [anotaciones.recien]);

  // On the count, not every change: choosing a pregunta of another page mustn't move the list away from it.
  useLayoutEffect(seguir, [pagina, estado?.preguntas.length, anotaciones.anotaciones?.length, filtro]);

  useEffect(() => {
    const alMover = (e: Event) => {
      const el = lista.current;
      if (!el) return;
      if (e.target === el) {
        if (esperado.current === undefined || Math.abs(el.scrollTop - esperado.current) > 1) siguiendo.current = false;
        esperado.current = undefined;
      } else if (e.target instanceof Element && e.target.matches('.paginas')) {
        // A scroll of the pages, not of the chat's messages.
        siguiendo.current = true;
        seguir();
      }
    };
    document.addEventListener('scroll', alMover, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', alMover, { capture: true });
  }, []);

  if (!estado || !anotaciones.anotaciones) return <aside className="margen" />;
  const visibles = estado.preguntas.filter(FILTROS[filtro].cumple);
  const anotadas = FILTROS[filtro].anotaciones ? anotaciones.anotaciones : [];
  // Only a hilo with an ámbito has a mark in the margin.
  const conAmbito = hilos.filter((h) => h.ambito);
  const marcados = FILTROS[filtro].hilos ? conAmbito : [];
  const cuenta = (f: (typeof FILTROS)[keyof typeof FILTROS]) =>
    estado.preguntas.filter(f.cumple).length + (f.anotaciones ? anotaciones.anotaciones!.length : 0) + (f.hilos ? conAmbito.length : 0);
  // A link to a hilo deleted since the preguntas or anotaciones were loaded no longer counts.
  const hiloDe = <T extends { hilo?: string }>(x: T, abrirSobre: (x: T) => Promise<void>) => {
    const suyo = x.hilo ? hilos.find((h) => h.id === x.hilo) : undefined;
    return { tiene: !!suyo, titulo: suyo && tituloVisible(suyo, hilos), abrir: async () => (suyo ? abrirHilo(suyo.id) : abrirSobre(x)) };
  };
  // The pages with preguntas, anotaciones or hilos, and the current one even without, so it always has its group.
  const paginasConPreguntas = [
    ...new Set([...visibles.map((p) => p.pagina), ...anotadas.map((a) => a.pagina), ...marcados.map((h) => h.ambito!.pagina), pagina]),
  ].sort((a, b) => a - b);

  return (
    <aside className="margen" aria-label="Preguntas y anotaciones">
      <div className="cab">
        <h2>Preguntas y anotaciones</h2>
        {/* A pregunta on the selection is asked for from the selection bar. */}
        {sobreSeleccion === undefined ? (
          <NuevaPregunta key={pagina} pagina={pagina} crear={crear} />
        ) : (
          <FormPregunta
            key={sobreSeleccion.pedidaEn}
            // On the selection's page, wherever the reading goes while it is open; so without another page's paragraphs.
            pagina={sobreSeleccion.pagina}
            fijada={sobreSeleccion.cita}
            crear={crear}
            cerrar={cerrarSobreSeleccion}
            enfocar
            junto
          />
        )}
        <PedirPreguntas key={`pedir-${pagina}`} pagina={pagina} parrafos={parrafos} pedir={pedir} />
      </div>
      <div className="filtros" role="group" aria-label="Filtrar el margen">
        {Object.entries(FILTROS).map(([clave, f]) => (
          <button key={clave} aria-pressed={filtro === clave} onClick={() => setFiltro(clave as keyof typeof FILTROS)}>
            {f.nombre} <small>{cuenta(f)}</small>
          </button>
        ))}
      </div>
      {/* Preguntas come from the reading (ADR 0004): none until the docente creates or asks for them. */}
      {!estado.preguntas.length && (
        <p className="nota">
          Aún no hay preguntas. Crea una con «Nueva pregunta» o pide hasta 3 con «Pedir preguntas», sobre un párrafo o
          la página que estás leyendo. Al seleccionar un texto, la barra que sale junto a él lo anota, lo pregunta al
          agente o crea una pregunta sobre él.
        </p>
      )}
      <div className="lista" ref={lista}>
        {paginasConPreguntas.map((n) => {
          const seccion = seccionDe(marcadores, n);
          return (
          <section
            key={n}
            aria-label={`Página ${n}`}
            aria-current={n === pagina ? 'location' : undefined}
            className={n === pagina ? 'grupo-actual' : undefined}
          >
            <h3 className="grupo">
              Página {n}
              {seccion && ` · ${seccion.titulo}`}
            </h3>
            {/* In each page: the hilos' marks, the anotaciones, the preguntas. */}
            {marcados
              .filter((h) => h.ambito!.pagina === n)
              .map((h) => (
                <button key={h.id} className="marca-hilo" title={describirAmbito(h.ambito)} onClick={() => abrirHilo(h.id)}>
                  <span aria-hidden="true">💬 </span>
                  {`Abrir el hilo «${tituloVisible(h, hilos)}»`}
                </button>
              ))}
            {anotadas
              .filter((a) => a.pagina === n)
              .map((a) => (
                <TarjetaAnotacion
                  key={a.id}
                  anotacion={a}
                  anotaciones={anotaciones}
                  crear={crear}
                  ir={() => irACita(a)}
                  deOtraPagina={n !== pagina}
                  hilo={hiloDe(a, abrirHiloSobreAnotacion)}
                />
              ))}
            {visibles
              .filter((p) => p.pagina === n)
              .map((p) => (
                <TarjetaPregunta
                  key={p.id}
                  pregunta={p}
                  cambiar={cambiar}
                  borrar={borrar}
                  borrador={borrador}
                  ir={() => irACita(p)}
                  deOtraPagina={n !== pagina}
                  hilo={hiloDe(p, abrirHiloSobre)}
                  leerCopia={leerCopia}
                />
              ))}
          </section>
          );
        })}
      </div>
    </aside>
  );
}
