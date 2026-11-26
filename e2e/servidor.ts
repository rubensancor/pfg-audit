// The e2e server: the real server with an echo double of the model (spec: e2e runs against the double).
import { arrancar } from '../server/app.ts';
import { leerConfig } from '../server/config.ts';
import type { Modelo } from '../server/modelo.ts';

const { carpetaDatos } = await leerConfig('e2e/config.json');

// One hilo per page with text, quoting its first paragraph.
const modelo: Modelo = {
  disponibilidad: async () => ({ estado: 'listo' }),
  async proponerHilos({ paginas, ambito }) {
    // Asked about a part of the memoria: one hilo quoting the start of that part.
    if (ambito) {
      const [{ numero, parrafos }] = ambito.paginas.filter((p) => p.parrafos.length > 0);
      const cita = parrafos[0].slice(0, 10);
      return [{ pagina: numero, cita, motivo: 'explicacion', porque: 'Hilo de prueba.', pregunta: `¿Qué dice «${cita}»?` }];
    }
    return paginas
      .filter((p) => p.parrafos.length > 0)
      .map((p) => ({
        pagina: p.numero,
        cita: p.parrafos[0],
        motivo: 'explicacion',
        porque: 'Hilo de prueba.',
        pregunta: `¿Qué quiere decir la página ${p.numero}?`,
      }));
  },
  // Cites the last page, so a test can follow the citation away from page 1; asked for hilos, marks the current page.
  async conversar({ paginas, mensaje, pagina }) {
    if (/hilos/i.test(mensaje)) return { respuesta: `Vamos allá. [hilos p. ${pagina}]`, conversacion: 'doble' };
    return { respuesta: `Lo explica en la última página [p. ${paginas.length}].`, conversacion: 'doble' };
  },
};

arrancar({ carpetaDatos, modelo }, Number(process.env.PORT));
