// PROTOTIPO, para tirar (rama prototipo-bienvenida). Pregunta: ¿cómo debe ser la bienvenida la primera vez?
// Tres variantes de una ventana central que bloquea la herramienta, sobre la herramienta de verdad, con ?variante=A|B|C:
//   A · Bienvenida → recorrido → Antigravity (idea 1)
//   B · Bienvenida → Antigravity → recorrido (idea 2)
//   C · Lista de tareas: las tres cosas a la vista, en el orden que quiera el docente
// Antigravity está simulado (no instala nada); el recorrido es el de verdad. Sin ?variante= la herramienta no cambia.
import { useEffect, useRef, useState, type ReactNode } from 'react';

type Simulado = 'no-instalado' | 'instalando' | 'sin-sesion' | 'esperando-sesion' | 'comprobando' | 'listo';
type Pantalla = 'intro' | 'recorrido' | 'antigravity';

const VARIANTES = { A: 'Bienvenida → recorrido → Antigravity', B: 'Bienvenida → Antigravity → recorrido', C: 'Lista de tareas' };
type Variante = keyof typeof VARIANTES;

const ORDEN: Record<Variante, Pantalla[]> = {
  A: ['intro', 'recorrido', 'antigravity'],
  B: ['intro', 'antigravity', 'recorrido'],
  C: ['intro', 'recorrido', 'antigravity'],
};

function leerVariante(): Variante | undefined {
  const v = new URLSearchParams(location.search).get('variante')?.toUpperCase();
  return import.meta.env.DEV && v && v in VARIANTES ? (v as Variante) : undefined;
}

// Antigravity de mentira: se instala en unos segundos, y la sesión y la licencia tardan un poco.
function useAntigravitySimulado() {
  const [estado, setEstado] = useState<Simulado>('no-instalado');
  const [progreso, setProgreso] = useState(0);
  useEffect(() => {
    if (estado === 'instalando') {
      const t = setInterval(() => setProgreso((p) => Math.min(100, p + 4)), 400);
      return () => clearInterval(t);
    }
    if (estado === 'esperando-sesion') {
      const t = setTimeout(() => setEstado('comprobando'), 4000);
      return () => clearTimeout(t);
    }
    if (estado === 'comprobando') {
      const t = setTimeout(() => setEstado('listo'), 2000);
      return () => clearTimeout(t);
    }
  }, [estado]);
  useEffect(() => {
    if (progreso >= 100 && estado === 'instalando') setEstado('sin-sesion');
  }, [progreso, estado]);
  return {
    estado,
    progreso,
    instalar: () => estado === 'no-instalado' && setEstado('instalando'),
    iniciarSesion: () => setEstado('esperando-sesion'),
    reiniciar: () => {
      setEstado('no-instalado');
      setProgreso(0);
    },
  };
}
type Antigravity = ReturnType<typeof useAntigravitySimulado>;

