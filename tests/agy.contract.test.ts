import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { partes, type Mensaje } from '../server/chat.ts';
import { leerConfig } from '../server/config.ts';
import { extraer } from '../server/extraccion.ts';
import { MOTIVOS, aceptarPropuestos } from '../server/preguntas.ts';
import { ConversacionPerdida, crearModeloAgy } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';

// Contract test against the real agy: uses quota and needs a signed-in session, so it only runs
// by hand, never in CI:  PFG_AUDIT_AGY=1 npx vitest run tests/agy.contract.test.ts
test.runIf(process.env.PFG_AUDIT_AGY)(
  'agy propone preguntas sobre una página de un PDF de prueba, con citas que están en ella',
  async () => {
    const extraccion = await extraer(await crearPdf(MEMORIA));
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));

      const ambito = extraccion.paginas.slice(0, 1);
      const candidatos = await modelo.proponerPreguntas({ paginas: extraccion.paginas, carpeta, peticion: 'Dame preguntas sobre esta página', ambito: { paginas: ambito, existentes: [] } });

      expect(candidatos.length).toBeGreaterThan(0);
      for (const c of candidatos) expect(Object.keys(MOTIVOS)).toContain(c.motivo);
      expect(aceptarPropuestos(candidatos, ambito).length).toBeGreaterThan(0);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  20 * 60 * 1000,
);

test.runIf(process.env.PFG_AUDIT_AGY)(
  'agy conversa sobre la memoria citando sus páginas y continúa la misma conversación',
  async () => {
    const { paginas } = await extraer(await crearPdf(MEMORIA));
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));

      const primera = await modelo.conversar({ paginas, carpeta, mensaje: '¿Qué base de datos eligen?', pagina: 1 });
      expect(partes(primera.respuesta, paginas)).toContainEqual({ pagina: 1, existe: true });

      // Only answerable from the previous turn: this message doesn't name the database.
      const segunda = await modelo.conversar({
        paginas,
        carpeta,
        mensaje: '¿Y qué motivo dan para esa elección?',
        pagina: 1,
        conversacion: primera.conversacion,
      });
      expect(segunda.conversacion).toBe(primera.conversacion);
      expect(segunda.respuesta).toMatch(/moderna/i);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  10 * 60 * 1000,
);

test.runIf(process.env.PFG_AUDIT_AGY)(
  'agy redacta el borrador de una pregunta con su esquema: una formulación y un contexto que cita sus páginas',
  async () => {
    const { paginas } = await extraer(await crearPdf(MEMORIA));
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));
      const pregunta = {
        pagina: 1,
        cita: 'porque es la opción más moderna.',
        motivo: 'decision',
        porque: 'La elección solo se justifica por ser moderna.',
        formulacion: '¿Por qué MongoDB?',
      } as const;
      const hilo: Mensaje[] = [
        { rol: 'docente', texto: '¿Qué base de datos usan al final?', pagina: 3 },
        { rol: 'chat', partes: ['Dice que los datos se guardan en PostgreSQL ', { pagina: 3, existe: true }, '.'] },
      ];

      const borrador = await modelo.redactarBorrador({ paginas, carpeta, pregunta, hilo });

      expect(Object.keys(borrador).sort()).toEqual(['contexto', 'formulacion']);
      expect(borrador.formulacion.trim()).not.toBe('');
      expect(partes(borrador.contexto, paginas).some((p) => typeof p !== 'string' && p.existe)).toBe(true);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  10 * 60 * 1000,
);

// Records what agy does with a conversation id it doesn't have. agy 1.5.18 warns
// «conversation "…" not found» on stderr and goes on; the answer must not be taken as the hilo's.
test.runIf(process.env.PFG_AUDIT_AGY)(
  'con un id de conversación que agy no tiene, conversar avisa de que la conversación se ha perdido',
  async () => {
    const { paginas } = await extraer(await crearPdf(MEMORIA));
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));

      const conversando = modelo.conversar({
        paginas,
        carpeta,
        mensaje: '¿Qué base de datos eligen?',
        pagina: 1,
        conversacion: '00000000-0000-4000-8000-000000000000',
      });

      await expect(conversando).rejects.toBeInstanceOf(ConversacionPerdida);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  10 * 60 * 1000,
);

// agy 1.6.4 cuts each message at 191 580 bytes and still answers SUCCESS: a long memoria goes in several.
test.runIf(process.env.PFG_AUDIT_AGY)(
  'con una memoria más larga que un mensaje de agy, el chat y las preguntas llegan a la última página',
  async () => {
    const paginas = Array.from({ length: 160 }, (_, i) => ({
      numero: i + 1,
      parrafos: [`Apartado ${i + 1}. ${'El módulo valida cada petición y guarda el resultado de la operación. '.repeat(28)}`],
    }));
    paginas[159].parrafos = ['Para la base de datos elegimos MongoDB frente a PostgreSQL, porque es la opción más moderna.'];
    const carpeta = await mkdtemp(join(tmpdir(), 'pfg-audit-agy-'));
    try {
      const modelo = crearModeloAgy(await leerConfig('config.json'));

      const [chat, candidatos] = await Promise.all([
        modelo.conversar({ paginas, carpeta, mensaje: '¿Qué base de datos eligen y por qué?', pagina: 1 }),
        modelo.proponerPreguntas({ paginas, carpeta, peticion: 'Dame preguntas sobre la página 160', ambito: { paginas: paginas.slice(159), existentes: [] } }),
      ]);

      expect(chat.respuesta).toMatch(/MongoDB/);
      expect(partes(chat.respuesta, paginas)).toContainEqual({ pagina: 160, existe: true });
      expect(chat.respuesta).toMatch(/\[t[ií]tulo:/i);
      expect(aceptarPropuestos(candidatos, paginas.slice(159)).length).toBeGreaterThan(0);
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  },
  10 * 60 * 1000,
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
