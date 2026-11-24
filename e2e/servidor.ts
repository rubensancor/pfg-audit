// The e2e server: the real server with an echo double of the model (spec: e2e runs against the double).
import { arrancar } from '../server/app.ts';
import { leerConfig } from '../server/config.ts';
import type { Modelo } from '../server/modelo.ts';

const { carpetaDatos } = await leerConfig('e2e/config.json');

// One hilo per page with text, quoting its first paragraph.
const modelo: Modelo = {
  async proponerHilos({ paginas }) {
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
};

arrancar({ carpetaDatos, modelo }, Number(process.env.PORT));
