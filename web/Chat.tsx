import { useCallback, useContext, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Markdown, { type Components } from 'react-markdown';
import { describirAmbito, paginasDeCita, tituloDe, tituloVisible, type Mensaje, type ResumenHilo } from '../server/chat.ts';
import type { Pregunta } from '../server/preguntas.ts';
import { Informar, errorDe, falloDe } from './Informar.tsx';
import { FormPregunta, type Crear } from './Margen.tsx';
import { guardar, leer } from './preferencias.ts';
import { MensajeDelRecorrido } from './Recorrido.tsx';

// While an answer is on its way, how often the hilo asks whether it has arrived.
const ESPERA_MS = 1000;

// The hilos of a memoria and which one is open; the open one is remembered for the way back.
export function useHilos(id: string) {
  const [hilos, setHilos] = useState<ResumenHilo[]>([]);
  const [abierto, setAbierto] = useState<string | undefined>(() => leer(`hilo-abierto:${id}`, undefined));
  const [error, setError] = useState<string>();
  // The selection a hilo just opened from the selection bar starts with, as the context of its message, not its text.
  const [contextoInicial, setContextoInicial] = useState<{ hilo: string; texto: string }>();
  // The copy a pregunta keeps of a hilo deleted since, shown to read in place of a hilo until another is opened.
  const [copia, setCopia] = useState<Mensaje[]>();

  const recargar = useCallback(
    () =>
      fetch(`/api/memorias/${id}/hilos`)
        .then((r) => r.json())
        .then((r) => setHilos(r.hilos))
        .catch(() => setError('No se han podido recuperar los hilos.')),
    [id],
  );
  useEffect(() => {
    void recargar();
  }, [recargar]);

  const abrir = (hilo: string | undefined) => {
    setCopia(undefined);
    setAbierto(hilo);
    guardar(`hilo-abierto:${id}`, hilo ?? null);
  };

  // contexto: the selection its first message is about.
  async function nuevo(ambito?: object, contexto?: string) {
    const res = await fetch(`/api/memorias/${id}/hilos`, { method: 'POST', body: JSON.stringify(ambito ?? {}) });
    const hilo = await res.json();
    if (!res.ok) throw new Error(hilo.error);
    setHilos((h) => [...h, hilo]);
    setContextoInicial(contexto ? { hilo: hilo.id, texto: contexto } : undefined);
    abrir(hilo.id);
    return hilo as ResumenHilo;
  }

  async function renombrar(hilo: string, titulo: string) {
    const res = await fetch(`/api/memorias/${id}/hilos/${hilo}`, { method: 'PATCH', body: JSON.stringify({ titulo }) });
    const cambiado = await res.json();
    if (!res.ok) throw new Error(cambiado.error);
    setHilos((h) => h.map((x) => (x.id === hilo ? cambiado : x)));
  }

  async function borrar(hilo: string) {
    const res = await fetch(`/api/memorias/${id}/hilos/${hilo}`, { method: 'DELETE' });
    if (!res.ok) throw new Error((await res.json()).error);
    setHilos((h) => h.filter((x) => x.id !== hilo));
    abrir(undefined);
  }

  // A remembered hilo that no longer exists opens nothing.
  const actual = hilos.find((h) => h.id === abierto);
  const nombre = (h: ResumenHilo) => tituloVisible(h, hilos);
  return { hilos, actual, abrir, nuevo, renombrar, borrar, recargar, error, contextoInicial, nombre, copia, leerCopia: setCopia };
}

export type Hilos = ReturnType<typeof useHilos>;

type Props = {
  id: string;
  hilos: Hilos;
  pagina: number;
  seleccion: string;
  parrafos: string[];
  irA: (pagina: number) => void;
  crear: Crear;
  // The preguntas the docente asked for in a hilo, for the margin.
  alRecibirPreguntas: (preguntas: Pregunta[]) => void;
};

const TECLA = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const TRAZO = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' } as const;
const Icono = {
  lista: (
    <svg {...TRAZO} aria-hidden="true">
      <path d="M3 4h10M3 8h10M3 12h6" />
    </svg>
  ),
  mas: (
    <svg {...TRAZO} aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  ),
  papelera: (
    <svg {...TRAZO} aria-hidden="true">
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
    </svg>
  ),
  cerrar: (
    <svg {...TRAZO} aria-hidden="true">
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  ),
  enviar: (
    <svg {...TRAZO} aria-hidden="true">
      <path d="M8 13V3M4 7l4-4 4 4" />
    </svg>
  ),
};

// One message of a hilo; its page links move the memoria.
// informar: in the live hilo, an answer whose preguntas failed lets the docente report it (not in read-only copies).
export function MensajeDelHilo({ m, irA, informar }: { m: Mensaje; irA: (pagina: number) => void; informar?: boolean }) {
  if (m.rol === 'docente')
    return (
      <li className="docente">
        <small>Página {m.pagina}</small>
        {m.seleccion && (
          <blockquote className="cita-mensaje" title={m.seleccion}>
            {m.seleccion}
          </blockquote>
        )}
        <p>{m.texto}</p>
      </li>
    );
  // Each page cite goes in as a link to its parte, so it stays inside the paragraph, list or bold around it.
  const texto = m.partes.map((p, i) => (typeof p === 'string' ? p : `[p. ${paginasDeCita(p)}](#cita-${i})`)).join('');
  const enlace: Components['a'] = ({ href = '', children }) => {
    const p = href.startsWith('#cita-') ? m.partes[Number(href.slice(6))] : undefined;
    if (typeof p !== 'object')
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    return p.existe ? (
      <button className="cita-pagina" aria-label={`Ir a la página ${p.pagina}`} onClick={() => irA(p.pagina)}>
        p. {paginasDeCita(p)}
      </button>
    ) : (
      <s title="La memoria no tiene esa página">p. {paginasDeCita(p)}</s>
    );
  };
  return (
    <li className="respuesta">
      <div className="markdown">
        <Markdown components={{ a: enlace }}>{texto}</Markdown>
      </div>
      {informar && m.fallo && <Informar className="informar" fallo={{ causa: m.fallo.causa, paso: 'preguntas', error: m.fallo.detalle }} />}
    </li>
  );
}

// The conversations with the memoria, beside the reader: the list of hilos or the one open.
export function Chat(props: Props) {
  const { hilos } = props;
  const [error, setError] = useState<string>();
  const nuevo = () => {
    setError(undefined);
    hilos.nuevo().catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido abrir el hilo.'));
  };
  const conversacion = hilos.copia ? (
    <CopiaDelHilo mensajes={hilos.copia} volver={() => hilos.abrir(undefined)} irA={props.irA} />
  ) : (
    hilos.actual && <Conversacion key={hilos.actual.id} hilo={hilos.actual} nuevo={nuevo} {...props} />
  );

  return (
    <aside className="chat no-imprimir" aria-label="Chat con la memoria" data-recorrido="chat">
      {conversacion ?? (
        <>
          <div className="cab-lista">
            <h2>Chat con la memoria</h2>
            <button className="icono" aria-label="Hilo nuevo" title="Hilo nuevo sobre toda la memoria" onClick={nuevo}>
              {Icono.mas}
            </button>
          </div>
          {(error || hilos.error) && <p role="alert">{error ?? hilos.error}</p>}
          <ul className="hilos" aria-label="Hilos">
            {hilos.hilos.map((h) => (
              <li key={h.id}>
                <button onClick={() => hilos.abrir(h.id)}>{hilos.nombre(h)}</button>
                <small>{describirAmbito(h.ambito)}</small>
              </li>
            ))}
          </ul>
          {hilos.hilos.length === 0 && <p className="nota">Pulsa + para abrir un hilo sobre toda la memoria.</p>}
        </>
      )}
    </aside>
  );
}

// The copy a pregunta keeps of a hilo deleted since: to read, with no box to write in.
function CopiaDelHilo({ mensajes, volver, irA }: { mensajes: Mensaje[]; volver: () => void; irA: (pagina: number) => void }) {
  const titulo = tituloDe(mensajes.find((m) => m.rol === 'docente')?.texto ?? '');
  return (
    <section className="hilo" aria-label={`Copia del hilo: ${titulo}`}>
      <div className="cab-hilo">
        <button className="icono" aria-label="Volver a los hilos" title="Hilos" onClick={volver}>
          {Icono.lista}
        </button>
        <span className="titulo-hilo">
          <span>{titulo}</span>
        </span>
      </div>
      <p className="ambito-hilo">El hilo se borró: esta es la copia que guardó la pregunta.</p>
      <ol role="log" className="mensajes">
        {mensajes.map((m, i) => (
          <MensajeDelHilo key={i} m={m} irA={irA} />
        ))}
      </ol>
    </section>
  );
}

// The hilo's name; a click turns it into a box to change it. Enter or leaving it keeps the change, Escape drops it.
function TituloEditable({ hilo, hilos }: { hilo: ResumenHilo; hilos: Hilos }) {
  const [valor, setValor] = useState<string>();
  const [error, setError] = useState<string>();
  const nombre = hilos.nombre(hilo);

  function guardarNombre() {
    const titulo = valor?.trim();
    setValor(undefined);
    if (titulo && titulo !== hilo.titulo)
      hilos.renombrar(hilo.id, titulo).catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido renombrar.'));
  }
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') guardarNombre();
    if (e.key === 'Escape') setValor(undefined);
  };

  if (valor === undefined)
    return (
      <button className="titulo-hilo" title="Clica para cambiar el nombre" onClick={() => setValor(hilo.titulo)}>
        <span>{nombre}</span>
        {error && <span role="alert" className="error-titulo">{error}</span>}
      </button>
    );
  return (
    <input
      className="titulo-hilo"
      aria-label="Nombre del hilo"
      value={valor}
      placeholder={nombre}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValor(e.target.value)}
      onBlur={guardarNombre}
      onKeyDown={tecla}
    />
  );
}

