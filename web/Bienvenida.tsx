import { useEffect, useState } from 'react';
import type { Disponibilidad } from '../server/modelo.ts';

const PASOS = ['Preparando Antigravity…', 'Inicia sesión', 'Comprobando tu licencia', 'Listo'];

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

const ESPERA_MS = 2000;

// Leaves the tool ready: installs Antigravity, takes the docente to sign in and checks the account.
// Not a modal: the rest of the tool can be used meanwhile.
export function Bienvenida({
  antigravity,
  consultar,
  alCerrar,
  recorrer,
}: {
  antigravity: Disponibilidad;
  // Asks the server (its check, or the request given) and shows what it answers.
  consultar: (peticion?: Promise<Response>) => Promise<void>;
  alCerrar: () => void;
  // Starts the recorrido, which goes through the memoria de ejemplo without Antigravity.
  recorrer: () => void;
}) {
  const { estado, detalle } = antigravity;
  const [esperandoSesion, setEsperandoSesion] = useState(false);
  const [error, setError] = useState<string>();
  const paso = PASO[estado];

  // Without agy, it installs it by itself.
  useEffect(() => {
    if (estado === 'no-instalado') void consultar(fetch('/api/antigravity/instalar', { method: 'POST' }));
  }, [estado]);

  // Checks again by itself while installing, and once the sign-in is open, until something changes.
  useEffect(() => {
    if (estado !== 'instalando' && !(estado === 'sin-sesion' && esperandoSesion)) return;
    const espera = setTimeout(() => void consultar(), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [antigravity, esperandoSesion]);

  async function iniciarSesion() {
    setError(undefined);
    try {
      const res = await fetch('/api/antigravity/sesion', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      setEsperandoSesion(true);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'No se ha podido contactar con la herramienta.');
    }
  }

  const volverAComprobar = <button onClick={() => void consultar()}>Volver a comprobar</button>;
  // While Antigravity installs or waits for the session, the docente can learn the tool on the memoria de ejemplo.
  const hacerRecorrido = <button onClick={recorrer}>Hacer el recorrido</button>;

  return (
    <section className="bienvenida no-imprimir" aria-label="Bienvenida">
      <ol className="pasos">
        {PASOS.map((p, i) => (
          <li key={p} aria-current={i === paso ? 'step' : undefined} className={paso !== undefined && i < paso ? 'hecho' : undefined}>
            {p}
          </li>
        ))}
      </ol>
      {(estado === 'no-instalado' || estado === 'instalando') && (
        <>
          <p role="status">
            Instalando Antigravity, la IA que usa la herramienta. Tarda unos minutos; mientras, puedes hacer el recorrido por la
            memoria de ejemplo, que no lo necesita.
          </p>
          {hacerRecorrido}
        </>
      )}
      {estado === 'sin-sesion' && (
        <>
          <p role="status">
            {esperandoSesion
              ? 'Sigue lo que dice la ventana de Antigravity que se ha abierto. Esto se actualizará solo cuando inicies sesión.'
              : 'Inicia sesión en Antigravity con tu cuenta de Deusto para pedir preguntas y conversar sobre las memorias.'}
          </p>
          <button className="principal" onClick={() => void iniciarSesion()}>
            Iniciar sesión con tu cuenta de Deusto
          </button>
          {hacerRecorrido}
        </>
      )}
      {estado === 'sin-licencia' && (
        <>
          <p role="status">
            Tu cuenta no tiene licencia de Antigravity (Gemini Enterprise). Pide al servicio de informática que te la active.
          </p>
          {volverAComprobar}
        </>
      )}
      {estado === 'sin-modelo' && (
        <>
          <p role="status">Tu cuenta de Antigravity no tiene el modelo que usa la herramienta ({detalle}).</p>
          {volverAComprobar}
        </>
      )}
      {estado === 'error' && (
        <>
          <p role="status">
            No se ha podido comprobar Antigravity.{detalle && <small> ({detalle})</small>}
          </p>
          {volverAComprobar}
        </>
      )}
      {estado === 'listo' && (
        <>
          <p role="status">Antigravity está listo: ya puedes pedir preguntas y conversar sobre las memorias.</p>
          <button onClick={alCerrar}>Cerrar</button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
