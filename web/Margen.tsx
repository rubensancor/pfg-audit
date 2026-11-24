import { useEffect, useState } from 'react';
import { MOTIVOS, type Generacion, type Hilo } from '../server/hilos.ts';

type Estado = { generacion: Generacion; hilos: Hilo[] };

// The hilos of the page being read, beside it.
export function Margen({ id, pagina }: { id: string; pagina: number }) {
  const [estado, setEstado] = useState<Estado>();
  const [intento, setIntento] = useState(0);

  // Polls while the hilos are being generated in the background.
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

  if (!estado) return <aside className="margen" />;
  const { generacion } = estado;
  // Discarded hilos stay out of the margin so they don't distract the reading.
  const deLaPagina = estado.hilos.filter((h) => h.pagina === pagina && h.estado !== 'descartado');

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
        <article key={h.id} className="hilo">
          <span className={`motivo motivo-${h.motivo}`}>{MOTIVOS[h.motivo]}</span>
          <p className="pregunta">{h.pregunta}</p>
          <p className="porque">{h.porque}</p>
          <blockquote>{h.cita}</blockquote>
        </article>
      ))}
    </aside>
  );
}
