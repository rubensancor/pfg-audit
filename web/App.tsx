import { useEffect, useState, type DragEvent } from 'react';
import type { ResumenMemoria } from '../server/almacen.ts';
import { Atril } from './Atril.tsx';
import { Aviso, Bienvenida, useAntigravity, type Pantalla } from './Bienvenida.tsx';
import { Informar } from './Informar.tsx';
import { Lector } from './Lector.tsx';
import { AvisoDeVersion } from './Version.tsx';
import { MensajeDelRecorrido, PASOS, Recorrido } from './Recorrido.tsx';
import { guardar, leer } from './preferencias.ts';

const enGuion = (m: ResumenMemoria) => `${m.enGuion} en el guion`;

// Never a memoria's id (those are UUIDs).
const INICIO = 'inicio';

export function App() {
  // undefined until the server answers, so a reload doesn't flash the screen without memoria.
  const [memorias, setMemorias] = useState<ResumenMemoria[]>();
  const [abiertas, setAbiertas] = useState<string[]>(() => {
    const guardadas = leer<unknown>('pestanas', []);
    return Array.isArray(guardadas) ? guardadas : [];
  });
  // The id of the current tab, or INICIO when the docente went back to the inicio with tabs still open.
  const [abierta, setAbierta] = useState<string | undefined>(() => leer('pestana-actual', undefined));
  const [error, setError] = useState<string>();
  const [cargando, setCargando] = useState(false);

  useEffect(() => guardar('pestanas', abiertas), [abiertas]);
  useEffect(() => guardar('pestana-actual', abierta ?? null), [abierta]);

  async function actualizarLista() {
    const lista: ResumenMemoria[] = await (await fetch('/api/memorias')).json();
    setMemorias(lista);
    // Tabs of memorias deleted elsewhere (or before a reload) are dropped.
    setAbiertas((a) => a.filter((id) => lista.some((m) => m.id === id)));
  }
  useEffect(() => void actualizarLista(), []);

  // Tells the server this tab is still open: the executable shuts down some minutes after the last one closes.
  useEffect(() => {
    const latido = () => void fetch('/api/latido', { method: 'POST' }).catch(() => {});
    latido();
    const intervalo = setInterval(latido, 30_000);
    return () => clearInterval(intervalo);
  }, []);

  const ag = useAntigravity();
  // The bienvenida, if it's open: the first time from its start; from the aviso, only its pantalla of Antigravity (sola).
  const [bienvenida, setBienvenida] = useState<{ pantalla: Pantalla; sola: boolean } | undefined>(() =>
    leer('bienvenida-hecha', false) ? undefined : { pantalla: 'intro', sola: false },
  );
  // Gone to the recorrido from the bienvenida, which comes back at Antigravity when it ends.
  const [desdeBienvenida, setDesdeBienvenida] = useState(false);
  function cerrarBienvenida() {
    setBienvenida(undefined);
    guardar('bienvenida-hecha', true);
  }

  // The step of the recorrido on show, if one is; and the memoria de ejemplo it goes through.
  const [paso, setPaso] = useState<number>();
  const [ejemplo, setEjemplo] = useState<string>();
  // Goes up each time the memoria de ejemplo is reset, so its reader opens again from what it has now.
  const [vuelta, setVuelta] = useState(0);

  // The recorrido starts with the memoria de ejemplo as it came: recreated if deleted, without the changes made to it.
  async function recorrer() {
    setError(undefined);
    try {
      const res = await fetch('/api/memoria-de-ejemplo', { method: 'POST' });
      if (!res.ok) throw new Error();
      const { id } = await res.json();
      // In the reading, with the list of hilos, as the first time.
      guardar(`defensa:${id}`, false);
      guardar(`hilo-abierto:${id}`, null);
      setEjemplo(id);
      setVuelta((v) => v + 1);
      await actualizarLista();
      abrir(id);
      setPaso(0);
      return true;
    } catch {
      setError('No se ha podido preparar la memoria de ejemplo para el recorrido.');
      return false;
    }
  }
  // The recorrido ends at the inicio, so the docente doesn't leave the memoria open.
  function irAlInicio() {
    setAbierta(INICIO);
    if (paso === PASOS.length - 1) terminarRecorrido();
  }
  function terminarRecorrido() {
    setPaso(undefined);
    if (desdeBienvenida) setBienvenida({ pantalla: 'antigravity', sola: false });
    setDesdeBienvenida(false);
  }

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
  const memoriaAbierta = abierta === INICIO ? undefined : (pestanas.find((m) => m.id === abierta) ?? pestanas.at(-1));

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
              {m.numPaginas} págs. · {enGuion(m)}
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
          <button aria-label="Inicio" title="Inicio" data-recorrido="inicio" onClick={irAlInicio}>
            <svg width="30" height="26" viewBox="0 0 30 26" aria-hidden="true">
              <path d="M15 3 2 9l13 6 13-6z" fill="currentColor" />
              <path d="M7 12v6c0 2 3.6 4 8 4s8-2 8-4v-6l-8 3.7z" fill="currentColor" />
              <path d="M26 10v7" stroke="var(--acento)" strokeWidth="1.6" />
              <circle cx="26" cy="18.5" r="1.8" fill="var(--acento)" />
            </svg>
          </button>
          <span className="solo-lectores">Memorias</span>
        </h1>
        <ul className="pestanas" aria-label="Memorias abiertas">
          {pestanas.map((m) => (
            <li key={m.id} className="pestana" aria-current={m.id === memoriaAbierta?.id}>
              <button onClick={() => setAbierta(m.id)}>
                {m.nombre}{' '}
                <span className="n">
                  <span aria-hidden="true">
                    {m.enGuion}
                    {m.enGuion > 0 && <Atril tamano={12} />}
                  </span>
                  <span className="solo-lectores">{enGuion(m)}</span>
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
        {/* Mid-defensa (any open memoria in its modo defensa), it doesn't update. */}
        <AvisoDeVersion enDefensa={() => abiertas.some((id) => leer(`defensa:${id}`, false))} />
        <Aviso ag={ag} abrir={() => setBienvenida({ pantalla: 'antigravity', sola: true })} />
        {/* More help goes in its menu as it comes. */}
        <button className="ayuda" popoverTarget="ayuda" aria-label="Ayuda" title="Ayuda">
          ?
        </button>
        <div id="ayuda" className="pop menu eleccion" popover="auto" role="menu" aria-label="Ayuda">
          <button role="menuitem" popoverTarget="ayuda" popoverTargetAction="hide" onClick={() => void recorrer()}>
            Repetir el recorrido
          </button>
          <Informar role="menuitem" etiqueta="Informar de un error" />
        </div>
      </header>
      {bienvenida && (
        <Bienvenida
          ag={ag}
          {...bienvenida}
          pasar={(pantalla) => setBienvenida({ pantalla, sola: false })}
          recorrer={async () => {
            setBienvenida(undefined);
            setDesdeBienvenida(true);
            // Without the recorrido, back to the bienvenida where the docente was.
            if (!(await recorrer())) {
              setDesdeBienvenida(false);
              setBienvenida({ pantalla: 'recorrido', sola: false });
            }
          }}
          cerrar={cerrarBienvenida}
        />
      )}
      {(error || cargando) && (
        <p className="no-imprimir mensaje" role={error ? 'alert' : undefined}>
          {error ?? 'Cargando…'}
        </p>
      )}
      <main>
        {memoriaAbierta ? (
          <MensajeDelRecorrido.Provider value={paso !== undefined && memoriaAbierta.id === ejemplo ? PASOS[paso].mensaje : undefined}>
            <Lector
              key={`${memoriaAbierta.id}:${vuelta}`}
              id={memoriaAbierta.id}
              nombre={memoriaAbierta.nombre}
              paginasSinTexto={memoriaAbierta.paginasSinTexto}
              alCambiarEstado={() => void actualizarLista()}
            />
          </MensajeDelRecorrido.Provider>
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
      {paso !== undefined && <Recorrido paso={paso} pasar={() => setPaso(paso + 1)} cerrar={paso === PASOS.length - 1 ? irAlInicio : terminarRecorrido} />}
    </div>
  );
}
