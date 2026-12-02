import { useId, useState } from 'react';
import { informe, type Entorno, type Fallo, type PasoDelFallo } from '../server/informe.ts';
import type { CausaFallo } from '../server/modelo.ts';

type Cuerpo = { error: string; causa?: CausaFallo; detalle?: string };

// The Error for a failed answer of the server, with what it says of the model's failure when that is what it was.
export const errorDe = (cuerpo: Cuerpo) => Object.assign(new Error(cuerpo.error), { causa: cuerpo.causa, detalle: cuerpo.detalle });

// The fallo behind an error notice, for the informe, tied to the mensaje shown (de); none if the model didn't fail.
export function falloDe(e: unknown, paso: PasoDelFallo, de: string) {
  const { causa, detalle } = (e ?? {}) as Partial<Cuerpo>;
  return causa && { causa, paso, error: detalle ?? de, de };
}

const SIN_DATOS = 'desconocida';

// «Informar del problema»: a menu with the three ways, filled in when it opens. Nothing is sent by itself.
export function Informar({
  fallo = {},
  className,
  role,
  etiqueta = 'Informar del problema',
}: {
  fallo?: Fallo;
  className?: string;
  role?: string;
  etiqueta?: string;
}) {
  const id = useId();
  const [entorno, setEntorno] = useState<Entorno>();
  const [copiado, setCopiado] = useState(false);
  const enlaces = entorno && informe(entorno, fallo);
  // The maintainer can't do anything about the quota: its notice already says to wait.
  if (fallo.causa === 'cuota') return null;

  function abrir() {
    setCopiado(false);
    fetch('/api/entorno')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      // Even without the server the report goes, with what is known.
      .catch(() => ({ version: SIN_DATOS, agy: SIN_DATOS, sistema: navigator.userAgent, arquitectura: SIN_DATOS, antigravity: 'desconocido' }))
      .then(setEntorno);
  }

  return (
    <>
      <button className={className} role={role} popoverTarget={id} onClick={abrir}>
        {etiqueta}
      </button>
      <div id={id} className="pop menu eleccion informar" popover="auto" role="menu" aria-label={etiqueta}>
        <a role="menuitem" href={enlaces?.github} target="_blank" rel="noreferrer">
          Abrir un issue en GitHub ↗<small>Público. Solo versión, equipo y qué falló.</small>
        </a>
        <a role="menuitem" href={enlaces?.correo}>
          Escribir un correo ↗<small>Al responsable.{fallo.error && ' Con el error completo.'}</small>
        </a>
        <button
          role="menuitem"
          disabled={!enlaces}
          onClick={() => enlaces && void navigator.clipboard.writeText(enlaces.texto).then(() => setCopiado(true))}
        >
          {fallo.error ? 'Copiar el error' : 'Copiar los datos'}
          <small>{copiado ? '✓ Copiado. Pégalo donde quieras.' : 'Para pegarlo en un chat o un correo.'}</small>
        </button>
        <p className="nota">
          Nada de tus memorias va a GitHub.{fallo.error && ' El error completo, que puede citarlas, va solo por correo o al copiarlo.'}
        </p>
      </div>
    </>
  );
}
