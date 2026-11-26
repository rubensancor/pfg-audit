import { useEffect, useState, type DragEvent } from 'react';
import type { ResumenMemoria } from '../server/almacen.ts';
import type { Disponibilidad } from '../server/modelo.ts';
import { Lector } from './Lector.tsx';

const ESTADOS: Record<Disponibilidad['estado'], string> = {
  listo: 'Antigravity está listo.',
  'no-instalado': 'Antigravity (agy) no está instalado: instálalo para que la herramienta proponga hilos y converse.',
  'sin-sesion': 'Antigravity no tiene la sesión iniciada: ejecuta agy en un terminal e inicia sesión con tu cuenta institucional.',
  error: 'No se ha podido comprobar Antigravity.',
};

export function App() {
  const [memorias, setMemorias] = useState<ResumenMemoria[]>([]);
  const [abierta, setAbierta] = useState<string>();
  const [error, setError] = useState<string>();
  const [cargando, setCargando] = useState(false);

  const actualizarLista = async () => setMemorias(await (await fetch('/api/memorias')).json());
  useEffect(() => void actualizarLista(), []);

  // undefined while checking.
  const [antigravity, setAntigravity] = useState<Disponibilidad>();
  async function comprobar() {
    setAntigravity(undefined);
    try {
      const res = await fetch('/api/antigravity');
      if (!res.ok) throw new Error();
      setAntigravity(await res.json());
    } catch {
      setAntigravity({ estado: 'error', detalle: 'No se ha podido contactar con la herramienta.' });
    }
  }
  useEffect(() => void comprobar(), []);

  async function cargar(archivo: File | undefined) {
    if (!archivo) return;
    setError(undefined);
    setCargando(true);
    try {
      const res = await fetch('/api/memorias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', 'X-Nombre-Archivo': encodeURIComponent(archivo.name) },
        body: archivo,
      });
      const cuerpo = await res.json();
      if (!res.ok) throw new Error(cuerpo.error);
      await actualizarLista();
      setAbierta(cuerpo.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido cargar la memoria.');
    } finally {
      setCargando(false);
    }
  }

  async function borrar(m: ResumenMemoria) {
    if (!confirm(`¿Borrar «${m.nombre}» y todo lo generado a partir de ella? No se puede deshacer.`)) return;
    setError(undefined);
    const res = await fetch(`/api/memorias/${m.id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) setError('No se ha podido borrar la memoria.');
    if (m.id === abierta) setAbierta(undefined);
    await actualizarLista();
  }

  const memoriaAbierta = memorias.find((m) => m.id === abierta);

  function soltar(e: DragEvent) {
    e.preventDefault();
    void cargar(e.dataTransfer.files[0]);
  }

  return (
    <div className="app">
      <aside className="memorias no-imprimir" onDragOver={(e) => e.preventDefault()} onDrop={soltar}>
        <h1>Memorias</h1>
        <p className="antigravity" role="status">
          {antigravity ? ESTADOS[antigravity.estado] : 'Comprobando Antigravity…'}
          {antigravity?.detalle && <small> ({antigravity.detalle})</small>}{' '}
          {antigravity && <button onClick={() => void comprobar()}>Volver a comprobar</button>}
        </p>
        <label className="zona-carga">
          {cargando ? 'Cargando…' : 'Arrastra aquí el PDF de una memoria o pulsa para elegirlo'}
          <input
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => {
              void cargar(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {memorias.length === 0 ? (
          <p>Aún no has cargado ninguna memoria.</p>
        ) : (
          <ul>
            {memorias.map((m) => (
              <li key={m.id}>
                <button aria-current={m.id === abierta} onClick={() => setAbierta(m.id)}>
                  {m.nombre}{' '}
                  <small>
                    ({m.numPaginas} págs. · {m.elegidos} {m.elegidos === 1 ? 'hilo elegido' : 'hilos elegidos'})
                  </small>
                </button>
                <button className="borrar" aria-label={`Borrar ${m.nombre}`} onClick={() => void borrar(m)}>
                  Borrar
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <main>
        {memoriaAbierta ? (
          <Lector
            key={memoriaAbierta.id}
            id={memoriaAbierta.id}
            nombre={memoriaAbierta.nombre}
            paginasSinTexto={memoriaAbierta.paginasSinTexto}
            alCambiarEstado={() => void actualizarLista()}
          />
        ) : (
          <p>Elige una memoria para leerla.</p>
        )}
      </main>
    </div>
  );
}
