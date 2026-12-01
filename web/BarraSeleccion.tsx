import { useLayoutEffect, useState } from 'react';

// Where the bar goes: just under the start of the selection, kept inside the window.
function posicion() {
  const sel = document.getSelection();
  if (!sel?.rangeCount) return undefined;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  return { top: Math.min(r.bottom + 6, window.innerHeight - 48), left: Math.max(8, Math.min(r.left, window.innerWidth - 360)) };
}

// What can be done with the text selected on the pages, beside it. Rendered right after the pages, so the
// keyboard's next stop from the selection is the bar. Each action says why it failed, if it did.
export function BarraSeleccion({
  anotar,
  preguntar,
  crearPregunta,
}: {
  anotar: () => Promise<void>;
  preguntar: () => Promise<void>;
  crearPregunta: () => void;
}) {
  const [donde, setDonde] = useState(posicion);
  const [error, setError] = useState<string>();

  // It follows the selection as the pages scroll under it.
  useLayoutEffect(() => {
    const mover = () => setDonde(posicion());
    mover();
    document.addEventListener('scroll', mover, { capture: true, passive: true });
    document.addEventListener('selectionchange', mover);
    window.addEventListener('resize', mover);
    return () => {
      document.removeEventListener('scroll', mover, { capture: true });
      document.removeEventListener('selectionchange', mover);
      window.removeEventListener('resize', mover);
    };
  }, []);

  const intentar = (accion: () => Promise<void>, mensaje: string) => () =>
    void accion().then(
      () => setError(undefined),
      (e) => setError(e instanceof Error ? e.message : mensaje),
    );

  return (
    <div
      role="toolbar"
      aria-label="Selección"
      className="barra-seleccion no-imprimir"
      data-recorrido="barra"
      style={donde}
      // A click on the bar mustn't drop the selection it acts on.
      onMouseDown={(e) => e.preventDefault()}
    >
      <button onClick={intentar(anotar, 'No se ha podido anotar la selección.')}>Anotar</button>
      <button onClick={intentar(preguntar, 'No se ha podido abrir el hilo.')}>Preguntar al agente</button>
      <button onClick={crearPregunta}>Crear pregunta</button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
