// PROTOTIPO #32, desechable: no entra en main. Tres disposiciones del modo defensa sobre el B5 actual,
// en el lector real, conmutables con ?variant=A|B|C y la barra flotante (solo en `npm run dev`).
// De mentira: el contexto y los hilos de cada pregunta (aún no existen). Los apuntes viven en memoria: se pierden al recargar.
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Mensaje } from '../server/chat.ts';
import { MOTIVOS, guion, type Hilo } from '../server/hilos.ts';
import { Pagina, type Tamano } from './Lector.tsx';
import type { Estado } from './Margen.tsx';
import './defensa-prototipo.css';

export type Variante = 'A' | 'B' | 'C';
const VARIANTES: Record<Variante, string> = { A: 'Marco B5', B: 'Guion vivo', C: 'Una a una' };
export type Apuntes = Record<string, string>; // 'general' and one per pregunta id

type Pregunta = Hilo & { contexto?: string; hilo?: Mensaje[] };

// ---------- Variant in the URL and the floating switcher ----------

export function useVariante() {
  const [variante, setVariante] = useState<Variante>(() => {
    const v = new URLSearchParams(location.search).get('variant');
    return v && v in VARIANTES ? (v as Variante) : 'A';
  });
  const cambiar = (v: Variante) => {
    const url = new URL(location.href);
    url.searchParams.set('variant', v);
    history.replaceState(null, '', url);
    setVariante(v);
  };
  return [variante, cambiar] as const;
}

export function Conmutador({ variante, cambiar }: { variante: Variante; cambiar: (v: Variante) => void }) {
  const claves = Object.keys(VARIANTES) as Variante[];
  const mover = (paso: number) => cambiar(claves[(claves.indexOf(variante) + paso + claves.length) % claves.length]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const alTeclear = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowLeft') mover(-1);
      if (e.key === 'ArrowRight') mover(1);
    };
    addEventListener('keydown', alTeclear);
    return () => removeEventListener('keydown', alTeclear);
  });
  if (!import.meta.env.DEV) return null;
  return (
    <div className="conmutador no-imprimir" aria-label="Prototipo: variante">
      <button aria-label="Variante anterior" onClick={() => mover(-1)}>←</button>
      <span>
        Prototipo #32 · {variante} ({VARIANTES[variante]})
      </span>
      <button aria-label="Variante siguiente" onClick={() => mover(1)}>→</button>
    </div>
  );
}

// How each variant enters the modo defensa from the reading nav (where «Ver el guion» was).
export function EntradaDefensa({ variante, entrar }: { variante: Variante; entrar: () => void }) {
  if (variante === 'B') return <Modo defensa={false} cambiar={(d) => d && entrar()} />;
  return (
    <button className="principal" onClick={entrar}>
      {variante === 'C' ? 'Empezar la defensa' : 'Modo defensa'}
    </button>
  );
}

function Modo({ defensa, cambiar }: { defensa: boolean; cambiar: (defensa: boolean) => void }) {
  return (
    <div className="modo" role="group" aria-label="Modo">
      <button aria-pressed={!defensa} onClick={() => cambiar(false)}>Lectura</button>
      <button aria-pressed={defensa} onClick={() => cambiar(true)}>Defensa</button>
    </div>
  );
}

// ---------- Stubs for what v2 adds ----------

const corta = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);

const contextoFalso = (h: Hilo) =>
  h.cita
    ? `En la página ${h.pagina} de tu memoria dices: «${corta(h.cita, 90)}». Me interesa cómo llegaste a eso.`
    : `Vamos a la página ${h.pagina} de tu memoria.`;

const hiloFalso = (h: Hilo): Mensaje[] => [
  { rol: 'docente', texto: '¿La memoria justifica esto en algún sitio?', pagina: h.pagina, ...(h.cita && { seleccion: corta(h.cita, 60) }) },
  {
    rol: 'chat',
    partes: [
      'Solo en parte. La ',
      { pagina: h.pagina, existe: true },
      ' lo afirma, pero no cita ninguna medición ni lo compara con alternativas. Lo más cercano es la tabla de la sección siguiente.',
    ],
  },
  { rol: 'docente', texto: '¿Cómo se lo pregunto sin que suene a pillada?', pagina: h.pagina },
  {
    rol: 'chat',
    partes: ['Puedes situarle en la ', { pagina: h.pagina, existe: true }, ' y pedirle que cuente qué alternativas consideró antes de decidir.'],
  },
];

