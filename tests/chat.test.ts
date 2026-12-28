import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { inicioDeConversacion, instruccionesAmbito, type EntradaChat, type EntradaPreguntas } from '../server/modelo.ts';
import { crearPdf } from './pdf.ts';
import { servidorDePrueba } from './servidor.ts';

const s = servidorDePrueba();

async function conMemoria() {
  const { id } = await (
    await s.cargar(await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']], [['El sistema responde en 20 ms.']]]))
  ).json();
  const { ruta, enviar } = await s.abrirHilo(id);
  return { id, ruta, enviar };
}

test('un mensaje llega al modelo con la página actual y la selección, y se recibe la respuesta', async () => {
  const { enviar } = await conMemoria();
  let recibido: EntradaChat | undefined;
  s.conversar = async (e) => {
    recibido = e;
    return { respuesta: 'Lo justifica por la integridad.', conversacion: 'c1' };
  };

  const res = await enviar({ mensaje: '¿Esto lo justifica?', pagina: 1, seleccion: 'PostgreSQL' });

  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ rol: 'chat', partes: ['Lo justifica por la integridad.'] });
  expect(recibido).toMatchObject({ mensaje: '¿Esto lo justifica?', pagina: 1, seleccion: 'PostgreSQL', conversacion: undefined });
  expect(recibido!.paginas.map((p) => p.numero)).toEqual([1, 2]);
});

test('la conversación de una memoria se guarda, continúa y no se mezcla con la de otra', async () => {
  const una = await conMemoria();
  const otra = await conMemoria();
  const continuadas: (string | undefined)[] = [];
  s.conversar = async ({ mensaje, conversacion }) => {
    continuadas.push(conversacion);
    return { respuesta: `Respuesta a ${mensaje}`, conversacion: conversacion ?? `conv-${mensaje}` };
  };

  await una.enviar({ mensaje: 'Primera', pagina: 1 });
  await una.enviar({ mensaje: 'Segunda', pagina: 2, seleccion: 'responde' });
  await otra.enviar({ mensaje: 'De la otra', pagina: 1 });

  expect(continuadas[0]).toBeUndefined();
  expect(continuadas[1]).toBe('conv-Primera');
  expect(continuadas[2]).toBeUndefined();
  expect(await s.get(una.ruta)).toMatchObject({
    titulo: 'Primera',
    mensajes: [
      { rol: 'docente', texto: 'Primera', pagina: 1 },
      { rol: 'chat', partes: ['Respuesta a Primera'] },
      { rol: 'docente', texto: 'Segunda', pagina: 2, seleccion: 'responde' },
      { rol: 'chat', partes: ['Respuesta a Segunda'] },
    ],
  });
  expect((await s.get(otra.ruta)).mensajes.map((m: { texto?: string }) => m.texto)).toEqual([
    'De la otra',
    undefined,
  ]);
});

test('las páginas citadas se reconocen y las que no existen se marcan como inválidas', async () => {
  const { ruta, enviar } = await conMemoria();
  s.conversar = async () => ({ respuesta: 'Elige PostgreSQL [p. 1] y mide 20 ms [p.2], pero no 9 [p. 9]. Lo resume en [p. 1-2].', conversacion: 'c' });

  const respuesta = await (await enviar({ mensaje: '¿Qué elige?', pagina: 1 })).json();

  const esperadas = [
    'Elige PostgreSQL ',
    { pagina: 1, existe: true },
    ' y mide 20 ms ',
    { pagina: 2, existe: true },
    ', pero no 9 ',
    { pagina: 9, existe: false },
    '. Lo resume en ',
    { pagina: 1, hasta: 2, existe: true },
    '.',
  ];
  expect(respuesta.partes).toEqual(esperadas);
  expect((await s.get(ruta)).mensajes[1].partes).toEqual(esperadas);
});

test('una respuesta guardada con un rango de páginas como texto lo trae como cita', async () => {
  const { id, ruta, enviar } = await conMemoria();
  s.conversar = async () => ({ respuesta: 'Sí.', conversacion: 'c' });
  await enviar({ mensaje: '¿Lo cuenta?', pagina: 1 });
  const archivo = join(s.carpetaDatos, id, 'chat.json');
  const datos = JSON.parse(await readFile(archivo, 'utf8'));
  datos.hilos[0].mensajes[1].partes = ['Lo cuenta ', { pagina: 1, existe: true }, ' y sigue [p. 1–2].'];
  await writeFile(archivo, JSON.stringify(datos));

  expect((await s.get(ruta)).mensajes[1].partes).toEqual([
    'Lo cuenta ',
    { pagina: 1, existe: true },
    ' y sigue ',
    { pagina: 1, hasta: 2, existe: true },
    '.',
  ]);
});