// One hilo: its title, its ámbito and its conversation. An answer on its way is shown until it arrives,
// even if the docente left the memoria and came back.
function Conversacion({
  id,
  hilo,
  hilos,
  pagina,
  seleccion,
  irA,
  crear,
  alRecibirPreguntas,
  nuevo,
}: Props & { hilo: ResumenHilo; nuevo: () => void }) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [pendiente, setPendiente] = useState<Mensaje>();
  // During the recorrido, the message its step asks to send comes written.
  const escrito = useContext(MensajeDelRecorrido);
  const [texto, setTexto] = useState(escrito ?? '');
  // The context of the next message: the selection it opened on, or the last one made. Dropped on another page.
  const [adjunta, setAdjunta] = useState(() => (hilos.contextoInicial?.hilo === hilo.id ? hilos.contextoInicial.texto : ''));
  const [error, setError] = useState<string>();
  // The model's failure behind error, if that is what it is, for the informe.
  const [fallo, setFallo] = useState<ReturnType<typeof falloDe>>();
  // The form of a pregunta that takes this hilo with it, open under the header.
  const [creando, setCreando] = useState(false);
  const ruta = `/api/memorias/${id}/hilos/${hilo.id}`;

  const cargar = useCallback(
    () =>
      fetch(ruta)
        .then((r) => r.json())
        .then((h) => {
          setMensajes(h.mensajes);
          setPendiente(h.pendiente);
          return h.pendiente !== undefined;
        }),
    [ruta],
  );

  // An answer started before (in another visit to this memoria): wait for it here.
  useEffect(() => {
    let vivo = true;
    let espera: ReturnType<typeof setTimeout>;
    const seguir = () =>
      cargar().then(
        (sigue) => {
          if (!vivo) return;
          if (sigue) espera = setTimeout(seguir, ESPERA_MS);
          else void hilos.recargar(); // its title may have come with the answer
        },
        () => vivo && setError('No se ha podido recuperar la conversación.'),
      );
    void seguir();
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [cargar]);

  useEffect(() => {
    if (seleccion) setAdjunta(seleccion);
  }, [seleccion]);
  // Not on opening: the selection it opened on is on this page.
  const paginaAlAbrir = useRef(pagina);
  useEffect(() => {
    if (pagina === paginaAlAbrir.current) return;
    paginaAlAbrir.current = pagina;
    setAdjunta('');
  }, [pagina]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    const enviado: Mensaje = { rol: 'docente', texto: texto.trim(), pagina, ...(adjunta && { seleccion: adjunta }) };
    setPendiente(enviado);
    setTexto('');
    setAdjunta('');
    try {
      const res = await fetch(`${ruta}/mensajes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensaje: enviado.texto, pagina, seleccion: enviado.seleccion }),
      });
      const { preguntas, ...respuesta } = await res.json();
      if (!res.ok) throw errorDe(respuesta);
      setMensajes((m) => [...m, enviado, respuesta]);
      if (preguntas) alRecibirPreguntas(preguntas);
      if (!hilo.titulo) void hilos.recargar();
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : 'No se ha podido enviar el mensaje.';
      setError(mensaje);
      setFallo(falloDe(e, 'chat', mensaje));
      // Give the failed message back, unless something new was typed meanwhile.
      setTexto((t) => t || enviado.texto);
      setAdjunta((a) => a || (enviado.seleccion ?? ''));
    } finally {
      setPendiente(undefined);
    }
  }

  async function borrar() {
    if (!confirm(`¿Borrar el hilo «${hilos.nombre(hilo)}»? Su conversación se pierde.`)) return;
    await hilos.borrar(hilo.id).catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido borrar el hilo.'));
  }

  // ⌘+Enter on a Mac, Ctrl+Enter elsewhere.
  const enviarConTecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const mensaje = (m: Mensaje, i: number) => <MensajeDelHilo key={i} m={m} irA={irA} informar />;

  // The ámbito is not repeated while the context of the message is that same selection.
  const repetido = hilo.ambito?.cita !== undefined && hilo.ambito.cita === adjunta.trim();

  return (
    <section className="hilo" aria-label={`Hilo: ${hilos.nombre(hilo)}`}>
      <div className="cab-hilo">
        <button className="icono" aria-label="Volver a los hilos" title="Hilos" onClick={() => hilos.abrir(undefined)}>
          {Icono.lista}
        </button>
        <TituloEditable hilo={hilo} hilos={hilos} />
        <button className="icono" aria-label="Hilo nuevo" title="Hilo nuevo sobre toda la memoria" onClick={nuevo}>
          {Icono.mas}
        </button>
        {mensajes.length > 0 && (
          <button className="crear" aria-label="Crear pregunta con este hilo" title="Crear una pregunta que guarda este hilo" onClick={() => setCreando(true)}>
            Crear pregunta
          </button>
        )}
        <button className="icono" aria-label="Borrar el hilo" title="Borrar el hilo" onClick={() => void borrar()}>
          {Icono.papelera}
        </button>
      </div>
      {creando && (
        <FormPregunta
          pagina={pagina}
          fijada=""
          crear={(datos) => crear({ ...datos, hilo: hilo.id })}
          cerrar={() => setCreando(false)}
          nota={`Guarda una copia de este hilo. Se crea en la página que estás leyendo, la ${pagina}. Pulsa una página citada para llevarla allí.`}
          enfocar
        />
      )}
      {!repetido && (
        <p className="ambito-hilo">
          {hilo.ambito ? (
            <button className="enlace" onClick={() => irA(hilo.ambito!.pagina)}>
              {describirAmbito(hilo.ambito)}
            </button>
          ) : (
            describirAmbito()
          )}
        </p>
      )}
      <ol role="log" className="mensajes">
        {mensajes.map(mensaje)}
        {pendiente && mensaje(pendiente, mensajes.length)}
        {pendiente && <li className="nota">Pensando…</li>}
      </ol>
      {error && (
        <p role="alert">
          {error} {fallo?.de === error && <Informar className="informar" fallo={fallo} />}
        </p>
      )}
      <form className="compositor" onSubmit={(e) => void enviar(e)}>
        <div className="fila-contexto">
          {adjunta ? (
            <span className="chip-contexto" title={adjunta}>
              <span className="comillas" aria-hidden="true">
                “
              </span>
              <span className="recorte">{adjunta}</span>
              <button type="button" className="icono" aria-label="Quitar el contexto" title="Quitar el contexto" onClick={() => setAdjunta('')}>
                {Icono.cerrar}
              </button>
            </span>
          ) : (
            <span className="chip-contexto sin-contexto">Página {pagina}</span>
          )}
        </div>
        <textarea
          aria-label="Mensaje"
          placeholder="Pregunta sobre la memoria…"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={enviarConTecla}
          required
          autoFocus={hilos.contextoInicial?.hilo === hilo.id}
        />
        <div className="fila-envio">
          <small>{TECLA}+Enter para enviar</small>
          <button type="submit" className="enviar" aria-label="Enviar" title={`Enviar (${TECLA}+Enter)`} disabled={pendiente !== undefined}>
            {Icono.enviar}
          </button>
        </div>
      </form>
    </section>
  );
}
