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

type Tema = 'claro' | 'oscuro';

// Browser preferences: without storage (private window, blocked site data) the app just doesn't remember them.
function leer<T>(clave: string, porDefecto: T): T {
  try {
    const valor = localStorage.getItem(clave);
    return valor === null ? porDefecto : JSON.parse(valor);
  } catch {
    return porDefecto;
  }
}
function guardar(clave: string, valor: unknown) {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Nothing to do: the preference is only lost on reload.
  }
}

const elegidos = (m: ResumenMemoria) => `${m.elegidos} ${m.elegidos === 1 ? 'hilo elegido' : 'hilos elegidos'}`;

export function App() {
  // undefined until the server answers, so a reload doesn't flash the screen without memoria.
  const [memorias, setMemorias] = useState<ResumenMemoria[]>();
  const [abiertas, setAbiertas] = useState<string[]>(() => {
    const guardadas = leer<unknown>('pestanas', []);
    return Array.isArray(guardadas) ? guardadas : [];
  });
  const [abierta, setAbierta] = useState<string | undefined>(() => leer('pestana-actual', undefined));
  const [error, setError] = useState<string>();
  const [cargando, setCargando] = useState(false);
  const [tema, setTema] = useState<Tema | undefined>(() => leer('tema', undefined));

  useEffect(() => guardar('pestanas', abiertas), [abiertas]);
  useEffect(() => guardar('pestana-actual', abierta ?? null), [abierta]);
  useEffect(() => {
    if (tema) document.documentElement.dataset.tema = tema;
    guardar('tema', tema ?? null);
  }, [tema]);
  const temaVisto = tema ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro');

  async function actualizarLista() {
    const lista: ResumenMemoria[] = await (await fetch('/api/memorias')).json();
    setMemorias(lista);
    // Tabs of memorias deleted elsewhere (or before a reload) are dropped.
    setAbiertas((a) => a.filter((id) => lista.some((m) => m.id === id)));
  }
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

  function abrir(id: string) {
    setAbiertas((a) => (a.includes(id) ? a : [...a, id]));
    setAbierta(id);
  }

  // Closing the current tab leaves the last one open in view (see memoriaAbierta).
  function cerrar(id: string) {
    setAbiertas((a) => a.filter((x) => x !== id));
    setAbierta((actual) => (actual === id ? undefined : actual));
  }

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
      abrir(cuerpo.id);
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
    cerrar(m.id);
    await actualizarLista();
  }

  const lista = memorias ?? [];
  const pestanas = abiertas.flatMap((id) => lista.filter((m) => m.id === id));
  const memoriaAbierta = pestanas.find((m) => m.id === abierta) ?? pestanas.at(-1);

  // Only files: text dragged inside the page (into the chat, say) keeps its normal drop.
  const conArchivos = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  function soltar(e: DragEvent) {
    if (!conArchivos(e)) return;
    e.preventDefault();
    void cargar(e.dataTransfer.files[0]);
  }

  const todas = (
    <ul className="todas">
      {lista.map((m) => (
        <li key={m.id}>
          <button popoverTarget="todas" popoverTargetAction="hide" onClick={() => abrir(m.id)}>
            {m.nombre}
            <small>
              {m.numPaginas} págs. · {elegidos(m)}
            </small>
          </button>
          {abiertas.includes(m.id) && <span className="abierta">abierta</span>}
          <button className="borrar" aria-label={`Borrar ${m.nombre}`} onClick={() => void borrar(m)}>
            Borrar
          </button>
        </li>
      ))}
    </ul>
  );

  // Still checking counts as listo, so the warning doesn't flash on every load.
  const listo = !antigravity || antigravity.estado === 'listo';
  const estado = (
    <p className={listo ? 'antigravity' : 'antigravity aviso no-imprimir'} role="status">
      <i aria-hidden="true" />
      {antigravity ? ESTADOS[antigravity.estado] : 'Comprobando Antigravity…'}
      {antigravity?.detalle && <small> ({antigravity.detalle})</small>}{' '}
      {antigravity && (
        <button aria-label="Volver a comprobar" title="Volver a comprobar" onClick={() => void comprobar()}>
          ↻
        </button>
      )}
    </p>
  );

  return (
    <div className="app" onDragOver={(e) => conArchivos(e) && e.preventDefault()} onDrop={soltar}>
      <input
        id="archivo"
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          void cargar(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <header className="barra no-imprimir">
        <h1 className="logo">
          <svg width="30" height="26" viewBox="0 0 30 26" aria-hidden="true">
            <path d="M15 3 2 9l13 6 13-6z" fill="currentColor" />
            <path d="M7 12v6c0 2 3.6 4 8 4s8-2 8-4v-6l-8 3.7z" fill="currentColor" />
            <path d="M26 10v7" stroke="var(--acento)" strokeWidth="1.6" />
            <circle cx="26" cy="18.5" r="1.8" fill="var(--acento)" />
          </svg>
          <span className="solo-lectores">Memorias</span>
        </h1>
        <ul className="pestanas" aria-label="Memorias abiertas">
          {pestanas.map((m) => (
            <li key={m.id} className="pestana" aria-current={m.id === memoriaAbierta?.id}>
              <button onClick={() => setAbierta(m.id)}>
                {m.nombre}{' '}
                <span className="n">
                  <span aria-hidden="true">{m.elegidos > 0 ? `${m.elegidos} ✓` : '0'}</span>
                  <span className="solo-lectores">{elegidos(m)}</span>
                </span>
              </button>
              <button className="cerrar" aria-label={`Cerrar ${m.nombre}`} title="Cerrar (no la borra)" onClick={() => cerrar(m.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <button className="mas" popoverTarget="todas" aria-label="Todas las memorias" title="Todas las memorias">
          ＋
        </button>
        <div id="todas" className="pop" popover="auto" role="dialog" aria-label="Todas las memorias">
          <h2>Memorias</h2>
          {todas}
          <label htmlFor="archivo" className="cargar">
            ＋ Cargar memoria · o suelta el PDF en cualquier parte
          </label>
        </div>
        {listo && estado}
        <div className="tema" role="group" aria-label="Tema">
          <button aria-label="Tema claro" aria-pressed={temaVisto === 'claro'} onClick={() => setTema('claro')}>
            ☀
          </button>
          <button aria-label="Tema oscuro" aria-pressed={temaVisto === 'oscuro'} onClick={() => setTema('oscuro')}>
            ☾
          </button>
        </div>
      </header>
      {!listo && estado}
      {(error || cargando) && (
        <p className="no-imprimir mensaje" role={error ? 'alert' : undefined}>
          {error ?? 'Cargando…'}
        </p>
      )}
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
          memorias && (
            <section className="vacio">
              <h2>Memorias</h2>
              <p>Abre una para leerla, o carga una nueva.</p>
              <label htmlFor="archivo" className="zona-carga">
                <b>Suelta aquí el PDF de una memoria</b>o pulsa para elegirlo
              </label>
              {lista.length === 0 ? <p>Aún no has cargado ninguna memoria.</p> : todas}
            </section>
          )
        )}
      </main>
    </div>
  );
}
