import { useEffect, useState, type FormEvent } from 'react';
import { MOTIVOS, type CambiosHilo, type Generacion, type Hilo } from '../server/hilos.ts';

export type Estado = { generacion: Generacion; hilos: Hilo[] };

// Discarded hilos stay out of the reading so they don't distract it.
export const hilosDeLaPagina = (estado: Estado | undefined, pagina: number) =>
  estado?.hilos.filter((h) => h.pagina === pagina && h.estado !== 'descartado') ?? [];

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

  return { estado, reintentar, cambiar };
}

const ORIGENES = { propuesto: 'Propuesto', propio: 'Propio' } as const;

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

function TarjetaHilo({ hilo, cambiar }: { hilo: Hilo; cambiar: Cambiar }) {
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string>();
  const decidir = (estado: Hilo['estado']) =>
    cambiar(hilo, { estado }).then(
      () => setError(undefined),
      (e) => setError(e instanceof Error ? e.message : 'No se ha podido cambiar el hilo.'),
    );

  return (
    <article className={`hilo hilo-${hilo.origen} hilo-${hilo.estado}`} aria-label={`Hilo: ${hilo.pregunta}`}>
      <span className={`motivo motivo-${hilo.motivo}`}>{MOTIVOS[hilo.motivo]}</span>{' '}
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
      <p className="porque">{hilo.porque}</p>
      <blockquote>{hilo.cita}</blockquote>
      {error && <p role="alert">{error}</p>}
      {/* Hidden while editing: a decision moves the card and would drop the unsaved draft. */}
      {!editando && (
        <div className="acciones">
          {hilo.estado !== 'elegido' && <button onClick={() => void decidir('elegido')}>Elegir</button>}
          {hilo.estado !== 'pendiente' && <button onClick={() => void decidir('pendiente')}>Dejar pendiente</button>}
          {hilo.estado !== 'descartado' && <button onClick={() => void decidir('descartado')}>Descartar</button>}
          <button onClick={() => setEditando(true)}>Editar</button>
        </div>
      )}
    </article>
  );
}

// The hilos of the page being read, beside it; the discarded ones of the whole memoria, apart.
export function Margen({
  estado,
  pagina,
  reintentar,
  cambiar,
}: {
  estado?: Estado;
  pagina: number;
  reintentar: () => Promise<void>;
  cambiar: Cambiar;
}) {
  if (!estado) return <aside className="margen" />;
  const { generacion } = estado;
  const deLaPagina = hilosDeLaPagina(estado, pagina);
  const descartados = estado.hilos.filter((h) => h.estado === 'descartado');

  return (
    <aside className="margen" aria-label="Hilos de esta página">
      {generacion.estado === 'generando' && <p className="nota">Generando hilos… Puedes ir leyendo.</p>}
      {generacion.estado === 'fallida' && (
        <div role="alert" className="nota">
          <p>No se han podido generar los hilos. {generacion.error}</p>
          <button onClick={() => void reintentar()}>Reintentar</button>
        </div>
      )}
      {deLaPagina.map((h) => (
        <TarjetaHilo key={h.id} hilo={h} cambiar={cambiar} />
      ))}
      {descartados.length > 0 && (
        <details className="descartados">
          <summary>Descartados ({descartados.length})</summary>
          {descartados.map((h) => (
            <section key={h.id}>
              <h3>Página {h.pagina}</h3>
              <TarjetaHilo hilo={h} cambiar={cambiar} />
            </section>
          ))}
        </details>
      )}
    </aside>
  );
}
