import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react';

// What the automatic size fits in the column: the page's width or its whole height.
export type Ajuste = 'ancho' | 'alto';

const PASOS = [50, 75, 100, 125, 150, 200, 300];
const QUIETA_MS = 2500;

// Shown on any pointer move, scroll or key; hidden after a while still, unless the pointer or the keyboard focus is on
// it or its menu is open. Only keyboard focus: a click leaves the focus on a button and would keep it shown for good.
function useDespierta() {
  const [visible, setVisible] = useState(true);
  const raiz = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const ocupada = () => raiz.current?.matches(':hover, :has(:focus-visible)') || menu.current?.matches(':popover-open');
    const dormir = () => (ocupada() ? (t = setTimeout(dormir, QUIETA_MS)) : setVisible(false));
    const despertar = () => {
      setVisible(true);
      clearTimeout(t);
      t = setTimeout(dormir, QUIETA_MS);
    };
    despertar();
    const eventos = ['pointermove', 'scroll', 'keydown'];
    const opciones = { capture: true, passive: true };
    for (const e of eventos) document.addEventListener(e, despertar, opciones);
    return () => {
      clearTimeout(t);
      for (const e of eventos) document.removeEventListener(e, despertar, opciones);
    };
  }, []);
  return { visible, raiz, menu };
}

const TRAZO = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 } as const;
const ICONOS: Record<Ajuste, JSX.Element> = {
  ancho: (
    <svg {...TRAZO} aria-hidden="true">
      <rect x="3.5" y="1.5" width="9" height="13" rx="1" opacity=".45" />
      <path d="M1 8h14M3 6 1 8l2 2M13 6l2 2-2 2" />
    </svg>
  ),
  alto: (
    <svg {...TRAZO} aria-hidden="true">
      <rect x="3.5" y="1.5" width="9" height="13" rx="1" opacity=".45" />
      <path d="M8 1v14M6 3l2-2 2 2M6 13l2 2 2-2" />
    </svg>
  ),
};

type Props = {
  pagina: number;
  total: number;
  irA: (numero: number) => void;
  escala: number;
  // undefined when the docente chose a size by hand.
  ajuste?: Ajuste;
  ajustar: (ajuste: Ajuste) => void;
  elegir: (escala: number) => void;
  pasar: (pasos: number) => void;
  defensa: boolean;
  cambiarModo: (defensa: boolean) => void;
};

// The page, the size and the modo, floating over the bottom of the pages so they keep the whole height.
export function Pildora({ pagina, total, irA, escala, ajuste, ajustar, elegir, pasar, defensa, cambiarModo }: Props) {
  const { visible, raiz, menu } = useDespierta();
  const [campo, setCampo] = useState<string>();
  const porcentaje = Math.round(escala * 100);
  // popoverTargetAction="hide" closes the menu with the choice.
  const opcion = (clave: string, marcada: boolean, alElegir: () => void, contenido: ReactNode) => (
    <button key={clave} role="menuitemradio" aria-checked={marcada} popoverTarget="menu-tamano" popoverTargetAction="hide" onClick={alElegir}>
      {contenido}
    </button>
  );
  return (
    <>
      <div ref={raiz} className={visible ? 'pildora no-imprimir' : 'pildora no-imprimir dormida'} role="toolbar" aria-label="Página y tamaño">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = Math.round(Number(campo));
            if (campo?.trim() && Number.isFinite(n)) irA(Math.min(total, Math.max(1, n)));
            setCampo(undefined);
          }}
        >
          <input
            aria-label="Página"
            inputMode="numeric"
            size={String(total).length}
            value={campo ?? pagina}
            onChange={(e) => setCampo(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => setCampo(undefined)}
          />
          <span className="total">/ {total}</span>
        </form>
        <i className="sep" />
        <button aria-label="Reducir" title="Reducir" onClick={() => pasar(-1)}>
          −
        </button>
        <button className="escala" popoverTarget="menu-tamano" aria-haspopup="menu" title="Tamaño">
          {ajuste && ICONOS[ajuste]}
          {porcentaje} %
        </button>
        <button aria-label="Ampliar" title="Ampliar" onClick={() => pasar(1)}>
          +
        </button>
        <i className="sep" />
        <button
          className="modo"
          aria-label="Modo defensa"
          aria-pressed={defensa}
          title={defensa ? 'Volver a la lectura' : 'Modo defensa'}
          onClick={() => cambiarModo(!defensa)}
        >
          {/* A lectern: the defensa. */}
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 4.5h12l-1.5 3h-9zM9 7.5V15M6 15h6" />
          </svg>
          {defensa && <span>Defensa</span>}
        </button>
      </div>
      <div ref={menu} id="menu-tamano" className="menu-tamano no-imprimir" popover="auto" role="menu" aria-label="Tamaño">
        {opcion('ancho', ajuste === 'ancho', () => ajustar('ancho'), <>{ICONOS.ancho}Ajustar al ancho</>)}
        {opcion('alto', ajuste === 'alto', () => ajustar('alto'), <>{ICONOS.alto}Ajustar al alto</>)}
        <hr />
        {PASOS.map((p) => opcion(String(p), !ajuste && porcentaje === p, () => elegir(p / 100), <><span />{p} %</>))}
      </div>
    </>
  );
}
