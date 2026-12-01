import type { Modelo } from './modelo.ts';

// The executable shuts down on its own once the docente closes the last tab (spec #51). Each tab sends a latido every
// 30 s; after plazo without one, salir, unless a call to the model is in flight: then plazo counts from its end.
// 5 minutes, because browsers slow down the timers of tabs in the background.
export function crearApagado(modelo: Modelo, salir: () => void, plazo = 5 * 60_000) {
  let enCurso = 0;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  function latido() {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => enCurso === 0 && salir(), plazo);
  }
  async function vigilar<T>(llamada: () => Promise<T>) {
    enCurso++;
    try {
      return await llamada();
    } finally {
      enCurso--;
      latido();
    }
  }
  latido();
  return {
    latido,
    // The same model, whose calls keep the tool on while they last.
    modelo: {
      ...modelo,
      proponerPreguntas: (e) => vigilar(() => modelo.proponerPreguntas(e)),
      conversar: (e) => vigilar(() => modelo.conversar(e)),
      redactarBorrador: (e) => vigilar(() => modelo.redactarBorrador(e)),
    } satisfies Modelo,
  };
}
