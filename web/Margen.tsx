import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { seccionDe, type Marcador } from './Indice.tsx';
import { MOTIVOS, type CambiosHilo, type Generacion, type Hilo, type Motivo } from '../server/hilos.ts';

export type Estado = { generacion: Generacion; hilos: Hilo[] };

// Discarded hilos stay out of the reading so they don't distract it.
export const hilosDeLaPagina = (estado: Estado | undefined, pagina: number) =>
  estado?.hilos.filter((h) => h.pagina === pagina && h.estado !== 'descartado') ?? [];

export type Crear = (cuerpo: unknown) => Promise<void>;
export type Pedir = (cuerpo: unknown) => Promise<void>;
export type Cambiar = (hilo: Hilo, cambios: CambiosHilo) => Promise<void>;

// The memoria's hilos, polled while they are being generated in the background.
// alCambiarEstado lets the list of memorias recount the elegidos.
export function useHilos(id: string, alCambiarEstado: () => void) {
  const [estado, setEstado] = useState<Estado>();
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let activo = true;
    let temporizador: ReturnType<typeof setTimeout>;
    const consultar = async () => {
      const res = await fetch(`/api/memorias/${id}/hilos`).catch(() => undefined);
      if (!activo) return;
      const datos: Estado | undefined = res?.ok ? await res.json() : undefined;
      if (datos) setEstado(datos);
      if (!datos || datos.generacion.estado === 'generando') temporizador = setTimeout(consultar, 2000);
    };
    void consultar();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, [id, intento]);

  async function reintentar() {
    await fetch(`/api/memorias/${id}/hilos/generar`, { method: 'POST' });
    setIntento((i) => i + 1);
  }

  const cambiar: Cambiar = async (hilo, cambios) => {
    const res = await fetch(`/api/memorias/${id}/hilos/${hilo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cambios),
    });
    const cuerpo = await res.json();
    if (!res.ok) throw new Error(cuerpo.error);
    setEstado((e) => e && { ...e, hilos: e.hilos.map((h) => (h.id === cuerpo.id ? cuerpo : h)) });
    if (cambios.estado) alCambiarEstado();
  };

  const crear: Crear = async (cuerpo) => {
    const res = await fetch(`/api/memorias/${id}/hilos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const hilo = await res.json();
    if (!res.ok) throw new Error(hilo.error);
    setEstado((e) => e && { ...e, hilos: [...e.hilos, hilo] });
  };

  // The model's answer takes a while, so the caller shows that it is waiting.
  const pedir: Pedir = async (cuerpo) => {
    const res = await fetch(`/api/memorias/${id}/hilos/proponer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const nuevos = await res.json();
    if (!res.ok) throw new Error(nuevos.error);
    anadir(nuevos);
  };

  // Hilos created elsewhere, such as those asked for in the chat.
  const anadir = (nuevos: Hilo[]) => setEstado((e) => e && { ...e, hilos: [...e.hilos, ...nuevos] });

  return { estado, reintentar, cambiar, crear, pedir, anadir };
}

const ORIGENES = { propuesto: 'Propuesto', propio: 'Propio' } as const;

// «Todos» leaves the descartados out: they are only seen on their own filter.
const FILTROS = {
  todos: { nombre: 'Todos', cumple: (h: Hilo) => h.estado !== 'descartado' },
  pendiente: { nombre: 'Pendientes', cumple: (h: Hilo) => h.estado === 'pendiente' },
  elegido: { nombre: 'En el guion', cumple: (h: Hilo) => h.estado === 'elegido' },
  descartado: { nombre: 'Descartados', cumple: (h: Hilo) => h.estado === 'descartado' },
} as const;

// The docente's form for the pregunta and the repreguntas.
function Edicion({ hilo, cambiar, cerrar }: { hilo: Hilo; cambiar: Cambiar; cerrar: () => void }) {
  const [pregunta, setPregunta] = useState(hilo.pregunta);
  const [repreguntas, setRepreguntas] = useState(hilo.repreguntas);
  const [error, setError] = useState<string>();

  async function guardar(e: FormEvent) {
    e.preventDefault();
    try {
      await cambiar(hilo, { pregunta, repreguntas });
      cerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se han podido guardar los cambios.');
    }
  }

  return (
    <form className="edicion" onSubmit={(e) => void guardar(e)}>
      <label>
        Pregunta
        <textarea value={pregunta} onChange={(e) => setPregunta(e.target.value)} required />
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

// The docente's form for a hilo propio on a selection, a paragraph or the whole page.
// porque: the chat answer the hilo comes from, kept so what it helped discover isn't lost.
export function NuevoHilo({
  pagina,
  parrafos,
  seleccion,
  crear,
  porque,
}: {
  pagina: number;
  parrafos: string[];
  seleccion: string;
  crear: Crear;
  porque?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const [ambito, setAmbito] = useState('pagina');
  const [fijada, setFijada] = useState(''); // the selection when the form opened
  const [parrafo, setParrafo] = useState(0);
  const [motivo, setMotivo] = useState<Motivo>('explicacion');
  const [pregunta, setPregunta] = useState('');
  const [error, setError] = useState<string>();

  function abrir() {
    setFijada(seleccion);
    setAmbito(seleccion ? 'seleccion' : 'pagina');
    setAbierto(true);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    const cita = ambito === 'seleccion' ? fijada : ambito === 'parrafo' ? parrafos[parrafo] : undefined;
    try {
      await crear({ ambito, pagina, cita, motivo, pregunta, porque });
      setPregunta('');
      setAbierto(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido crear el hilo.');
    }
  }

  if (!abierto)
    return (
      <button onClick={abrir}>
        {porque ? 'Crear hilo con esta respuesta' : seleccion ? 'Crear hilo sobre la selección' : 'Nuevo hilo'}
      </button>
    );
  return (
    <form className="edicion" aria-label="Nuevo hilo" onSubmit={(e) => void enviar(e)}>
      {porque && <p className="nota">Se crea en la página que estás leyendo, la {pagina}. Pulsa una página citada para llevarlo allí.</p>}
      <label>
        Ámbito
        <select value={ambito} onChange={(e) => setAmbito(e.target.value)}>
          {fijada && <option value="seleccion">Selección</option>}
          {parrafos.length > 0 && <option value="parrafo">Párrafo</option>}
          <option value="pagina">Página entera</option>
        </select>
      </label>
      {ambito === 'seleccion' && <blockquote>{fijada}</blockquote>}
      {ambito === 'parrafo' && (
        <label>
          Párrafo
          <select value={parrafo} onChange={(e) => setParrafo(Number(e.target.value))}>
            {parrafos.map((p, i) => (
              <option key={i} value={i}>
                {p.slice(0, 60)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Motivo
        <select value={motivo} onChange={(e) => setMotivo(e.target.value as Motivo)}>
          {Object.entries(MOTIVOS).map(([clave, nombre]) => (
            <option key={clave} value={clave}>
              {nombre}
            </option>
          ))}
        </select>
      </label>
      <label>
        Pregunta
        <textarea value={pregunta} onChange={(e) => setPregunta(e.target.value)} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="acciones">
        <button type="submit">Crear hilo</button>
        <button type="button" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// Asks the model for hilos on the selection, a paragraph or the page being read.
function PedirHilos({ pagina, parrafos, seleccion, pedir }: { pagina: number; parrafos: string[]; seleccion: string; pedir: Pedir }) {
  const [parrafo, setParrafo] = useState(0);
  const [pidiendo, setPidiendo] = useState(false);
  const [aviso, setAviso] = useState<string>();

  async function enviar(cuerpo: object) {
    setPidiendo(true);
    setAviso(undefined);
    try {
      await pedir({ pagina, ...cuerpo });
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se han podido pedir los hilos.');
    }
    setPidiendo(false);
  }

  // The page and the paragraph in a menu (a native popover); the selection, only while there is one, outside it.
  return (
    <>
      {seleccion && (
        <button disabled={pidiendo} onClick={() => void enviar({ ambito: 'seleccion', cita: seleccion })}>
          Pedir hilos sobre la selección
        </button>
      )}
      <button popoverTarget="pedir-hilos" disabled={pidiendo}>
        Pedir hilos <span aria-hidden="true">▾</span>
      </button>
      <div id="pedir-hilos" className="pop menu" popover="auto">
        <button popoverTarget="pedir-hilos" popoverTargetAction="hide" onClick={() => void enviar({ ambito: 'pagina' })}>
          Pedir hilos sobre la página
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
              popoverTarget="pedir-hilos"
              popoverTargetAction="hide"
              onClick={() => void enviar({ ambito: 'parrafo', cita: parrafos[parrafo] })}
            >
              Pedir hilos sobre el párrafo
            </button>
          </>
        )}
      </div>
      {pidiendo && <p role="status" className="nota">Pidiendo hilos…</p>}
      {aviso && <p role="alert">{aviso}</p>}
    </>
  );
}

function TarjetaHilo({ hilo, cambiar, ir, deOtraPagina }: { hilo: Hilo; cambiar: Cambiar; ir: () => void; deOtraPagina?: boolean }) {
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string>();
  const decidir = (estado: Hilo['estado']) =>
    cambiar(hilo, { estado }).then(
      () => setError(undefined),
      (e) => setError(e instanceof Error ? e.message : 'No se ha podido cambiar el hilo.'),
    );

  return (
    // Clicking the card (not one of its controls) or Enter on it takes the reader to its cita.
    <article
      className={`hilo hilo-${hilo.origen} hilo-${hilo.estado}${deOtraPagina ? ' lejos' : ''}`}
      aria-label={`Hilo: ${hilo.pregunta}`}
      aria-description="Pulsa Intro para ir a su cita en la página"
      tabIndex={0}
      onClick={(e) => !(e.target as Element).closest('button, input, textarea, select, label') && ir()}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && ir()}
    >
      <span className={`motivo m-${hilo.motivo}`}>
        <i className="punto" />
        {MOTIVOS[hilo.motivo]}
      </span>{' '}
      <span className="origen">{ORIGENES[hilo.origen]}</span>
      {hilo.estado === 'elegido' && <span className="elegido">En el guion</span>}
      {editando ? (
        <Edicion hilo={hilo} cambiar={cambiar} cerrar={() => setEditando(false)} />
      ) : (
        <>
          <p className="pregunta">{hilo.pregunta}</p>
          {hilo.repreguntas.length > 0 && (
            <ul className="repreguntas" aria-label="Repreguntas">
              {hilo.repreguntas.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {hilo.porque && <p className="porque">{hilo.porque}</p>}
      {hilo.cita ? <blockquote>{hilo.cita}</blockquote> : <p className="porque">Página entera</p>}
      {error && <p role="alert">{error}</p>}
      {/* Hidden while editing: a decision moves the card and would drop the unsaved draft. */}
      {!editando && (
        <div className="acciones">
          {hilo.estado !== 'elegido' && <button className="principal" onClick={() => void decidir('elegido')}>Elegir</button>}
          {hilo.estado !== 'pendiente' && <button className="secundario" onClick={() => void decidir('pendiente')}>Dejar pendiente</button>}
          {hilo.estado !== 'descartado' && <button className="secundario" onClick={() => void decidir('descartado')}>Descartar</button>}
          <button className="secundario" onClick={() => setEditando(true)}>Editar</button>
        </div>
      )}
    </article>
  );
}

// Every hilo of the memoria, grouped by page; the list follows the page being read until the
// docente moves it by hand, and again from their next scroll of the pages.
export function Margen({
  estado,
  marcadores,
  pagina,
  reintentar,
  cambiar,
  crear,
  pedir,
  irACita,
  parrafos,
  seleccion,
}: {
  estado?: Estado;
  marcadores: Marcador[];
  pagina: number;
  reintentar: () => Promise<void>;
  cambiar: Cambiar;
  crear: Crear;
  pedir: Pedir;
  irACita: (hilo: Hilo) => void;
  parrafos: string[];
  seleccion: string;
}) {
  const lista = useRef<HTMLDivElement>(null);
  const siguiendo = useRef(true);
  const esperado = useRef<number>(undefined); // where the list was moved to by following
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>('todos');

  const seguir = () => {
    const el = lista.current;
    const grupo = el?.querySelector<HTMLElement>('.grupo-actual');
    if (!el || !grupo || !siguiendo.current) return;
    el.scrollTop += grupo.getBoundingClientRect().top - el.getBoundingClientRect().top;
    esperado.current = el.scrollTop; // read back: the browser clamps it at the end of the list
  };
  // On the count, not every change: choosing a hilo of another page mustn't move the list away from it.
  useLayoutEffect(seguir, [pagina, estado?.hilos.length, filtro]);

  useEffect(() => {
    const alMover = (e: Event) => {
      const el = lista.current;
      if (!el) return;
      if (e.target === el) {
        if (esperado.current === undefined || Math.abs(el.scrollTop - esperado.current) > 1) siguiendo.current = false;
        esperado.current = undefined;
      } else if (!(e.target instanceof Element) || e.target.querySelector('.paginas')) {
        // A scroll of the pages (main or the window), not of the chat's messages.
        siguiendo.current = true;
        seguir();
      }
    };
    document.addEventListener('scroll', alMover, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', alMover, { capture: true });
  }, []);

  if (!estado) return <aside className="margen" />;
  const { generacion } = estado;
  const vivos = estado.hilos.filter(FILTROS.todos.cumple);
  const visibles = estado.hilos.filter(FILTROS[filtro].cumple);
  // The pages with hilos, and the current one even without, so «estás aquí» always has its place.
  const paginasConHilos = [...new Set([...visibles.map((h) => h.pagina), pagina])].sort((a, b) => a - b);

  return (
    <aside className="margen" aria-label="Hilos de la memoria">
      <div className="cab">
        <h2>Hilos de la memoria</h2>
        <NuevoHilo key={pagina} pagina={pagina} parrafos={parrafos} seleccion={seleccion} crear={crear} />
        <PedirHilos key={`pedir-${pagina}`} pagina={pagina} parrafos={parrafos} seleccion={seleccion} pedir={pedir} />
      </div>
      <div className="filtros" role="group" aria-label="Filtrar por estado">
        {Object.entries(FILTROS).map(([clave, { nombre, cumple }]) => (
          <button key={clave} aria-pressed={filtro === clave} onClick={() => setFiltro(clave as keyof typeof FILTROS)}>
            {nombre} <small>{estado.hilos.filter(cumple).length}</small>
          </button>
        ))}
      </div>
      {/* Only a key to the colours: it doesn't filter. */}
      <ul className="leyenda" aria-label="Motivos">
        {Object.entries(MOTIVOS).map(([clave, nombre]) => (
          <li key={clave} className={`m-${clave}`}>
            <i className="punto" />
            {nombre} <small>{vivos.filter((h) => h.motivo === clave).length}</small>
          </li>
        ))}
      </ul>
      {generacion.estado === 'generando' && <p className="nota">Generando hilos… Puedes ir leyendo.</p>}
      {generacion.estado === 'fallida' && (
        <div role="alert" className="nota">
          <p>No se han podido generar los hilos. {generacion.error}</p>
          <button onClick={() => void reintentar()}>Reintentar</button>
        </div>
      )}
      <div className="lista" ref={lista}>
        {paginasConHilos.map((n) => {
          const seccion = seccionDe(marcadores, n);
          return (
          <section key={n} aria-label={`Página ${n}`} className={n === pagina ? 'grupo-actual' : undefined}>
            <h3 className="grupo">
              Página {n}
              {seccion && ` · ${seccion.titulo}`}
              {n === pagina && <span>estás aquí</span>}
            </h3>
            {visibles
              .filter((h) => h.pagina === n)
              .map((h) => (
                <TarjetaHilo key={h.id} hilo={h} cambiar={cambiar} ir={() => irACita(h)} deOtraPagina={n !== pagina} />
              ))}
          </section>
          );
        })}
      </div>
    </aside>
  );
}
