// The e2e server: the real server with an echo double of the model (spec: e2e runs against the double).
import { arrancar } from '../server/app.ts';
import { leerConfig } from '../server/config.ts';
import type { Modelo } from '../server/modelo.ts';

const { carpetaDatos } = await leerConfig('e2e/config.json');

// One hilo per page with text, quoting its first paragraph.
const modelo: Modelo = {
  async proponerHilos({ paginas, ambito }) {
    // Asked about a part of a page: one hilo quoting the start of that part.
    if (ambito) {
      const cita = ambito.texto.slice(0, 10);
      return [{ pagina: ambito.pagina, cita, motivo: 'explicacion', porque: 'Hilo de prueba.', pregunta: `¿Qué dice «${cita}»?` }];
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
  // Cites the last page, so a test can follow the citation away from page 1.
  async conversar({ paginas }) {
    return { respuesta: `Lo explica en la última página [p. ${paginas.length}].`, conversacion: 'doble' };
  },
};

arrancar({ carpetaDatos, modelo }, Number(process.env.PORT));