export function usePrototipoBienvenida({ recorrer }: { recorrer: () => void }) {
  const [variante, setVariante] = useState(leerVariante);
  const ag = useAntigravitySimulado();
  const [abierta, setAbierta] = useState(true);
  const [pantalla, setPantalla] = useState<Pantalla>('intro');
  // Abierta desde el aviso de la barra: solo la pantalla de Antigravity.
  const [soloAntigravity, setSoloAntigravity] = useState(false);
  const [saltada, setSaltada] = useState(false);
  // En A, al acabar el recorrido la ventana vuelve en la pantalla de Antigravity.
  const [enRecorrido, setEnRecorrido] = useState(false);

  // Antigravity tarda minutos: empieza a instalarse en cuanto se abre la ventana, en todas las variantes.
  useEffect(() => {
    if (variante) ag.instalar();
  }, [variante]);

  function reiniciar() {
    ag.reiniciar();
    setAbierta(true);
    setPantalla('intro');
    setSoloAntigravity(false);
    setSaltada(false);
    setEnRecorrido(false);
    setTimeout(() => ag.instalar(), 0);
  }
  function cambiar(v: Variante) {
    const url = new URL(location.href);
    url.searchParams.set('variante', v);
    history.replaceState(null, '', url);
    setVariante(v);
    reiniciar();
  }

  if (!variante) return { activo: false as const };

  const cerrar = () => {
    setAbierta(false);
    setSoloAntigravity(false);
  };
  const empezarRecorrido = () => {
    cerrar();
    setEnRecorrido(true);
    recorrer();
  };
  const mas_tarde = () => {
    setSaltada(true);
    if (variante === 'B' && !soloAntigravity) setPantalla('recorrido');
    else cerrar();
  };
  const abrirAntigravity = () => {
    setSoloAntigravity(true);
    setPantalla('antigravity');
    setAbierta(true);
  };

  const props = { variante, ag, pantalla, setPantalla, soloAntigravity, empezarRecorrido, mas_tarde, cerrar };
  const conmutador = (
    <Conmutador
      variante={variante}
      cambiar={cambiar}
      reiniciar={reiniciar}
      estado={`${abierta ? (soloAntigravity ? 'antigravity (desde el aviso)' : pantalla) : 'cerrada'} · Antigravity: ${ag.estado}${ag.estado === 'instalando' ? ` ${ag.progreso} %` : ''}${saltada ? ' · saltada' : ''}`}
    />
  );
  return {
    activo: true as const,
    aviso: <Aviso ag={ag} saltada={saltada} abrir={abrirAntigravity} />,
    // With the modal open the rest of the page is inert, so the bar goes inside it then.
    vista: abierta ? <Ventana {...props}>{conmutador}</Ventana> : conmutador,
    alTerminarRecorrido: () => {
      if (!enRecorrido) return;
      setEnRecorrido(false);
      if (variante === 'A' && ag.estado !== 'listo') {
        setPantalla('antigravity');
        setAbierta(true);
      }
      if (variante === 'C') setAbierta(true);
    },
  };
}

// Arriba a la derecha, donde hoy dice «Antigravity está listo».
function Aviso({ ag, saltada, abrir }: { ag: Antigravity; saltada: boolean; abrir: () => void }) {
  if (ag.estado === 'listo')
    return (
      <p className="antigravity" role="status">
        <i aria-hidden="true" /> Antigravity está listo.
      </p>
    );
  const pendiente = ag.estado === 'sin-sesion' || ag.estado === 'no-instalado';
  return (
    <button className={`proto-aviso ${pendiente ? 'falta' : ''}`} onClick={abrir}>
      {ag.estado === 'instalando' ? (
        <>
          <span className="proto-giro" aria-hidden="true" /> Instalando Antigravity… {ag.progreso} %
        </>
      ) : ag.estado === 'esperando-sesion' || ag.estado === 'comprobando' ? (
        <>
          <span className="proto-giro" aria-hidden="true" /> Comprobando tu cuenta…
        </>
      ) : (
        <>
          <i aria-hidden="true" /> {saltada ? 'Falta conectar Antigravity' : 'Conecta Antigravity'} <b>Conectar</b>
        </>
      )}
    </button>
  );
}

type PropsVentana = {
  variante: Variante;
  ag: Antigravity;
  pantalla: Pantalla;
  setPantalla: (p: Pantalla) => void;
  soloAntigravity: boolean;
  empezarRecorrido: () => void;
  mas_tarde: () => void;
  cerrar: () => void;
};

// Modal de verdad: el resto de la herramienta no se puede tocar hasta pasarla. Escape no la cierra.
function Ventana({ children, ...p }: PropsVentana & { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className={`proto-ventana proto-${p.variante}`} aria-label="Bienvenida" onCancel={(e) => e.preventDefault()}>
      {p.variante === 'C' && !p.soloAntigravity ? <ListaDeTareas {...p} /> : <Pasos {...p} />}
      {children}
    </dialog>
  );
}

