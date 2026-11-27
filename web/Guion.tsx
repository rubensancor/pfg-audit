import { useEffect, useRef, useState } from 'react';
import { MOTIVOS, type EntradaGuion } from '../server/preguntas.ts';

// What the docente takes to the defensa: printed or saved as PDF from the browser.
export function Guion({ id, nombre, volver }: { id: string; nombre: string; volver: () => void }) {
  const [entradas, setEntradas] = useState<EntradaGuion[]>();
  const [error, setError] = useState(false);
  // Modal: covers the whole app and keeps focus inside; Esc and «Volver a la memoria» both close it, returning focus.
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => dialogo.current?.showModal(), []);

  // Fetched each time it opens, so it has the docente's latest decisions.
  useEffect(() => {
    fetch(`/api/memorias/${id}/guion`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setEntradas, () => setError(true));
  }, [id]);

  return (
    <dialog className="guion" ref={dialogo} onClose={volver} aria-label="Guion">
      <nav className="no-imprimir">
        <button onClick={() => dialogo.current?.close()}>Volver a la memoria</button>
        <button onClick={() => window.print()} disabled={!entradas?.length}>
          Imprimir o guardar como PDF
        </button>
      </nav>
      <section className="hoja" aria-label="Guion">
        <h2>{nombre}</h2>
        {error ? (
          <p role="alert">No se ha podido obtener el guion.</p>
        ) : !entradas ? (
          <p>Preparando el guion…</p>
        ) : entradas.length === 0 ? (
          <p>Aún no has elegido ninguna pregunta. Las que elijas aparecerán aquí.</p>
        ) : (
          <ol>
            {entradas.map((e) => (
              <li key={e.id}>
                <h3>
                  Página {e.pagina} · {MOTIVOS[e.motivo]}
                </h3>
                {e.cita && <blockquote>{e.cita}</blockquote>}
                <p className="formulacion">{e.formulacion}</p>
                {e.repreguntas.length > 0 && (
                  <ul className="repreguntas" aria-label="Repreguntas">
                    {e.repreguntas.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </dialog>
  );
}