// The elegidas in reading order (as the guion orders them), with the stubbed contexto and hilo.
function preguntasDefensa(estado: Estado | undefined, parrafos: string[][], chat: Mensaje[]): Pregunta[] {
  const hilos = estado?.hilos ?? [];
  return guion(hilos, parrafos.map((p, i) => ({ numero: i + 1, parrafos: p }))).map((e, i) => {
    const h = hilos.find((x) => x.id === e.id)!;
    return { ...h, contexto: i % 3 === 2 ? undefined : contextoFalso(h), hilo: i % 2 ? undefined : chat.length ? chat : hiloFalso(h) };
  });
}

// ---------- Shared pieces (content, not layout) ----------

type Salto = { pagina: number; vez: number };

// The memoria fitted to its column; it jumps to the cita of the pregunta being asked.
function Memoria({ pdf, tamanos, preguntas, actual, salto }: { pdf: PDFDocumentProxy; tamanos: Tamano[]; preguntas: Pregunta[]; actual?: Pregunta; salto?: Salto }) {
  const caja = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState<number>();
  const paginas = () => caja.current?.querySelector('.paginas')?.children;

  useLayoutEffect(() => {
    const ajustar = () => setEscala(Math.min(2, Math.max(0.3, (caja.current!.clientWidth - 40) / Math.max(...tamanos.map((t) => t.ancho)))));
    ajustar();
    const observador = new ResizeObserver(ajustar);
    observador.observe(caja.current!);
    return () => observador.disconnect();
  }, [tamanos]);

  useEffect(() => {
    if (salto) paginas()?.[salto.pagina - 1]?.scrollIntoView();
  }, [salto]);

  useEffect(() => {
    if (!actual || !escala) return;
    paginas()?.[actual.pagina - 1]?.scrollIntoView();
    let intentos = 30;
    let t: ReturnType<typeof setTimeout>;
    const buscar = () => {
      const marca = paginas()?.[actual.pagina - 1]?.querySelector(`.h-${CSS.escape(actual.id)}`);
      if (marca) marca.scrollIntoView({ block: 'center' });
      else if (--intentos > 0) t = setTimeout(buscar, 100);
    };
    if (actual.cita) buscar();
    return () => clearTimeout(t);
  }, [actual?.id, escala]);

  return (
    <div className="memoria-defensa no-imprimir" ref={caja} aria-label="Memoria">
      <div className="paginas">
        {escala &&
          tamanos.map((tamano, i) => (
            <Pagina
              key={i}
              pdf={pdf}
              numero={i + 1}
              tamano={tamano}
              escala={escala}
              marcas={preguntas
                .filter((p) => p.pagina === i + 1 && p.cita)
                .map((p) => ({ cita: p.cita, clase: `m-${p.motivo} h-${p.id} elegido${p.id === actual?.id ? ' actual' : ''}` }))}
            />
          ))}
      </div>
    </div>
  );
}

const Cabecera = ({ p }: { p: Pregunta }) => (
  <>
    <i className={`punto m-${p.motivo}`} />
    {MOTIVOS[p.motivo]} · p. {p.pagina}
  </>
);