// A y B: una pantalla tras otra, con puntos de progreso.
function Pasos(p: PropsVentana) {
  const orden = ORDEN[p.variante];
  const i = orden.indexOf(p.pantalla);
  const siguiente = () => p.setPantalla(orden[i + 1]);
  const ultima = i === orden.length - 1;
  return (
    <>
      {!p.soloAntigravity && (
        <ol className="proto-puntos" aria-label={`Paso ${i + 1} de ${orden.length}`}>
          {orden.map((o, j) => (
            <li key={o} className={j === i ? 'actual' : j < i ? 'hecho' : undefined} />
          ))}
        </ol>
      )}
      {p.pantalla === 'intro' && (
        <Intro>
          <button className="principal grande" onClick={siguiente}>
            Empezar
          </button>
        </Intro>
      )}
      {p.pantalla === 'recorrido' && (
        <PantallaRecorrido>
          <button className="secundario" onClick={ultima ? p.cerrar : siguiente}>
            {ultima ? 'Ir a mis memorias' : 'Saltar el recorrido'}
          </button>
          <button className="principal grande" onClick={p.empezarRecorrido}>
            Empezar el recorrido
          </button>
        </PantallaRecorrido>
      )}
      {p.pantalla === 'antigravity' && (
        <PantallaAntigravity ag={p.ag}>
          {p.ag.estado === 'listo' ? (
            <button className="principal grande" onClick={ultima || p.soloAntigravity ? p.cerrar : siguiente}>
              {ultima || p.soloAntigravity ? 'Empezar a usar PFG Audit' : 'Siguiente'}
            </button>
          ) : (
            <button className="secundario" onClick={p.mas_tarde}>
              {p.soloAntigravity ? 'Cerrar' : 'Lo haré más tarde'}
            </button>
          )}
        </PantallaAntigravity>
      )}
    </>
  );
}

