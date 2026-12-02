import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Disponibilidad } from '../server/modelo.ts';
import { Informar } from './Informar.tsx';
import { PASOS } from './Recorrido.tsx';

const ESPERA_MS = 2000;

// Antigravity as the tool sees it, kept up to date whether the bienvenida is open or not: without agy it installs it by
// itself, and checks again while installing and once the docente has opened the sign-in.
export function useAntigravity() {
  // undefined while checking.
  const [antigravity, setAntigravity] = useState<Disponibilidad>();
  const [esperandoSesion, setEsperandoSesion] = useState(false);
  const [error, setError] = useState<string>();

  async function consultar(peticion = fetch('/api/antigravity')) {
    try {
      const res = await peticion;
      if (!res.ok) throw new Error();
      setAntigravity(await res.json());
    } catch {
      setAntigravity({ estado: 'error', detalle: 'No se ha podido contactar con la herramienta.' });
    }
  }
  useEffect(() => void consultar(), []);

  const estado = antigravity?.estado;
  useEffect(() => {
    if (estado === 'no-instalado') void consultar(fetch('/api/antigravity/instalar', { method: 'POST' }));
  }, [estado]);
  useEffect(() => {
    if (estado !== 'instalando' && !(estado === 'sin-sesion' && esperandoSesion)) return;
    const espera = setTimeout(() => void consultar(), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [antigravity, esperandoSesion]);

  return {
    antigravity,
    esperandoSesion,
    error,
    comprobar() {
      setAntigravity(undefined);
      void consultar();
    },
    async iniciarSesion() {
      setError(undefined);
      try {
        const res = await fetch('/api/antigravity/sesion', { method: 'POST' });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
        setEsperandoSesion(true);
      } catch (e) {
        setError(e instanceof Error && e.message ? e.message : 'No se ha podido contactar con la herramienta.');
      }
    },
  };
}
export type Antigravity = ReturnType<typeof useAntigravity>;

// In the bar, where the docente looks for it: says how Antigravity is and, while it isn't ready, opens its pantalla.
export function Aviso({ ag, abrir }: { ag: Antigravity; abrir: () => void }) {
  const { antigravity } = ag;
  if (!antigravity || antigravity.estado === 'listo')
    return (
      <p className="antigravity" role="status">
        <i aria-hidden="true" />
        {antigravity ? 'Antigravity está listo.' : 'Comprobando Antigravity…'}{' '}
        {antigravity && (
          <button aria-label="Volver a comprobar" title="Volver a comprobar" onClick={ag.comprobar}>
            ↻
          </button>
        )}
      </p>
    );
  // Installing is up to the tool; the rest is up to the docente, so it stands out.
  const instalando = antigravity.estado === 'instalando' || antigravity.estado === 'no-instalado';
  return (
    <p className="antigravity" role="status">
      <button className={`aviso-antigravity${instalando ? '' : ' falta'}`} onClick={abrir}>
        {instalando ? <span className="girando" aria-hidden="true" /> : <i aria-hidden="true" />}
        {instalando ? 'Instalando Antigravity…' : 'Falta conectar Antigravity'}
      </button>
    </p>
  );
}

export type Pantalla = 'intro' | 'recorrido' | 'antigravity';
const PANTALLAS: Pantalla[] = ['intro', 'recorrido', 'antigravity'];

// The first time, a window in the middle that the docente goes through before using the tool: what it is, the recorrido
// and Antigravity. Opened from the aviso (sola), it only has the pantalla of Antigravity.
export function Bienvenida({
  ag,
  pantalla,
  sola,
  pasar,
  recorrer,
  cerrar,
}: {
  ag: Antigravity;
  pantalla: Pantalla;
  sola: boolean;
  pasar: (p: Pantalla) => void;
  recorrer: () => void;
  cerrar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const i = PANTALLAS.indexOf(pantalla);
  return (
    // Escape doesn't close it: the docente leaves it with its own buttons.
    // A second Escape in a row may close it anyway (the browser's close watcher): then it opens again.
    <dialog
      ref={ref}
      className="bienvenida no-imprimir"
      aria-label="Bienvenida"
      onCancel={(e) => e.preventDefault()}
      onClose={(e) => e.currentTarget.showModal()}
    >
      {!sola && (
        <ol className="puntos" aria-label={`Paso ${i + 1} de ${PANTALLAS.length}`}>
          {PANTALLAS.map((p, j) => (
            <li key={p} className={j === i ? 'actual' : j < i ? 'hecho' : undefined} />
          ))}
        </ol>
      )}
      {pantalla === 'intro' && <Intro empezar={() => pasar('recorrido')} />}
      {pantalla === 'recorrido' && <PantallaRecorrido recorrer={recorrer} saltar={() => pasar('antigravity')} />}
      {pantalla === 'antigravity' && <PantallaAntigravity ag={ag} sola={sola} cerrar={cerrar} />}
    </dialog>
  );
}

function Intro({ empezar }: { empezar: () => void }) {
  return (
    <section>
      <svg className="birrete" width="48" height="42" viewBox="0 0 30 26" aria-hidden="true">
        <path d="M15 3 2 9l13 6 13-6z" fill="currentColor" />
        <path d="M7 12v6c0 2 3.6 4 8 4s8-2 8-4v-6l-8 3.7z" fill="currentColor" />
        <path d="M26 10v7" stroke="var(--acento)" strokeWidth="1.6" />
        <circle cx="26" cy="18.5" r="1.8" fill="var(--acento)" />
      </svg>
      <h2>Te damos la bienvenida a PFG Audit</h2>
      <p>Te ayuda a leer la memoria de un PFG y a preparar las preguntas de su defensa.</p>
      <ul className="ideas">
        <li>
          <b>Lee</b> la memoria y anota lo que te llame la atención.
        </li>
        <li>
          <b>Pide preguntas</b> al agente sobre cualquier texto, y abre hilos para entenderla mejor.
        </li>
        <li>
          <b>Llévalas al guion</b> y tenlo delante en el modo defensa.
        </li>
      </ul>
      <p className="aparte">Tus memorias se quedan en este equipo.</p>
      <div className="botones">
        <button className="principal" onClick={empezar}>
          Empezar
        </button>
      </div>
    </section>
  );
}

function PantallaRecorrido({ recorrer, saltar }: { recorrer: () => void; saltar: () => void }) {
  return (
    <section>
      <div className="cubierta-ejemplo" aria-hidden="true">
        <b>Sistema de control del Parque Isla Nublada</b>
        <small>Memoria de ejemplo · PFG inventado</small>
      </div>
      <h2>Practica con una memoria de ejemplo</h2>
      <p>
        Un recorrido de {PASOS.length} pasos por un PFG inventado: seleccionar un texto, pedir preguntas, llevarlas al guion, abrir un hilo,
        anotar y entrar en el modo defensa.
      </p>
      <p className="aparte">No necesita Antigravity ni gasta nada: las respuestas del agente vienen escritas.</p>
      <div className="botones">
        <button className="secundario" onClick={saltar}>
          Saltar el recorrido
        </button>
        <button className="principal" onClick={recorrer}>
          Empezar el recorrido
        </button>
      </div>
    </section>
  );
}

const PASOS_ANTIGRAVITY = ['Instalar Antigravity', 'Iniciar sesión con tu cuenta de Deusto', 'Comprobar tu licencia'];

// The step each estado is at; error has none, it can happen at any of them.
const PASO: Record<Disponibilidad['estado'], number | undefined> = {
  'no-instalado': 0,
  instalando: 0,
  'sin-sesion': 1,
  'sin-licencia': 2,
  'sin-modelo': 2,
  error: undefined,
  listo: 3,
};

function PantallaAntigravity({ ag, sola, cerrar }: { ag: Antigravity; sola: boolean; cerrar: () => void }) {
  const { antigravity, esperandoSesion } = ag;
  const paso = antigravity && PASO[antigravity.estado];
  const listo = antigravity?.estado === 'listo';
  const volverAComprobar = <button onClick={ag.comprobar}>Volver a comprobar</button>;

  // What to do at the current step, under it.
  function queHacer(i: number): ReactNode {
    if (i !== paso || !antigravity) return null;
    switch (antigravity.estado) {
      case 'no-instalado':
      case 'instalando':
        return <small role="status">Se instala solo en tu carpeta de usuario. Tarda unos minutos: puedes seguir mientras.</small>;
      case 'sin-sesion':
        return esperandoSesion ? (
          <small role="status">Sigue lo que dice la ventana de Antigravity que se ha abierto. Esto avanzará solo.</small>
        ) : (
          <>
            <small role="status">Se abrirá una ventana de Antigravity: elige «Google Cloud» y entra con tu cuenta de Deusto.</small>
            <button className="principal" onClick={() => void ag.iniciarSesion()}>
              Iniciar sesión con tu cuenta de Deusto
            </button>
          </>
        );
      case 'sin-licencia':
        return (
          <>
            <small role="status">
              Tu cuenta no tiene licencia de Antigravity (Gemini Enterprise). Pide al servicio de informática que te la active.
            </small>
            {volverAComprobar}
          </>
        );
      case 'sin-modelo':
        return (
          <>
            <small role="status">Tu cuenta de Antigravity no tiene el modelo que usa la herramienta ({antigravity.detalle}).</small>
            {volverAComprobar}
          </>
        );
    }
  }

  return (
    <section>
      <h2>{listo ? 'Antigravity está listo' : 'Conecta Antigravity'}</h2>
      <p>Antigravity es la IA de Google que usa la herramienta para proponer preguntas y responder en los hilos.</p>
      {antigravity?.estado === 'error' ? (
        <div className="fallo">
          <p role="status">
            No se ha podido comprobar Antigravity.{antigravity.detalle && <small> ({antigravity.detalle})</small>}
          </p>
          {volverAComprobar}
          <Informar className="informar" fallo={{ paso: 'bienvenida', error: antigravity.detalle }} />
        </div>
      ) : !antigravity ? (
        <p role="status">Comprobando Antigravity…</p>
      ) : (
        <ol className="pasos-antigravity">
          {PASOS_ANTIGRAVITY.map((t, i) => (
            <li key={t} className={paso !== undefined && i < paso ? 'hecho' : i === paso ? 'actual' : undefined} aria-current={i === paso ? 'step' : undefined}>
              <span className="numero" aria-hidden="true">
                {paso !== undefined && i < paso ? '✓' : i + 1}
              </span>
              <div>
                {t}
                {queHacer(i)}
              </div>
            </li>
          ))}
        </ol>
      )}
      {ag.error && (
        <p role="alert">
          {ag.error} <Informar className="informar" fallo={{ paso: 'bienvenida', error: ag.error }} />
        </p>
      )}
      {!listo && <p className="aparte">Sin Antigravity puedes leer, anotar y hacer el recorrido. Si lo dejas para más tarde, lo retomas desde el aviso de arriba a la derecha.</p>}
      <div className="botones">
        {listo ? (
          <button className="principal" onClick={cerrar}>
            {sola ? 'Cerrar' : 'Empezar a usar PFG Audit'}
          </button>
        ) : (
          <button className="secundario" onClick={cerrar}>
            {sola ? 'Cerrar' : 'Lo haré más tarde'}
          </button>
        )}
      </div>
    </section>
  );
}
