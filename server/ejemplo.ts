// The memoria de ejemplo: an invented PFG the tool brings with its preguntas, an anotación, a hilo and a guion,
// and a recorded model that answers on it without Antigravity (spec #51).
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { crearAlmacen } from './almacen.ts';
import type { Anotacion } from './anotaciones.ts';
import { ambitoDePregunta, partes, type Hilo } from './chat.ts';
import { extraer } from './extraccion.ts';
import type { Borrador, Modelo } from './modelo.ts';
import { aceptarPropuestos, type Pregunta, type PreguntaCandidata } from './preguntas.ts';

// Fixed, so the recorded model recognises it by its folder.
export const ID_EJEMPLO = '00000000-0000-4000-8000-00000000e1e0';
const NOMBRE = 'Memoria de ejemplo.pdf';
// The PDF comes from server/ejemplo/generar.ts.
const PDF = new URL('./ejemplo/memoria.pdf', import.meta.url);
// Left in the data folder once the memoria de ejemplo is created: deleted, it does not come back on its own.
const CREADA = '.memoria-de-ejemplo';

// Everything the recorded model proposes, in order of priority. The first four are already proposed in the memoria.
export const CANDIDATAS: PreguntaCandidata[] = [
  {
    pagina: 6,
    cita: 'Todo el sistema lo ha programado un único desarrollador, que también se encargará de mantenerlo después de la apertura.',
    motivo: 'decision',
    porque: 'La memoria no explica por qué una sola persona, y choca con el requisito RNF3 de mantenerlo con el personal del parque (p. 5).',
    formulacion: '¿Por qué decidiste que una sola persona programara y mantuviera todo el sistema, y qué pasa si esa persona no está?',
  },
  {
    pagina: 8,
    cita: 'El laboratorio solo produce hembras, de modo que la reproducción de los animales es imposible fuera del laboratorio.',
    motivo: 'afirmacion-sin-respaldo',
    porque: 'Lo da por seguro sin ninguna prueba, y el recuento y el resto del sistema dependen de que sea cierto.',
    formulacion: '¿En qué te basas para afirmar que la reproducción de los animales es imposible fuera del laboratorio?',
  },
  {
    pagina: 10,
    cita: 'El recuento automático dio 238 ejemplares en todas las pruebas, exactamente el número esperado, así que el módulo de recuento no generó ningún aviso.',
    motivo: 'contradiccion',
    porque: 'No casa con el censo visual de marzo, que contó 246 ejemplares y encontró cáscaras de huevo (p. 8).',
    formulacion: 'El recuento automático da siempre 238 ejemplares y el censo de marzo contó 246. ¿Cómo explicas la diferencia?',
  },
  {
    pagina: 10,
    cita: 'Durante las pruebas, el sistema alcanzó una disponibilidad del 99,9 %, por encima del 99,5 % que pedía el requisito RNF1.',
    motivo: 'resultado',
    porque: 'Conviene ver si sabe qué mide esa cifra y si tres semanas en la estación seca bastan para darla por buena.',
    formulacion: '¿Cómo mediste el 99,9 % de disponibilidad y qué contaste como parada?',
  },
  {
    pagina: 7,
    cita: 'Para no sobrecargar el servidor, el recuento de cada especie se detiene al llegar al número esperado de ejemplares.',
    motivo: 'limite',
    porque: 'Si en un recinto hay más ejemplares de los esperados, el recuento nunca lo vería.',
    formulacion: '¿Qué pasaría con el recuento si en un recinto hubiera más ejemplares de los esperados?',
  },
  {
    pagina: 9,
    cita: 'Si una tormenta provoca un apagón, las vallas se quedan sin corriente hasta que un técnico arranca a mano su generador, en un edificio separado del centro de control.',
    motivo: 'limite',
    porque: 'Es el caso más desfavorable para la seguridad, y la memoria reconoce que no se ha probado.',
    formulacion: 'Durante una tormenta con apagón, ¿cuánto tiempo estarían las vallas sin corriente y qué haría el centro de control mientras tanto?',
  },
  {
    pagina: 7,
    cita: 'Cada recinto tiene sensores de movimiento que detectan a los animales y los identifican por su tamaño y su forma de desplazarse.',
    motivo: 'explicacion',
    porque: 'Es la base del recuento: debería saber contar cómo se distingue un ejemplar de una especie de uno de otra.',
    formulacion: '¿Cómo distinguen los sensores un ejemplar de una especie de uno de otra?',
  },
  {
    pagina: 6,
    cita: 'El sistema sigue una arquitectura centralizada.',
    motivo: 'decision',
    porque: 'Elige un único servidor central sin compararlo con otras opciones, en un sistema que debe estar siempre disponible.',
    formulacion: '¿Por qué elegiste una arquitectura centralizada para un sistema de seguridad que no puede pararse?',
  },
  {
    pagina: 9,
    cita: 'Si el servidor central no responde, las cerraduras se quedan en su último estado.',
    motivo: 'limite',
    porque: 'Una puerta abierta seguiría abierta justo cuando el centro de control no puede cerrarla.',
    formulacion: '¿Qué pasa con una puerta que está abierta si el servidor central deja de responder?',
  },
  {
    pagina: 10,
    cita: 'Los avisos llegaron al centro de control en una media de 1,2 segundos, por debajo de los dos segundos del requisito RNF2.',
    motivo: 'resultado',
    porque: 'Una media no dice cuánto tardó el aviso más lento, que es el que importa para la seguridad.',
    formulacion: '¿Cuánto tardó el aviso más lento y qué habría pasado si hubiera tardado más de dos segundos?',
  },
  {
    pagina: 11,
    cita: 'El parque puede abrir con la seguridad garantizada.',
    motivo: 'afirmacion-sin-respaldo',
    porque: 'Las pruebas no cubren ni una tormenta ni un recuento por encima de lo esperado.',
    formulacion: '¿Qué pruebas te permiten decir que la seguridad del parque está garantizada?',
  },
  {
    pagina: 4,
    cita: 'Por eso el parque necesita saber en todo momento dónde está cada ejemplar, que las vallas funcionan y que ningún visitante sale del recorrido previsto.',
    motivo: 'explicacion',
    porque: 'Son las tres necesidades de las que sale todo el sistema: debería poder contarlas con sus palabras.',
    formulacion: '¿Cómo cubre tu sistema cada una de esas tres necesidades del parque?',
  },
];