// C: las tres tareas a la izquierda, siempre a la vista; Antigravity avanza solo mientras tanto.
function ListaDeTareas(p: PropsVentana) {
  const tareas: { id: Pantalla; titulo: string; hecha: boolean; detalle: string }[] = [
    { id: 'intro', titulo: 'Qué es PFG Audit', hecha: p.pantalla !== 'intro', detalle: '1 min' },
    { id: 'recorrido', titulo: 'Practica con el ejemplo', hecha: false, detalle: '6 pasos' },
    {
      id: 'antigravity',
      titulo: 'Conecta Antigravity',
      hecha: p.ag.estado === 'listo',
      detalle: p.ag.estado === 'instalando' ? `Instalando… ${p.ag.progreso} %` : p.ag.estado === 'listo' ? 'Listo' : 'Falta tu sesión',
    },
  ];
  return (
    <div className="proto-dos">
      <nav className="proto-tareas" aria-label="Primeros pasos">
        <h2>Primeros pasos</h2>
        <ul>
          {tareas.map((t) => (
            <li key={t.id}>
              <button aria-current={p.pantalla === t.id} onClick={() => p.setPantalla(t.id)}>
                <span className={`proto-marca ${t.hecha ? 'hecha' : ''}`} aria-hidden="true">
                  {t.hecha ? '✓' : ''}
                </span>
                <span>
                  {t.titulo}
                  <small>{t.detalle}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button className="secundario proto-cerrar" onClick={p.cerrar}>
          Empezar a usar PFG Audit
        </button>
      </nav>
      <div className="proto-panel">
        {p.pantalla === 'intro' && (
          <Intro>
            <button className="principal grande" onClick={() => p.setPantalla('recorrido')}>
              Siguiente
            </button>
          </Intro>
        )}
        {p.pantalla === 'recorrido' && (
          <PantallaRecorrido>
            <button className="principal grande" onClick={p.empezarRecorrido}>
              Empezar el recorrido
            </button>
          </PantallaRecorrido>
        )}
        {p.pantalla === 'antigravity' && <PantallaAntigravity ag={p.ag}>{null}</PantallaAntigravity>}
      </div>
    </div>
  );
}

function Intro({ children }: { children: ReactNode }) {
  return (
    <section className="proto-pantalla">
      <svg className="proto-logo" width="48" height="42" viewBox="0 0 30 26" aria-hidden="true">
        <path d="M15 3 2 9l13 6 13-6z" fill="currentColor" />
        <path d="M7 12v6c0 2 3.6 4 8 4s8-2 8-4v-6l-8 3.7z" fill="currentColor" />
        <path d="M26 10v7" stroke="var(--acento)" strokeWidth="1.6" />
        <circle cx="26" cy="18.5" r="1.8" fill="var(--acento)" />
      </svg>
      <h2>Te damos la bienvenida a PFG Audit</h2>
      <p>Te ayuda a leer la memoria de un PFG y a preparar las preguntas de su defensa.</p>
      <ul className="proto-ideas">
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
      <p className="proto-nota">Tus memorias se quedan en este equipo.</p>
      <div className="proto-botones">{children}</div>
    </section>
  );
}

function PantallaRecorrido({ children }: { children: ReactNode }) {
  return (
    <section className="proto-pantalla">
      <div className="proto-portada" aria-hidden="true">
        <b>Sistema de control del Parque Isla Nublada</b>
        <small>Memoria de ejemplo · PFG inventado</small>
      </div>
      <h2>Practica con una memoria de ejemplo</h2>
      <p>
        Un recorrido de 6 pasos por un PFG inventado: seleccionar un texto, pedir preguntas, llevarlas al guion, abrir un hilo,
        anotar y entrar en el modo defensa.
      </p>
      <p className="proto-nota">No necesita Antigravity ni gasta nada: las respuestas del agente vienen escritas.</p>
      <div className="proto-botones">{children}</div>
    </section>
  );
}

const PASOS_AG = ['Instalar Antigravity', 'Iniciar sesión con tu cuenta de Deusto', 'Comprobar tu licencia'];

function PantallaAntigravity({ ag, children }: { ag: Antigravity; children: ReactNode }) {
  const actual = { 'no-instalado': 0, instalando: 0, 'sin-sesion': 1, 'esperando-sesion': 1, comprobando: 2, listo: 3 }[ag.estado];
  return (
    <section className="proto-pantalla">
      <h2>{ag.estado === 'listo' ? 'Antigravity está listo' : 'Conecta Antigravity'}</h2>
      <p>Antigravity es la IA de Google que usa la herramienta para proponer preguntas y responder en los hilos.</p>
      <ol className="proto-ag">
        {PASOS_AG.map((t, i) => (
          <li key={t} className={i < actual ? 'hecho' : i === actual ? 'actual' : undefined}>
            <span className="proto-marca" aria-hidden="true">
              {i < actual ? '✓' : i + 1}
            </span>
            <div>
              {t}
              {i === actual && i === 0 && (
                <>
                  <small>Se instala solo en tu carpeta de usuario. Tarda unos minutos: puedes seguir mientras.</small>
                  <progress max={100} value={ag.progreso} />
                </>
              )}
              {i === actual && i === 1 && ag.estado === 'sin-sesion' && (
                <>
                  <small>Se abrirá una ventana de Antigravity: elige «Google Cloud» y entra con tu cuenta de Deusto.</small>
                  <button className="principal" onClick={ag.iniciarSesion}>
                    Iniciar sesión
                  </button>
                </>
              )}
              {i === actual && i === 1 && ag.estado === 'esperando-sesion' && (
                <small>
                  <span className="proto-giro" aria-hidden="true" /> Sigue los pasos en la ventana de Antigravity. Esto avanzará solo.
                </small>
              )}
              {i === actual && i === 2 && (
                <small>
                  <span className="proto-giro" aria-hidden="true" /> Comprobando que tu cuenta tiene licencia y el modelo…
                </small>
              )}
            </div>
          </li>
        ))}
      </ol>
      {ag.estado !== 'listo' && (
        <p className="proto-nota">
          Sin Antigravity puedes leer, anotar y hacer el recorrido. Si lo dejas para más tarde, lo retomas desde el aviso de arriba a la
          derecha.
        </p>
      )}
      <div className="proto-botones">{children}</div>
    </section>
  );
}

// La barra del prototipo: no es parte del diseño.
function Conmutador({ variante, cambiar, reiniciar, estado }: { variante: Variante; cambiar: (v: Variante) => void; reiniciar: () => void; estado: string }) {
  const claves = Object.keys(VARIANTES) as Variante[];
  const mover = (d: number) => cambiar(claves[(claves.indexOf(variante) + d + claves.length) % claves.length]);
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      mover(e.key === 'ArrowLeft' ? -1 : 1);
    }
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  });
  return (
    <div className="proto-conmutador">
      <button onClick={() => mover(-1)} aria-label="Variante anterior" title="Alt+←">
        ←
      </button>
      <b>
        {variante} · {VARIANTES[variante]}
      </b>
      <button onClick={() => mover(1)} aria-label="Variante siguiente" title="Alt+→">
        →
      </button>
      <button onClick={reiniciar}>Primera vez otra vez</button>
      <small>{estado}</small>
    </div>
  );
}
