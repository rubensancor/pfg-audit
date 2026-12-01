import { useEffect, useRef, useState } from 'react';
import type { Anotacion } from '../server/anotaciones.ts';
import { FormPregunta, useReintentado, type Crear } from './Margen.tsx';

// The memoria's anotaciones, retried until the server answers. recien: the one just made, whose comentario
// the docente writes next, until its card has taken the focus.
export function useAnotaciones(id: string) {
  const [anotaciones, setAnotaciones] = useReintentado(
    `/api/memorias/${id}/anotaciones`,
    (cuerpo) => (cuerpo as { anotaciones: Anotacion[] }).anotaciones,
  );
  const [recien, setRecien] = useState<string>();

  async function pedir(ruta: string, metodo: string, cuerpo?: unknown) {
    const res = await fetch(`/api/memorias/${id}/anotaciones${ruta}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const respuesta = res.status === 204 ? undefined : await res.json();
    if (!res.ok) throw new Error(respuesta.error);
    return respuesta;
  }

  const quitar = (anotacion: string) => setAnotaciones((as) => as?.filter((a) => a.id !== anotacion));

  return {
    anotaciones,
    recien,
    async anotar(pagina: number, cita: string) {
      const anotacion: Anotacion = await pedir('', 'POST', { pagina, cita });
      setAnotaciones((as) => [...(as ?? []), anotacion]);
      setRecien(anotacion.id);
    },
    async comentar(anotacion: Anotacion, comentario: string) {
      const cambiada: Anotacion = await pedir(`/${anotacion.id}`, 'PATCH', { comentario });
      setAnotaciones((as) => as?.map((a) => (a.id === cambiada.id ? cambiada : a)));
    },
    async borrar(anotacion: Anotacion) {
      await pedir(`/${anotacion.id}`, 'DELETE');
      quitar(anotacion.id);
    },
    // An anotación converted into a pregunta: the server deleted it when it created the pregunta.
    quitar,
    // A hilo opened on an anotación is linked to it.
    ligar: (anotacion: string, hilo: string) => setAnotaciones((as) => as?.map((a) => (a.id === anotacion ? { ...a, hilo } : a))),
    // The card of the one just made has taken the focus: shown again, it doesn't take it back.
    enfocada: () => setRecien(undefined),
  };
}

export type Anotaciones = ReturnType<typeof useAnotaciones>;

// How long the comentario waits after the last key before saving itself.
const PAUSA = 600;

// An anotación in the margin: its cita, its comentario, which saves itself, and what can be done with it.
// crear: creates a pregunta propia, which takes the anotación's place. hilo: open the one it has, or one on it.
export function TarjetaAnotacion({
  anotacion,
  anotaciones,
  crear,
  ir,
  deOtraPagina,
  hilo,
}: {
  anotacion: Anotacion;
  anotaciones: Anotaciones;
  crear: Crear;
  ir: () => void;
  deOtraPagina?: boolean;
  hilo: { tiene: boolean; abrir: () => Promise<void> };
}) {
  const [comentario, setComentario] = useState(anotacion.comentario);
  const [guardado, setGuardado] = useState<'guardando' | 'guardado'>();
  const [convirtiendo, setConvirtiendo] = useState(false);
  const [error, setError] = useState<string>();
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pendiente = useRef<string>(undefined); // the text not saved yet
  const caja = useRef<HTMLTextAreaElement>(null);

  // Just made: the docente writes its comentario next.
  useEffect(() => {
    if (anotaciones.recien !== anotacion.id || !caja.current) return;
    caja.current.focus();
    anotaciones.enfocada();
  }, [anotaciones.recien]);

  async function guardar() {
    clearTimeout(espera.current);
    const texto = pendiente.current;
    if (texto === undefined) return;
    pendiente.current = undefined;
    try {
      await anotaciones.comentar(anotacion, texto);
      setError(undefined);
      if (pendiente.current === undefined) setGuardado('guardado');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido guardar el comentario.');
      setGuardado(undefined);
    }
  }
  // A comentario still waiting when the card goes (another filter, another memoria) is saved all the same.
  useEffect(() => () => void guardar(), []);

  function escribir(texto: string) {
    setComentario(texto);
    setGuardado('guardando');
    pendiente.current = texto;
    clearTimeout(espera.current);
    espera.current = setTimeout(() => void guardar(), PAUSA);
  }

  const fallar = (mensaje: string) => (e: unknown) => setError(e instanceof Error ? e.message : mensaje);

  return (
    // Clicking the card (not one of its controls) or Enter on it takes the reader to its cita.
    <article
      className={`anotacion${deOtraPagina ? ' lejos' : ''}`}
      aria-label={`Anotación: ${anotacion.cita}`}
      data-recorrido="anotacion"
      aria-description="Pulsa Intro para ir a su cita en la página"
      tabIndex={0}
      onClick={(e) => !(e.target as Element).closest('button, input, textarea, select, label, form') && ir()}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && ir()}
    >
      <span className="tipo-anotacion">
        <i className="punto" />
        Anotación
      </span>
      <blockquote>{anotacion.cita}</blockquote>
      {convirtiendo ? (
        <FormPregunta
          pagina={anotacion.pagina}
          fijada={anotacion.cita}
          porque={comentario}
          crear={async (datos) => {
            await guardar(); // nothing of the comentario is lost if creating fails
            await crear({ ...datos, anotacion: anotacion.id });
            anotaciones.quitar(anotacion.id);
          }}
          cerrar={() => setConvirtiendo(false)}
        />
      ) : (
        <>
          <label>
            Comentario
            <textarea
              value={comentario}
              placeholder="Por qué te fijas en esto (opcional)"
              ref={caja}
              onChange={(e) => escribir(e.target.value)}
              onBlur={() => void guardar()}
            />
          </label>
          <p role="status" className="nota">
            {guardado === 'guardando' ? 'Guardando…' : guardado === 'guardado' ? 'Guardado' : ''}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="acciones">
            <button className="secundario" onClick={() => setConvirtiendo(true)}>
              Convertir en pregunta
            </button>
            <button className="secundario" onClick={() => void hilo.abrir().catch(fallar('No se ha podido abrir el hilo.'))}>
              {hilo.tiene ? 'Ver el hilo' : 'Abrir un hilo'}
            </button>
            <button className="secundario" onClick={() => void anotaciones.borrar(anotacion).catch(fallar('No se ha podido borrar la anotación.'))}>
              Borrar
            </button>
          </div>
        </>
      )}
    </article>
  );
}
