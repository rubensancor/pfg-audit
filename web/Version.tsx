import { useEffect, useState } from 'react';
import { Informar } from './Informar.tsx';

// Prereleases (v0.1.0-prueba) are not the latest, so they are never offered.
const ULTIMA = 'https://api.github.com/repos/rubensancor/pfg-audit/releases/latest';
const ESPERA_AL_REINICIO = 60_000;

type Version = { version: string; actualizable: boolean; ocupado: boolean };
const leerVersion = async (): Promise<Version> => (await fetch('/api/version')).json();

// Whether version a is greater than b, comparing x.y.z as numbers; with the same x.y.z, the final one is greater than
// one with a suffix (0.2.0-prueba).
function esMayor(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split(/[.-]/).slice(0, 3).map(Number));
  const i = x.findIndex((n, j) => n !== y[j]);
  return i >= 0 ? x[i] > y[i] : b.includes('-') && !a.includes('-');
}

// The pill in the barra when GitHub has a newer version than this one, until the docente updates (spec #51).
// Only the executable asks: in development nothing is replaced. Without network nothing shows.
export function AvisoDeVersion({ enDefensa }: { enDefensa: () => boolean }) {
  const [nueva, setNueva] = useState<{ version: string; notas: string; actual: string }>();
  const [defensa, setDefensa] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fase, setFase] = useState<'descargando' | 'reiniciando'>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    void (async () => {
      const { version: actual, actualizable } = await leerVersion();
      if (!actualizable) return;
      const res = await fetch(ULTIMA);
      if (!res.ok) return;
      const { tag_name, html_url } = await res.json();
      if (esMayor(tag_name, actual)) setNueva({ version: tag_name.replace(/^v/, ''), notas: html_url, actual });
    })().catch(() => {});
  }, []);

  if (!nueva) return null;

  // When the aviso opens: whether it can update now.
  async function comprobar() {
    setDefensa(enDefensa());
    setOcupado(await leerVersion().then((v) => v.ocupado, () => false));
  }

  async function actualizar() {
    if (!nueva) return;
    setError(undefined);
    setFase('descargando');
    const res = await fetch('/api/actualizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: nueva.version }),
    }).catch(() => undefined);
    if (!res?.ok) {
      setFase(undefined);
      setError((await res?.json().catch(() => undefined))?.error ?? 'No se ha podido actualizar: PFG Audit no responde.');
      return;
    }
    setFase('reiniciando');
    // The new one answers with its version: then this tab reloads into it.
    const desde = Date.now();
    const intervalo = setInterval(async () => {
      const { version } = await leerVersion().catch(() => ({ version: undefined }));
      if (version === nueva.version) location.reload();
      else if (Date.now() - desde > ESPERA_AL_REINICIO) {
        clearInterval(intervalo);
        setFase(undefined);
        setError('La versión nueva no ha arrancado. Cierra PFG Audit y vuelve a abrirlo.');
      }
    }, 1000);
  }

  const porQueNo = defensa
    ? 'Podrás actualizar cuando acabe la defensa.'
    : ocupado
      ? 'Podrás actualizar cuando el agente acabe de responder.'
      : undefined;

  return (
    <>
      <p className="version">
        <button className="aviso-version" popoverTarget="version-nueva" onClick={() => void comprobar()}>
          <i aria-hidden="true" />
          Hay una versión nueva
        </button>
      </p>
      <div id="version-nueva" className="pop version-nueva" popover="auto" role="dialog" aria-label="Versión nueva">
        <h2>Hay una versión nueva: {nueva.version}</h2>
        <p className="tienes">Tienes la {nueva.actual}.</p>
        {fase ? (
          <p className="actualizando" role="status">
            <span className="girando" aria-hidden="true" />
            {fase === 'descargando' ? `Descargando la versión ${nueva.version}…` : 'Reiniciando PFG Audit…'}
          </p>
        ) : (
          <>
            <div className="botones">
              <a className="boton" href={nueva.notas} target="_blank" rel="noreferrer">
                Ver qué cambia
              </a>
              <button className="principal" disabled={!!porQueNo} onClick={() => void actualizar()}>
                Actualizar
              </button>
            </div>
            <p className="nota">{porQueNo ?? 'Tarda un minuto. Tus memorias no se tocan.'}</p>
          </>
        )}
        {error && (
          <div className="fallo" role="alert">
            <p>{error}</p>
            <Informar fallo={{ paso: 'actualizar', error }} />
          </div>
        )}
      </div>
    </>
  );
}