// What the recorded chat answers on each page; a request for preguntas is marked like the real model does.
const RESPUESTAS: Record<number, string> = {
  4: 'El capítulo 1 presenta el Parque Isla Nublada y su objetivo: controlar desde un único centro las vallas, las puertas, el recuento y los vehículos [p. 4]. Fija además un plazo: el sistema debe estar probado antes de abrir la próxima temporada [p. 4].',
  5: 'Los requisitos salen de cuatro entrevistas [p. 5]. Los no funcionales piden un 99,5 % de disponibilidad, avisos en menos de dos segundos y que el sistema se mantenga con el personal del parque [p. 5].',
  6: 'La memoria elige un servidor central con cuatro servicios que comparten base de datos [p. 6]. No compara esta arquitectura con otras, y deja todo el desarrollo y el mantenimiento a un único desarrollador [p. 6], aunque el requisito RNF3 pide que lo mantenga el personal del parque [p. 5].',
  7: 'El recuento cuenta cada cinco minutos los ejemplares de cada especie, pero se detiene al llegar al número esperado [p. 7]. Así, nunca puede dar más ejemplares de los que el parque espera, solo menos, y solo avisa cuando faltan [p. 7].',
  8: 'La memoria afirma que la reproducción es imposible porque el laboratorio solo produce hembras, sin aportar ninguna prueba [p. 8]. En la misma página, el censo de marzo cuenta 246 ejemplares y encuentra cáscaras de huevo [p. 8], mientras que el recuento automático da 238 [p. 10].',
  9: 'Las vallas tienen su propio generador, que no arranca solo [p. 9]. Con un apagón por tormenta quedarían sin corriente hasta que un técnico llegue a arrancarlo, y la memoria reconoce que ese caso no se ha probado [p. 9].',
  10: 'Las pruebas duraron tres semanas, en la estación seca y con el parque cerrado [p. 10]. De ahí salen el 99,9 % de disponibilidad, con una sola parada de unos treinta minutos, y el recuento de 238 ejemplares en todas las pruebas [p. 10].',
  11: 'Las conclusiones dan la seguridad por garantizada [p. 11], aunque las pruebas no incluyeron ninguna tormenta [p. 9] [p. 10].',
};

