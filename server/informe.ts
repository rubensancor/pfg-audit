import type { CausaFallo, Disponibilidad } from './modelo.ts';

// Where the docente was when it failed.
export type PasoDelFallo = 'bienvenida' | 'cargar memoria' | 'preguntas' | 'chat' | 'borrador' | 'actualizar';

// What GET /api/entorno gives: never anything of the memorias or paths of the computer.
// antigravity is desconocido only when the tool itself couldn't be asked.
export type Entorno = { version: string; agy: string; sistema: string; arquitectura: string; antigravity: Disponibilidad['estado'] | 'desconocido' };

// error: whole, as agy said it; only for the correo and the copied text.
export type Fallo = { causa?: CausaFallo; paso?: PasoDelFallo; error?: string };

const REPOSITORIO = 'https://github.com/rubensancor/pfg-audit';
// The maintainer's institutional mail, approved as public contact (spec #51).
const CORREO = 'ruben.sanchez@deusto.es';
const ASUNTO = 'Problema con PFG Audit';

// The fixed fields, the same for the three ways; their keys are the ids of the fields of .github/ISSUE_TEMPLATE/problema.yml.
function campos(entorno: Entorno, fallo: Fallo) {
  return {
    version: entorno.version,
    agy: entorno.agy,
    sistema: entorno.sistema,
    arquitectura: entorno.arquitectura,
    antigravity: entorno.antigravity,
    causa: fallo.causa ?? 'ninguna',
    paso: fallo.paso ?? 'ninguno',
  };
}

const ETIQUETAS: Record<keyof ReturnType<typeof campos>, string> = {
  version: 'Versión de PFG Audit',
  agy: 'Versión de agy',
  sistema: 'Sistema',
  arquitectura: 'Arquitectura',
  antigravity: 'Antigravity',
  causa: 'Causa del fallo',
  paso: 'Paso',
};

// The report in its three ways. GitHub is public: only the fixed fields, never the error, which may quote the memoria.
// shortcut: GitHub may not fill an issue form's fields for a user without write access; check it once the repository is
// public and, if it doesn't, send the same fields in body= instead.
export function informe(entorno: Entorno, fallo: Fallo = {}) {
  const c = campos(entorno, fallo);
  const github = `${REPOSITORIO}/issues/new?${new URLSearchParams({ template: 'problema.yml', ...c })}`;
  const lineas = Object.entries(c).map(([k, v]) => `${ETIQUETAS[k as keyof typeof c]}: ${v}`);
  const texto = [`${ASUNTO}.`, '', 'Qué estaba haciendo: ', '', ...lineas, ...(fallo.error ? ['', 'Error:', fallo.error] : [])].join('\n');
  const correo = `mailto:${CORREO}?subject=${encodeURIComponent(ASUNTO)}&body=${encodeURIComponent(texto)}`;
  return { github, correo, texto };
}
