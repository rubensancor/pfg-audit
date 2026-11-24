import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { leerConfig } from '../server/config.ts';
import { extraer } from '../server/extraccion.ts';
import { MOTIVOS, aceptarPropuestos } from '../server/hilos.ts';
import { crearModeloAgy } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';

// Contract test against the real agy: uses quota and needs a signed-in session, so it only runs
// by hand, never in CI:  PFG_AUDIT_AGY=1 npx vitest run tests/agy.contract.test.ts
test.runIf(process.env.PFG_AUDIT_AGY)(
  'agy propone hilos para un PDF de prueba, con citas que están en su página',
  async () => {
    const extraccion = await extraer(await crearPdf(MEMORIA));
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));

      const candidatos = await modelo.proponerHilos({ paginas: extraccion.paginas, carpeta });

      expect(candidatos.length).toBeGreaterThan(0);
      for (const c of candidatos) expect(Object.keys(MOTIVOS)).toContain(c.motivo);
      expect(aceptarPropuestos(candidatos, extraccion.paginas).length).toBeGreaterThan(0);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  20 * 60 * 1000,
);

// A tiny made-up memoria: never a real one, they contain personal data.
const MEMORIA = [
  [
    ['Capítulo 3. Diseño'],
    ['Para la base de datos elegimos MongoDB frente a PostgreSQL,', 'porque es la opción más moderna.'],
    ['La aplicación se desplegó en un único servidor.'],
  ],
  [
    ['Capítulo 4. Resultados'],
    ['El sistema atiende 5000 peticiones por segundo', 'con un tiempo medio de respuesta de 20 ms.'],
    ['Las pruebas se hicieron con 10 usuarios simultáneos.'],
  ],
  [
    ['Capítulo 5. Conclusiones'],
    ['El sistema escala sin problemas a cualquier número de usuarios.'],
    ['Los datos se guardan en PostgreSQL, que garantiza la integridad referencial.'],
  ],
];
