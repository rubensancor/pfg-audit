import { arrancar } from './app.ts';
import { leerConfig } from './config.ts';
import { conMemoriaDeEjemplo } from './ejemplo.ts';
import { crearModeloAgy } from './modelo.ts';

const config = await leerConfig(process.env.PFG_AUDIT_CONFIG ?? 'config.json');
const puerto = Number(process.env.PORT ?? 5180);
arrancar(await conMemoriaDeEjemplo({ carpetaDatos: config.carpetaDatos, modelo: crearModeloAgy(config) }), puerto).once('listening', () => {
  console.log(`PFG Audit en http://127.0.0.1:${puerto} (datos en ${config.carpetaDatos})`);
});
