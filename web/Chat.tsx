import { useEffect, useState, type FormEvent } from 'react';
import type { Mensaje, Parte } from '../server/chat.ts';
import type { Pregunta } from '../server/preguntas.ts';
import { NuevaPregunta, type Crear } from './Margen.tsx';

type Props = {
  id: string;
  pagina: number;
  seleccion: string;
  parrafos: string[];
  irA: (pagina: number) => void;
  crear: Crear;
  // The preguntas the docente asked for in the chat, for the margin.
  alRecibirPreguntas: (preguntas: Pregunta[]) => void;
};

// An answer as plain text, kept as the porqué of a pregunta created from it.
const comoTexto = (partes: Parte[]) => partes.map((p) => (typeof p === 'string' ? p : `p. ${p.pagina}`)).join('');

// The conversation with the memoria, beside the reader. Every page it cites takes the reader there.
export function Chat({ id, pagina, seleccion, parrafos, irA, crear, alRecibirPreguntas }: Props) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  // Kept when the selection collapses as the docente clicks into the message box; dropped on another page.
  const [adjunta, setAdjunta] = useState('');
  const [esperando, setEsperando] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void fetch(`/api/memorias/${id}/chat`)
      .then((r) => r.json())
      .then((c) => setMensajes(c.mensajes))
      .catch(() => setError('No se ha podido recuperar la conversación.'));
  }, [id]);

  useEffect(() => {
    if (seleccion) setAdjunta(seleccion);
  }, [seleccion]);
  useEffect(() => setAdjunta(''), [pagina]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setEsperando(true);
    const enviado: Mensaje = { rol: 'docente', texto: texto.trim(), pagina, ...(adjunta && { seleccion: adjunta }) };
    try {
      const res = await fetch(`/api/memorias/${id}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensaje: enviado.texto, pagina, seleccion: enviado.seleccion }),
      });
      const { preguntas, ...respuesta } = await res.json();
      if (!res.ok) throw new Error(respuesta.error);
      setMensajes((m) => [...m, enviado, respuesta]);
      if (preguntas) alRecibirPreguntas(preguntas);
      setTexto('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido enviar el mensaje.');
    } finally {
      setEsperando(false);
    }
  }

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
    <aside className="chat no-imprimir" aria-label="Chat con la memoria">
      <h2>Chat con la memoria</h2>
      <ol role="log" className="mensajes">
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
              <p>{m.partes.map(parte)}</p>
              <NuevaPregunta pagina={pagina} parrafos={parrafos} seleccion={adjunta} crear={crear} porque={comoTexto(m.partes)} />
            </li>
          ),
        )}
        {esperando && <li className="nota">Pensando…</li>}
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
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} required />
        </label>
        <button type="submit" disabled={esperando}>
          Enviar
        </button>
      </form>
    </aside>
  );
}