test('desde una respuesta del chat se crea una pregunta propia que la guarda como porqué y aparece en su página', async () => {
  const { id, enviar } = await conMemoria();
  s.conversar = async () => ({ respuesta: 'No justifica la elección de PostgreSQL [p. 1].', conversacion: 'c' });
  await enviar({ mensaje: '¿Lo justifica?', pagina: 1 });

  const res = await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
    method: 'POST',
    body: JSON.stringify({
      ambito: 'seleccion',
      pagina: 1,
      cita: 'PostgreSQL',
      motivo: 'afirmacion-sin-respaldo',
      formulacion: '¿Por qué PostgreSQL?',
      porque: '  No justifica la elección de PostgreSQL (p. 1).  ',
    }),
  });

  expect(res.status).toBe(201);
  const { preguntas } = await s.get(`/api/memorias/${id}/preguntas`);
  expect(preguntas).toMatchObject([
    {
      pagina: 1,
      cita: 'PostgreSQL',
      motivo: 'afirmacion-sin-respaldo',
      formulacion: '¿Por qué PostgreSQL?',
      porque: 'No justifica la elección de PostgreSQL (p. 1).',
      origen: 'propio',
      estado: 'guion',
    },
  ]);
});

test('una petición de preguntas en el chat propone preguntas sobre las páginas que se piden, con las mismas reglas', async () => {
  const { id } = await (
    await s.cargar(
      await crearPdf([[['Elegimos PostgreSQL frente a MongoDB.']], [['El sistema responde en 20 ms.']], [['Usamos una caché.']]]),
    )
  ).json();
  await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
    method: 'POST',
    body: JSON.stringify({ ambito: 'seleccion', pagina: 2, cita: '20 ms', motivo: 'resultado', formulacion: '¿Cómo lo midió?' }),
  });
  let recibido: EntradaPreguntas['ambito'];
  s.conversar = async () => ({ respuesta: 'De acuerdo. [preguntas p. 2-3]', conversacion: 'c' });
  s.proponerPreguntas = async ({ ambito }) => {
    recibido = ambito;
    const candidato = (pagina: number, cita: string) => ({ pagina, cita, motivo: 'decision' as const, porque: 'P.', formulacion: `¿${cita}?` });
    return [candidato(1, 'PostgreSQL'), candidato(2, '20 ms'), candidato(3, 'Usamos una caché.')];
  };

  const { ruta, enviar } = await s.abrirHilo(id);
  const res = await enviar({ mensaje: 'Dame preguntas sobre las páginas 2 y 3', pagina: 1 });

  expect(res.status).toBe(201);
  const { preguntas, ...contestacion } = await res.json();
  expect(recibido!.paginas.map((p) => p.numero)).toEqual([2, 3]);
  expect(recibido!.existentes.map((h) => h.cita)).toEqual(['20 ms']);
  // Outside the ámbito and repeating an existing cita are left out.
  expect(preguntas).toMatchObject([{ pagina: 3, cita: 'Usamos una caché.', origen: 'propuesto', estado: 'propuesta', repreguntas: [] }]);
  expect(contestacion).toEqual({
    rol: 'chat',
    partes: ['De acuerdo. He propuesto 1 pregunta nueva sobre ', { pagina: 2, existe: true }, '–', { pagina: 3, existe: true }, '.'],
  });
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas.map((h: { cita: string }) => h.cita)).toEqual(['20 ms', 'Usamos una caché.']);
  expect((await s.get(ruta)).mensajes[1]).toEqual(contestacion);
});

test('una petición de preguntas en el chat se limita a las páginas que existen y, si el modelo falla, la respuesta no se pierde', async () => {
  const { id, ruta, enviar } = await conMemoria();
  s.conversar = async () => ({ respuesta: '[preguntas p. 2-9]', conversacion: 'c' });
  let paginas: number[] = [];
  s.proponerPreguntas = async ({ ambito }) => {
    paginas = ambito!.paginas.map((p) => p.numero);
    throw new Error('Antigravity ha fallado: cuota agotada');
  };

  const res = await enviar({ mensaje: 'Dame preguntas del final', pagina: 1 });

  expect(res.status).toBe(201);
  expect(paginas).toEqual([2]);
  const { partes } = await res.json();
  expect(partes).toEqual(['No he podido proponer preguntas sobre ', { pagina: 2, existe: true }, ': Antigravity ha fallado: cuota agotada']);
  expect((await s.get(ruta)).mensajes[1].partes).toEqual(partes);
});

test('una petición de preguntas en el chat da al modelo las preguntas descartadas y no repite una cita en el mismo lote', async () => {
  const { id, enviar } = await conMemoria();
  const propia = await (
    await fetch(`${s.base}/api/memorias/${id}/preguntas`, {
      method: 'POST',
      body: JSON.stringify({ ambito: 'seleccion', pagina: 1, cita: 'PostgreSQL', motivo: 'decision', formulacion: '¿Por qué?' }),
    })
  ).json();
  await fetch(`${s.base}/api/memorias/${id}/preguntas/${propia.id}`, { method: 'PATCH', body: JSON.stringify({ estado: 'descartada' }) });
  s.conversar = async () => ({ respuesta: '[preguntas p. 1]', conversacion: 'c' });
  let recibido: EntradaPreguntas['ambito'];
  s.proponerPreguntas = async ({ ambito }) => {
    recibido = ambito;
    return ['PostgreSQL', 'MongoDB', 'MongoDB'].map((cita) => ({ pagina: 1, cita, motivo: 'decision' as const, porque: 'P.', formulacion: `¿${cita}?` }));
  };

  const { preguntas } = await (await enviar({ mensaje: 'Dame preguntas de la página 1', pagina: 1 })).json();

  expect(recibido!.existentes.map((h) => [h.cita, h.estado])).toEqual([['PostgreSQL', 'descartada']]);
  expect(preguntas.map((p: { cita: string }) => p.cita)).toEqual(['MongoDB']);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas.map((p: { cita: string }) => p.cita)).toEqual(['PostgreSQL', 'MongoDB']);
});