function Ficha({ p }: { p: Pregunta }) {
  return (
    <div className="ficha">
      {p.contexto && (
        <p className="contexto">
          <span>Contexto</span>
          {p.contexto}
        </p>
      )}
      <p className="formulacion">{p.pregunta}</p>
      {p.repreguntas.length > 0 && (
        <ul className="repreguntas" aria-label="Repreguntas">
          {p.repreguntas.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
      {p.cita ? <blockquote>{p.cita}</blockquote> : <p className="porque">Página entera</p>}
      {p.porque && <p className="porque">{p.porque}</p>}
    </div>
  );
}

function HiloLectura({ mensajes, irA }: { mensajes?: Mensaje[]; irA: (pagina: number) => void }) {
  if (!mensajes) return <p className="nota">Esta pregunta no tiene hilo.</p>;
  return (
    <ol className="mensajes hilo-lectura" aria-label="Hilo de la pregunta">
      {mensajes.map((m, i) =>
        m.rol === 'docente' ? (
          <li key={i} className="docente">
            <small>
              Página {m.pagina}
              {m.seleccion && ` · «${m.seleccion}»`}
            </small>
            <p>{m.texto}</p>
          </li>
        ) : (
          <li key={i} className="respuesta">
            <p>
              {m.partes.map((pt, j) =>
                typeof pt === 'string' ? (
                  pt
                ) : (
                  <button key={j} className="cita-pagina" onClick={() => irA(pt.pagina)}>
                    p. {pt.pagina}
                  </button>
                ),
              )}
            </p>
          </li>
        ),
      )}
    </ol>
  );
}

type PropsApunte = { clave: string; apuntes: Apuntes; apuntar: (clave: string, texto: string) => void; etiqueta?: string; filas?: number };

// On screen a text box; printed, its text or a blank to write by hand.
function Apunte({ clave, apuntes, apuntar, etiqueta = 'Apunte', filas = 4 }: PropsApunte) {
  const texto = apuntes[clave] ?? '';
  const general = clave === 'general';
  return (
    <label className={`apunte${general ? ' general' : ''}`}>
      {etiqueta && <span className="etiqueta">{etiqueta}</span>}
      <textarea
        className="no-imprimir"
        rows={filas}
        value={texto}
        onChange={(e) => apuntar(clave, e.target.value)}
        placeholder={general ? 'La exposición, las preguntas del resto del tribunal, lo que surja…' : 'Lo que responde el estudiante…'}
      />
      <span className={`solo-imprimir ${texto ? 'impreso' : 'hueco'}`}>{texto}</span>
    </label>
  );
}

type Comunes = { nombre: string; preguntas: Pregunta[]; apuntes: Apuntes; apuntar: (clave: string, texto: string) => void };

// Every pregunta with all its fields and its apunte: A's repaso and what A prints.
function Hoja({ nombre, preguntas, apuntes, apuntar }: Comunes) {
  return (
    <section className="hoja hoja-defensa" aria-label="Guion">
      <h2>{nombre}</h2>
      <Apunte clave="general" etiqueta="Apunte general" apuntes={apuntes} apuntar={apuntar} filas={3} />
      <ol>
        {preguntas.map((p, i) => (
          <li key={p.id}>
            <h3>
              {i + 1} · <Cabecera p={p} />
            </h3>
            <Ficha p={p} />
            <Apunte clave={p.id} apuntes={apuntes} apuntar={apuntar} />
          </li>
        ))}
      </ol>
    </section>
  );
}

// Formulación beside its apunte: C's last step and what C prints.
function Evaluacion({ nombre, preguntas, apuntes, apuntar }: Comunes) {
  return (
    <section className="evaluacion" aria-label="Evaluación">
      <h2>{nombre}</h2>
      <Apunte clave="general" etiqueta="Apunte general" apuntes={apuntes} apuntar={apuntar} filas={3} />
      <table>
        <thead>
          <tr>
            <th>Pregunta</th>
            <th>Apunte</th>
          </tr>
        </thead>
        <tbody>
          {preguntas.map((p, i) => (
            <tr key={p.id}>
              <td>
                <p className="meta">
                  {i + 1} · <Cabecera p={p} />
                </p>
                <p className="formulacion">{p.pregunta}</p>
                {p.repreguntas.length > 0 && (
                  <ul className="repreguntas">
                    {p.repreguntas.map((r, j) => (
                      <li key={j}>{r}</li>
                    ))}
                  </ul>
                )}
              </td>
              <td>
                <Apunte clave={p.id} etiqueta="" apuntes={apuntes} apuntar={apuntar} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

type PropsVariante = Comunes & {
  memoria: (actual?: Pregunta) => ReactNode;
  irA: (pagina: number) => void;
  salir: () => void;
};

// ---------- A · Marco B5: the reading's three zones, repurposed ----------
// Left: índice → the preguntas, chat → the hilo (read only). Centre: the memoria. Right: margen → the pregunta and its apunte.

function VarianteA({ memoria, irA, salir, ...comunes }: PropsVariante) {
  const { preguntas, apuntes, apuntar } = comunes;
  const [sel, setSel] = useState(preguntas[0].id);
  const actual = preguntas.find((p) => p.id === sel);
  const n = actual ? preguntas.indexOf(actual) + 1 : 0;

  return (
    <div className="defensa var-a">
      <div className="izq no-imprimir">
        <nav className="lista-preguntas" aria-label="Preguntas elegidas">
          <h2>Preguntas elegidas · {preguntas.length}</h2>
          <ol>
            {preguntas.map((p, i) => (
              <li key={p.id}>
                <button aria-current={p.id === sel || undefined} onClick={() => setSel(p.id)}>
                  <span className="num">{i + 1}</span>
                  <span className="meta">
                    <Cabecera p={p} />
                    {apuntes[p.id] && <span className="con-apunte" title="Tiene apunte"> ✎</span>}
                  </span>
                  <span className="texto">{p.pregunta}</span>
                </button>
              </li>
            ))}
          </ol>
          <button className="repaso" aria-current={sel === 'repaso' || undefined} onClick={() => setSel('repaso')}>
            Repaso: todas con sus apuntes
          </button>
        </nav>
        <section className="hilo-a" aria-label="Hilo de la pregunta">
          <h2>
            Hilo {actual?.hilo && <small>· solo lectura</small>}
          </h2>
          {actual ? <HiloLectura mensajes={actual.hilo} irA={irA} /> : <p className="nota">Elige una pregunta para ver su hilo.</p>}
        </section>
      </div>
      <div className="centro">
        <nav className="barra-defensa no-imprimir">
          <button onClick={salir}>← Volver a la lectura</button>
          <b>{actual ? `Pregunta ${n} de ${preguntas.length}` : 'Repaso'}</b>
          <button onClick={() => print()}>Imprimir el guion</button>
        </nav>
        {actual ? (
          memoria(actual)
        ) : (
          <div className="repaso-a no-imprimir">
            <Hoja {...comunes} />
          </div>
        )}
      </div>
      <aside className="der no-imprimir" aria-label="Pregunta">
        {actual ? (
          <>
            <p className="meta">
              Pregunta {n} · <Cabecera p={actual} />
            </p>
            <Ficha p={actual} />
            <Apunte clave={actual.id} apuntes={apuntes} apuntar={apuntar} />
          </>
        ) : (
          <p className="nota">En el repaso tienes todas las preguntas con sus apuntes, y es lo que se imprime.</p>
        )}
        <Apunte clave="general" etiqueta="Apunte general" apuntes={apuntes} apuntar={apuntar} filas={3} />
      </aside>
      <div className="solo-imprimir">
        <Hoja {...comunes} />
      </div>
    </div>
  );
}

// ---------- B · Guion vivo: the guion is the screen, the memoria follows it ----------

function VarianteB({ memoria, irA, salir, ...comunes }: PropsVariante) {
  const { nombre, preguntas, apuntes, apuntar } = comunes;
  const [sel, setSel] = useState(preguntas[0].id);
  const [repaso, setRepaso] = useState(false);
  const actual = preguntas.find((p) => p.id === sel);

  return (
    <div className={`defensa var-b${repaso ? ' en-repaso' : ''}`}>
      <div className="hoja-b">
        <nav className="barra-defensa no-imprimir">
          <Modo defensa cambiar={(d) => !d && salir()} />
          <label>
            <input type="checkbox" checked={repaso} onChange={(e) => setRepaso(e.target.checked)} /> Repaso: solo formulaciones y apuntes
          </label>
          <button onClick={() => print()}>Imprimir</button>
        </nav>
        <article className="hoja hoja-defensa">
          <h2>{nombre}</h2>
          <Apunte clave="general" etiqueta="Apunte general" apuntes={apuntes} apuntar={apuntar} filas={3} />
          <ol>
            {preguntas.map((p, i) => (
              // Clicking or writing in a pregunta takes the memoria to its cita.
              <li key={p.id} className={p.id === sel ? 'activa' : undefined} onClick={() => setSel(p.id)} onFocusCapture={() => setSel(p.id)}>
                <h3>
                  {i + 1} · <Cabecera p={p} />
                </h3>
                <Ficha p={p} />
                {p.hilo && (
                  <details className="no-imprimir">
                    <summary>Hilo · {p.hilo.length} mensajes · solo lectura</summary>
                    <HiloLectura mensajes={p.hilo} irA={irA} />
                  </details>
                )}
                <Apunte clave={p.id} apuntes={apuntes} apuntar={apuntar} filas={2} />
              </li>
            ))}
          </ol>
        </article>
      </div>
      {!repaso && <div className="memoria-b no-imprimir">{memoria(actual)}</div>}
    </div>
  );
}

// ---------- C · Una a una: the defensa as a sequence, full window ----------

function VarianteC({ memoria, irA, salir, ...comunes }: PropsVariante) {
  const { preguntas, apuntes, apuntar } = comunes;
  const ultimo = preguntas.length + 1; // 0 exposición, 1..n preguntas, n+1 evaluación
  const [paso, setPaso] = useState(0);
  const [verHilo, setVerHilo] = useState(false);
  const actual = paso >= 1 && paso <= preguntas.length ? preguntas[paso - 1] : undefined;
  useEffect(() => setVerHilo(false), [paso]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => e.key === 'Escape' && (verHilo ? setVerHilo(false) : salir());
    addEventListener('keydown', alTeclear);
    return () => removeEventListener('keydown', alTeclear);
  }, [verHilo]);

  return (
    <div className="defensa var-c">
      <header className="pasos no-imprimir">
        <ol aria-label="Pasos de la defensa">
          <li>
            <button aria-current={paso === 0} onClick={() => setPaso(0)}>
              Exposición{apuntes.general && <span className="con-apunte"> ✎</span>}
            </button>
          </li>
          {preguntas.map((p, i) => (
            <li key={p.id}>
              <button aria-current={paso === i + 1} onClick={() => setPaso(i + 1)} title={p.pregunta}>
                <i className={`punto m-${p.motivo}`} />
                {i + 1}
                {apuntes[p.id] && <span className="con-apunte"> ✎</span>}
              </button>
            </li>
          ))}
          <li>
            <button aria-current={paso === ultimo} onClick={() => setPaso(ultimo)}>
              Evaluación
            </button>
          </li>
        </ol>
        <button disabled={paso === 0} onClick={() => setPaso(paso - 1)}>‹ Anterior</button>
        <button className="principal" disabled={paso === ultimo} onClick={() => setPaso(paso + 1)}>Siguiente ›</button>
        <button onClick={() => print()}>Imprimir</button>
        <button onClick={salir}>Salir · Esc</button>
      </header>
      {paso === ultimo ? (
        <div className="evaluacion-c no-imprimir">
          <Evaluacion {...comunes} />
        </div>
      ) : (
        <div className="escena no-imprimir">
          <div className="memoria-c">
            {memoria(actual)}
            {verHilo && actual && (
              <aside className="cajon" aria-label="Hilo de la pregunta">
                <header>
                  <h2>Hilo · solo lectura</h2>
                  <button aria-label="Cerrar el hilo" onClick={() => setVerHilo(false)}>×</button>
                </header>
                <HiloLectura mensajes={actual.hilo} irA={irA} />
              </aside>
            )}
          </div>
          <div className="atril">
            {actual ? (
              <>
                <p className="meta">
                  Pregunta {paso} de {preguntas.length} · <Cabecera p={actual} />
                </p>
                <Ficha p={actual} />
                <button className="ver-hilo" disabled={!actual.hilo} onClick={() => setVerHilo(!verHilo)}>
                  {!actual.hilo ? 'Sin hilo' : verHilo ? 'Ocultar el hilo' : `Ver el hilo · ${actual.hilo.length} mensajes`}
                </button>
                <Apunte clave={actual.id} apuntes={apuntes} apuntar={apuntar} filas={8} />
              </>
            ) : (
              <>
                <p className="meta">Exposición</p>
                <p className="nota">Mientras el estudiante expone. Después, las preguntas del resto del tribunal o lo que surja.</p>
                <Apunte clave="general" etiqueta="Apunte general" apuntes={apuntes} apuntar={apuntar} filas={14} />
              </>
            )}
          </div>
        </div>
      )}
      <div className="solo-imprimir">
        <Evaluacion {...comunes} />
      </div>
    </div>
  );
}

// ---------- The host: data for whichever variant is on ----------

type Props = {
  variante: Variante;
  id: string;
  nombre: string;
  pdf: PDFDocumentProxy;
  tamanos: Tamano[];
  estado?: Estado;
  parrafos: string[][];
  apuntes: Apuntes;
  setApuntes: (f: (a: Apuntes) => Apuntes) => void;
  salir: () => void;
};

export function DefensaPrototipo({ variante, id, nombre, pdf, tamanos, estado, parrafos, apuntes, setApuntes, salir }: Props) {
  const [chat, setChat] = useState<Mensaje[]>([]);
  const [salto, setSalto] = useState<Salto>();
  useEffect(() => {
    void fetch(`/api/memorias/${id}/chat`)
      .then((r) => r.json())
      .then((c) => setChat(c.mensajes ?? []), () => {});
  }, [id]);

  const preguntas = preguntasDefensa(estado, parrafos, chat);
  if (!preguntas.length)
    return (
      <div className="defensa vacia">
        <p>Aún no has elegido ninguna pregunta. Elige alguna en la lectura y vuelve.</p>
        <button onClick={salir}>Volver a la lectura</button>
      </div>
    );

  const props: PropsVariante = {
    nombre,
    preguntas,
    apuntes,
    apuntar: (clave, texto) => setApuntes((a) => ({ ...a, [clave]: texto })),
    memoria: (actual) => <Memoria pdf={pdf} tamanos={tamanos} preguntas={preguntas} actual={actual} salto={salto} />,
    irA: (pagina) => setSalto({ pagina, vez: Date.now() }),
    salir,
  };
  // Keyed: each variant starts on its first pregunta.
  if (variante === 'B') return <VarianteB key="B" {...props} />;
  if (variante === 'C') return <VarianteC key="C" {...props} />;
  return <VarianteA key="A" {...props} />;
}
