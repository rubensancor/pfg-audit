import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { describirAmbito, tituloVisible, type Mensaje, type Parte, type ResumenHilo } from '../server/chat.ts';
import type { Pregunta } from '../server/preguntas.ts';
import { NuevaPregunta, citaDelAmbito, type Crear } from './Margen.tsx';
import { guardar, leer } from './preferencias.ts';

// While an answer is on its way, how often the hilo asks whether it has arrived.
const ESPERA_MS = 1000;

// The hilos of a memoria and which one is open; the open one is remembered for the way back.
export function useHilos(id: string) {
  const [hilos, setHilos] = useState<ResumenHilo[]>([]);
  const [abierto, setAbierto] = useState<string | undefined>(() => leer(`hilo-abierto:${id}`, undefined));
  const [error, setError] = useState<string>();
  // What a hilo just opened from the selection bar starts with in its message box, not sent.
  const [borradorInicial, setBorradorInicial] = useState<{ hilo: string; texto: string }>();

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
    setAbierto(hilo);
    guardar(`hilo-abierto:${id}`, hilo ?? null);
  };

  // texto: what its message box starts with.
  async function nuevo(ambito?: object, texto?: string) {
    const res = await fetch(`/api/memorias/${id}/hilos`, { method: 'POST', body: JSON.stringify(ambito ?? {}) });
    const hilo = await res.json();
    if (!res.ok) throw new Error(hilo.error);
    setHilos((h) => [...h, hilo]);
    setBorradorInicial(texto ? { hilo: hilo.id, texto } : undefined);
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
  return { hilos, actual, abrir, nuevo, renombrar, borrar, recargar, error, borradorInicial };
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

// An answer as plain text, kept as the porqué of a pregunta created from it.
const comoTexto = (partes: Parte[]) => partes.map((p) => (typeof p === 'string' ? p : `p. ${p.pagina}`)).join('');

// One message of a hilo; its page links move the memoria. children: what goes under an answer.
export function MensajeDelHilo({ m, irA, children }: { m: Mensaje; irA: (pagina: number) => void; children?: ReactNode }) {
  if (m.rol === 'docente')
    return (
      <li className="docente">
        <small>
          Página {m.pagina}
          {m.seleccion && ` · «${m.seleccion}»`}
        </small>
        <p>{m.texto}</p>
      </li>
    );
  const parte = (p: Parte, i: number) =>
    typeof p === 'string' ? (
      p
    ) : p.existe ? (
      <button key={i} className="cita-pagina" aria-label={`Ir a la página ${p.pagina}`} onClick={() => irA(p.pagina)}>
        p. {p.pagina}
      </button>
    ) : (
      <s key={i} title="La memoria no tiene esa página">
        p. {p.pagina}
      </s>
    );
  return (
    <li className="respuesta">
      <p>{m.partes.map(parte)}</p>
      {children}
    </li>
  );
}

// The conversations with the memoria, beside the reader: the list of hilos or the one open.
export function Chat(props: Props) {
  const { hilos } = props;
  return (
    <aside className="chat no-imprimir" aria-label="Chat con la memoria">
      {hilos.actual ? (
        <Conversacion key={hilos.actual.id} hilo={hilos.actual} {...props} />
      ) : (
        <>
          <h2>Chat con la memoria</h2>
          <NuevoHilo {...props} />
          {hilos.error && <p role="alert">{hilos.error}</p>}
          <ul className="hilos" aria-label="Hilos">
            {hilos.hilos.map((h) => (
              <li key={h.id}>
                <button onClick={() => hilos.abrir(h.id)}>{tituloVisible(h)}</button>
                <small>{describirAmbito(h.ambito)}</small>
              </li>
            ))}
          </ul>
          {hilos.hilos.length === 0 && <p className="nota">Abre un hilo para conversar sobre la memoria o sobre una parte de ella.</p>}
        </>
      )}
    </aside>
  );
}

// Opens a hilo on a paragraph or the page being read, or on the whole memoria; one on the selection opens from
// the selection bar.
function NuevoHilo({ hilos, pagina, parrafos }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [ambito, setAmbito] = useState('memoria');
  const [parrafo, setParrafo] = useState(0);
  const [error, setError] = useState<string>();

  function desplegar() {
    setAmbito('memoria');
    setError(undefined);
    setAbierto(true);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const cita = citaDelAmbito(ambito, '', parrafos[parrafo]);
    try {
      await hilos.nuevo(ambito === 'memoria' ? undefined : { ambito, pagina, cita });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido abrir el hilo.');
    }
  }

  if (!abierto) return <button onClick={desplegar}>Nuevo hilo</button>;
  return (
    <form className="edicion" aria-label="Nuevo hilo" onSubmit={(e) => void enviar(e)}>
      <label>
        Sobre
        <select value={ambito} onChange={(e) => setAmbito(e.target.value)}>
          <option value="memoria">Toda la memoria</option>
          {parrafos.length > 0 && <option value="parrafo">Un párrafo de la página {pagina}</option>}
          <option value="pagina">La página {pagina}</option>
        </select>
      </label>
      {ambito === 'parrafo' && (
        <label>
          Párrafo
          <select value={parrafo} onChange={(e) => setParrafo(Number(e.target.value))}>
            {parrafos.map((p, i) => (
              <option key={i} value={i}>
                {p.slice(0, 60)}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="acciones">
        <button type="submit">Abrir hilo</button>
        <button type="button" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// One hilo: its title, its ámbito and its conversation. An answer on its way is shown until it arrives,
// even if the docente left the memoria and came back.
function Conversacion({ id, hilo, hilos, pagina, seleccion, parrafos, irA, crear, alRecibirPreguntas }: Props & { hilo: ResumenHilo }) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [pendiente, setPendiente] = useState<Mensaje>();
  const [texto, setTexto] = useState(() => (hilos.borradorInicial?.hilo === hilo.id ? hilos.borradorInicial.texto : ''));
  // Kept when the selection collapses as the docente clicks into the message box; dropped on another page.
  const [adjunta, setAdjunta] = useState('');
  const [renombrando, setRenombrando] = useState<string>();
  const [error, setError] = useState<string>();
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
  useEffect(() => setAdjunta(''), [pagina]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    const enviado: Mensaje = { rol: 'docente', texto: texto.trim(), pagina, ...(adjunta && { seleccion: adjunta }) };
    setPendiente(enviado);
    try {
      const res = await fetch(`${ruta}/mensajes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensaje: enviado.texto, pagina, seleccion: enviado.seleccion }),
      });
      const { preguntas, ...respuesta } = await res.json();
      if (!res.ok) throw new Error(respuesta.error);
      setMensajes((m) => [...m, enviado, respuesta]);
      if (preguntas) alRecibirPreguntas(preguntas);
      setTexto('');
      if (!hilo.titulo) void hilos.recargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido enviar el mensaje.');
    } finally {
      setPendiente(undefined);
    }
  }

  async function renombrar(e: FormEvent) {
    e.preventDefault();
    try {
      await hilos.renombrar(hilo.id, renombrando ?? '');
      setRenombrando(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido renombrar el hilo.');
    }
  }

  async function borrar() {
    if (!confirm(`¿Borrar el hilo «${tituloVisible(hilo)}»? Su conversación se pierde.`)) return;
    await hilos.borrar(hilo.id).catch((e) => setError(e instanceof Error ? e.message : 'No se ha podido borrar el hilo.'));
  }

  const mensaje = (m: Mensaje, i: number) => (
    <MensajeDelHilo key={i} m={m} irA={irA}>
      {m.rol === 'chat' && (
        <NuevaPregunta pagina={pagina} parrafos={parrafos} seleccion={adjunta} crear={crear} porque={comoTexto(m.partes)} hilo={hilo.id} />
      )}
    </MensajeDelHilo>
  );

  return (
    <section className="hilo" aria-label={`Hilo: ${tituloVisible(hilo)}`}>
      <div className="cab-hilo">
        <button onClick={() => hilos.abrir(undefined)}>
          <span aria-hidden="true">←</span> Hilos
        </button>
        <button onClick={() => setRenombrando(hilo.titulo)}>Renombrar</button>
        <button onClick={() => void borrar()}>Borrar</button>
      </div>
      {renombrando === undefined ? (
        <h2>{tituloVisible(hilo)}</h2>
      ) : (
        <form className="renombrar" onSubmit={(e) => void renombrar(e)}>
          <label>
            Título
            <input value={renombrando} onChange={(e) => setRenombrando(e.target.value)} required autoFocus />
          </label>
          <button type="submit">Guardar</button>
          <button type="button" onClick={() => setRenombrando(undefined)}>
            Cancelar
          </button>
        </form>
      )}
      <p className="ambito-hilo">
        {hilo.ambito ? (
          <button className="enlace" onClick={() => irA(hilo.ambito!.pagina)}>
            {describirAmbito(hilo.ambito)}
          </button>
        ) : (
          describirAmbito()
        )}
      </p>
      <ol role="log" className="mensajes">
        {mensajes.map(mensaje)}
        {pendiente && mensaje(pendiente, mensajes.length)}
        {pendiente && <li className="nota">Pensando…</li>}
      </ol>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={(e) => void enviar(e)}>
        {adjunta ? (
          <p className="adjunta">
            Sobre «{adjunta}»{' '}
            <button type="button" onClick={() => setAdjunta('')}>
              Quitar
            </button>
          </p>
        ) : (
          <p className="adjunta">Sobre la página {pagina}</p>
        )}
        <label>
          Mensaje
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            required
            autoFocus={hilos.borradorInicial?.hilo === hilo.id}
            // The cursor after the text, where the docente goes on writing.
            onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
          />
        </label>
        <button type="submit" disabled={pendiente !== undefined}>
          Enviar
        </button>
      </form>
    </section>
  );
}