test('una petición de preguntas en el chat propone como mucho 3', async () => {
  const { enviar } = await conMemoria();
  s.conversar = async () => ({ respuesta: '[preguntas p. 2]', conversacion: 'c' });
  const citas = ['El sistema', 'responde', 'en 20', 'ms.'];
  s.proponerPreguntas = async () => citas.map((cita) => ({ pagina: 2, cita, motivo: 'resultado' as const, porque: 'P.', formulacion: `¿${cita}?` }));

  const { preguntas, partes } = await (await enviar({ mensaje: 'Dame preguntas de la página 2', pagina: 1 })).json();

  expect(preguntas.map((p: { cita: string }) => p.cita)).toEqual(citas.slice(0, 3));
  expect(partes).toEqual(['He propuesto 3 preguntas nuevas sobre ', { pagina: 2, existe: true }, '.']);
});

test('una petición de preguntas en el chat sobre todas las páginas de la memoria no propone nada y deja un aviso', async () => {
  const { id, ruta, enviar } = await conMemoria();
  let llamado = false;
  s.proponerPreguntas = async () => {
    llamado = true;
    return [{ pagina: 1, cita: 'PostgreSQL', motivo: 'decision', porque: 'P.', formulacion: '¿Por qué?' }];
  };

  for (const marca of ['[preguntas p. 1-2]', '[preguntas p. 1-9]']) {
    s.conversar = async () => ({ respuesta: `De acuerdo. ${marca}`, conversacion: 'c' });
    const res = await enviar({ mensaje: 'Dame preguntas de toda la memoria', pagina: 1 });

    expect(res.status).toBe(201);
    const cuerpo = await res.json();
    expect(cuerpo).not.toHaveProperty('preguntas');
    expect(cuerpo.partes.join('')).toMatch(/^De acuerdo\. .*memoria entera.*páginas/);
  }
  expect(llamado).toBe(false);
  expect((await s.get(`/api/memorias/${id}/preguntas`)).preguntas).toEqual([]);
  expect((await s.get(ruta)).mensajes[1].partes.join('')).toMatch(/memoria entera/);
});

test('las instrucciones del chat le dicen al modelo que pregunte sobre qué páginas si le piden preguntas de la memoria entera', () => {
  expect(inicioDeConversacion([{ numero: 1, parrafos: ['Uno.'] }])).toMatch(/memoria entera.*pregúntale sobre qué páginas/);
});

test('la petición del docente llega a quien propone las preguntas, para que respete cuántas y sobre qué', async () => {
  const { enviar } = await conMemoria();
  const mensaje = 'Elabora únicamente 1 pregunta relativa a las decisiones del estudiante.';
  s.conversar = async () => ({ respuesta: '[preguntas p. 1]', conversacion: 'c' });
  let recibido: EntradaPreguntas | undefined;
  s.proponerPreguntas = async (e) => {
    recibido = e;
    return [];
  };

  expect((await enviar({ mensaje, pagina: 1 })).status).toBe(201);

  expect(recibido!.peticion).toBe(mensaje);
  const instrucciones = instruccionesAmbito(recibido!.ambito, recibido!.peticion);
  expect(instrucciones).toContain(mensaje);
  expect(instrucciones).toMatch(/cuántas quiere, propón ese número, sin pasar de 3/);
});

test('las instrucciones del chat le dicen al modelo que use la página actual si no se indica otra, y que no explique su mecanismo', () => {
  const instrucciones = inicioDeConversacion([{ numero: 1, parrafos: ['Uno.'] }]);
  expect(instrucciones).toMatch(/Si no dice sobre qué parte las quiere.*usa la página en la que está/);
  expect(instrucciones).toMatch(/No le expliques al docente cómo funciona la herramienta por dentro/);
});

test('un mensaje inválido se rechaza y un fallo del modelo se cuenta sin guardar nada', async () => {
  const { ruta, enviar } = await conMemoria();
  for (const cuerpo of [null, { mensaje: '  ', pagina: 1 }, { mensaje: 'Hola', pagina: 9 }, { mensaje: 'Hola', pagina: 1, seleccion: 3 }])
    expect((await enviar(cuerpo)).status).toBe(400);

  s.conversar = async () => {
    throw new Error('Antigravity ha fallado: cuota agotada');
  };
  const res = await enviar({ mensaje: 'Hola', pagina: 1 });
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/cuota agotada/);
  expect(await s.get(ruta)).toMatchObject({ titulo: '', mensajes: [] });
  expect((await fetch(`${s.base}/api/memorias/00000000-0000-0000-0000-000000000000/hilos`)).status).toBe(404);
});