// What the recorded model drafts for the preguntas it knows, by their cita.
const BORRADORES: Record<string, Borrador> = {
  [CANDIDATAS[0].cita]: {
    formulacion: 'Si mañana el único desarrollador del sistema dejara el parque, ¿quién podría mantenerlo y cómo?',
    contexto: 'En el capítulo 3 explicas que todo el sistema lo programa y lo mantiene una sola persona [p. 6]. El requisito RNF3, en cambio, pide que lo pueda mantener el personal técnico del parque [p. 5].',
  },
  [CANDIDATAS[1].cita]: {
    formulacion: '¿Cómo sabes que la reproducción de los animales es imposible fuera del laboratorio, y qué pasaría si no lo fuera?',
    contexto: 'En el capítulo 5 afirmas que el laboratorio solo produce hembras y que por eso los animales no pueden reproducirse en el parque [p. 8]. De esa afirmación depende que el sistema no contemple nacimientos [p. 8].',
  },
  [CANDIDATAS[2].cita]: {
    formulacion: 'Si el recuento se detiene al llegar a 238, ¿podría haber contado alguna vez más ejemplares de los esperados?',
    contexto: 'En las pruebas, el recuento automático dio siempre 238 ejemplares, el número esperado [p. 10]. El censo visual de marzo, en cambio, contó 246 y encontró cáscaras de huevo [p. 8].',
  },
  [CANDIDATAS[3].cita]: {
    formulacion: '¿Qué contaste como parada al medir el 99,9 % de disponibilidad, y crees que la cifra se mantendría en la estación de lluvias?',
    contexto: 'En el capítulo 7 das una disponibilidad del 99,9 % durante tres semanas de pruebas, en la estación seca y con el parque cerrado [p. 10].',
  },
  [CANDIDATAS[5].cita]: {
    formulacion: 'Si esta noche una tormenta dejara el parque sin luz, ¿qué pasaría con las vallas hasta que llegara el técnico?',
    contexto: 'En el capítulo 6 explicas que el generador de las vallas no arranca solo y está en un edificio aparte [p. 9]. También dices que este caso no se ha probado [p. 9].',
  },
};

const enPagina = (pagina: number) => `[p. ${pagina}]`;

// Answers from what is written above; never calls Antigravity, so it needs no session and spends no quota.
const grabado: Pick<Modelo, 'proponerPreguntas' | 'conversar' | 'redactarBorrador'> = {
  // On a page without its own preguntas, one on its longest paragraph, so a request always gives something.
  async proponerPreguntas({ ambito }) {
    if (aceptarPropuestos(CANDIDATAS, ambito.paginas, ambito.existentes).length) return CANDIDATAS;
    let [pagina, parrafo] = [0, ''];
    for (const p of ambito.paginas) for (const t of p.parrafos) if (t.length > parrafo.length) [pagina, parrafo] = [p.numero, t];
    if (!parrafo) return [];
    // Its first sentence: a full stop after a letter, so «1. Introducción» is not one.
    const cita = parrafo.split(/(?<=\p{L}\.) /u)[0];
    return [
      {
        pagina,
        cita,
        motivo: 'explicacion',
        porque: 'Comprueba que el estudiante sabe contar este punto con sus palabras.',
        formulacion: `¿Puedes explicar con tus palabras lo que dice tu memoria en «${cita}»?`,
      },
    ];
  },

  async conversar({ mensaje, pagina }) {
    const respuesta = /pregunta/i.test(mensaje)
      ? `Te propongo algunas sobre esta página. [preguntas p. ${pagina}]`
      : (RESPUESTAS[pagina] ??
        `En la memoria de ejemplo, las respuestas del agente vienen escritas de antemano, y no hay una para ${enPagina(pagina)}. Prueba en las páginas 4 a 11, o pídeme preguntas sobre esta.`);
    return { respuesta, conversacion: 'ejemplo' };
  },

  async redactarBorrador({ pregunta }) {
    return (
      BORRADORES[pregunta.cita] ?? {
        formulacion: pregunta.formulacion,
        contexto: pregunta.cita
          ? `En la página ${pregunta.pagina} de tu memoria dices: «${pregunta.cita}» [p. ${pregunta.pagina}].`
          : `Te pregunto por la página ${pregunta.pagina} de tu memoria [p. ${pregunta.pagina}].`,
      }
    );
  },
};

