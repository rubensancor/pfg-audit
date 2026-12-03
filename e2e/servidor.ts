// The e2e server: the real server with an echo double of the model (spec: e2e runs against the double).
import { arrancar } from '../server/app.ts';
import { leerConfig } from '../server/config.ts';
import { conMemoriaDeEjemplo } from '../server/ejemplo.ts';
import type { Modelo } from '../server/modelo.ts';

const { carpetaDatos } = await leerConfig('e2e/config.json');

const modelo: Modelo = {
  disponibilidad: async () => ({ estado: 'listo' }),
  // The bienvenida's tests give the states with page.route; these only need to answer.
  instalar: () => {},
  iniciarSesion: async () => {},
  versionAgy: async () => '1.5.18',
  // One pregunta quoting the start of the part of the memoria asked about.
  async proponerPreguntas({ ambito }) {
    const [{ numero, parrafos }] = ambito.paginas.filter((p) => p.parrafos.length > 0);
    const cita = parrafos[0].slice(0, 10);
    return [{ pagina: numero, cita, motivo: 'explicacion', porque: 'Pregunta de prueba.', formulacion: `¿Qué dice «${cita}»?` }];
  },
  // Cites the last page, so a test can follow the citation away from page 1; asked for preguntas, marks the current page.
  // Asked to answer slowly, takes a few seconds, so a test can leave and come back while it answers.
  async conversar({ paginas, mensaje, pagina }) {
    if (/despacio/i.test(mensaje)) await new Promise((r) => setTimeout(r, 5000));
    if (/preguntas/i.test(mensaje)) return { respuesta: `Vamos allá. [preguntas p. ${pagina}]`, conversacion: 'doble' };
    return { respuesta: `Lo explica en la última página [p. ${paginas.length}].`, conversacion: 'doble' };
  },
  // Says whether it had the hilo, so a test can tell.
  async redactarBorrador({ pregunta, hilo }) {
    return {
      formulacion: `Borrador: ¿qué quiere decir la página ${pregunta.pagina}?`,
      contexto: `${hilo ? 'Con el hilo' : 'Sin hilo'}: en la página ${pregunta.pagina} lo explicas [p. ${pregunta.pagina}].`,
    };
  },
};

// As the executable starts: with the memoria de ejemplo, answered by its recorded model, and able to update, which
// here always fails (the real update is tried by hand, spec #51).
const actualizar = async () => {
  throw new Error('En las pruebas no se actualiza.');
};
arrancar({ ...(await conMemoriaDeEjemplo({ carpetaDatos, modelo })), actualizar }, Number(process.env.PORT));