// The memoria de ejemplo as it comes, replacing whatever it had; gives its id.
export async function crearMemoriaDeEjemplo(carpetaDatos: string) {
  const almacen = crearAlmacen(carpetaDatos);
  await almacen.borrar(ID_EJEMPLO);
  const pdf = new Uint8Array(await readFile(PDF)); // pdf.js refuses a Buffer
  const { paginas } = await almacen.guardar(NOMBRE, pdf, await extraer(pdf), ID_EJEMPLO);

  const [unico, reproduccion, recuento, disponibilidad] = CANDIDATAS;
  const propuesta = (c: PreguntaCandidata, id: string): Pregunta => ({
    ...c,
    id,
    contexto: '',
    origen: 'propuesto',
    estado: 'propuesta',
    repreguntas: [],
  });
  const enGuion: Pregunta = {
    ...propuesta(recuento, 'e1e00000-0000-4000-8000-000000000003'),
    estado: 'guion',
    hilo: 'e1e00000-0000-4000-8000-0000000000a1',
    ...BORRADORES[recuento.cita],
    repreguntas: ['¿Has comprobado si el límite del recuento puede ocultar ejemplares de más?'],
  };
  await almacen.guardarPreguntas(ID_EJEMPLO, [
    propuesta(unico, 'e1e00000-0000-4000-8000-000000000001'),
    propuesta(reproduccion, 'e1e00000-0000-4000-8000-000000000002'),
    enGuion,
    propuesta(disponibilidad, 'e1e00000-0000-4000-8000-000000000004'),
  ]);

  const anotacion: Anotacion = {
    id: 'e1e00000-0000-4000-8000-0000000000b1',
    pagina: 4,
    cita: 'El parque abrirá al público la próxima temporada, así que el sistema debe estar terminado y probado antes de esa fecha.',
    comentario: '¿Le dio tiempo a probarlo todo? Las pruebas duraron tres semanas (p. 10).',
  };
  await almacen.guardarAnotaciones(ID_EJEMPLO, [anotacion]);

  const chat = (texto: string) => ({ rol: 'chat' as const, partes: partes(texto, paginas) });
  const hilo: Hilo = {
    id: enGuion.hilo!,
    titulo: 'Recuento frente al censo',
    ambito: ambitoDePregunta(enGuion),
    pregunta: enGuion.id,
    mensajes: [
      { rol: 'docente', texto: '¿Dice la memoria algo más sobre cuántos ejemplares hay?', pagina: 10 },
      chat(
        'Sí. El censo visual de marzo contó 246 ejemplares, y en el recinto norte aparecieron cáscaras de huevo [p. 8]. La memoria atribuye la diferencia a errores del censo [p. 8], pero no la relaciona con el recuento automático, que deja de contar al llegar al número esperado [p. 7].',
      ),
      { rol: 'docente', texto: '¿Y el número esperado cambia si nace un animal en el parque?', pagina: 10 },
      chat(
        'No. El número esperado solo lo cambia el personal cuando llega un ejemplar nuevo del laboratorio [p. 7], porque la memoria da por hecho que los animales no pueden reproducirse fuera de él [p. 8].',
      ),
    ],
  };
  await almacen.guardarHilos(ID_EJEMPLO, [hilo]);
  return ID_EJEMPLO;
}

// Creates the memoria de ejemplo the first time the tool starts, and answers on it with the recorded model;
// on every other memoria, with the one given.
export async function conMemoriaDeEjemplo({ carpetaDatos, modelo }: { carpetaDatos: string; modelo: Modelo }) {
  const creada = join(carpetaDatos, CREADA);
  if (!existsSync(creada)) {
    await crearMemoriaDeEjemplo(carpetaDatos);
    await writeFile(creada, '');
  }
  const de = (carpeta: string) => (basename(carpeta) === ID_EJEMPLO ? grabado : modelo);
  const repartido: Modelo = {
    disponibilidad: () => modelo.disponibilidad(),
    instalar: () => modelo.instalar(),
    iniciarSesion: () => modelo.iniciarSesion(),
    versionAgy: () => modelo.versionAgy(),
    proponerPreguntas: (e) => de(e.carpeta).proponerPreguntas(e),
    conversar: (e) => de(e.carpeta).conversar(e),
    redactarBorrador: (e) => de(e.carpeta).redactarBorrador(e),
  };
  return { carpetaDatos, modelo: repartido };
}
