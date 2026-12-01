// Writes server/ejemplo/memoria.pdf, the memoria de ejemplo, from the text below: node server/ejemplo/generar.ts
// Development only (pdf-lib is a devDependency): the tool ships the PDF it writes. The citas in server/ejemplo.ts
// quote this text, and tests/ejemplo.test.ts checks they are still in it.
import { writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { anadirMarcadores, type Marcador } from '../../tests/pdf.ts';

// A string is a paragraph.
type Bloque = string | { capitulo: string } | { seccion: string } | { portada: string; tamano: number; negrita?: boolean };

const PAGINAS: Bloque[][] = [
  [
    { portada: 'Grado en Ingeniería Informática', tamano: 13 },
    { portada: 'Proyecto Fin de Grado', tamano: 14 },
    { portada: 'Sistema de control y seguridad de un parque temático con animales', tamano: 20, negrita: true },
    { portada: 'Autora: Elena Sattler Ruiz', tamano: 12 },
    { portada: 'Director: Dr. Ian Malcolm Ortega', tamano: 12 },
    { portada: 'Junio de 2026', tamano: 12 },
    { portada: 'Memoria de ejemplo: un PFG inventado, sin datos de ninguna persona real.', tamano: 9 },
  ],
  [
    { capitulo: 'Resumen' },
    'Este proyecto diseña e implanta el sistema de control y seguridad del Parque Isla Nublada, un parque temático que la empresa GenIsla está construyendo en una isla del Pacífico y que exhibirá especies animales recuperadas a partir de material genético antiguo. El sistema reúne en un único centro de control la vigilancia de los recintos, las vallas electrificadas, el recuento automático de los animales y los vehículos que llevan a los visitantes por el recorrido.',
    'La memoria describe los requisitos del parque, la arquitectura elegida, el módulo de recuento de ejemplares, la gestión de la población animal y la seguridad perimetral. Las pruebas, realizadas durante tres semanas antes de la apertura, muestran que el sistema cumple los requisitos de disponibilidad y que el recuento coincide con la población esperada.',
    'Palabras clave: sistemas de control, seguridad, sensores, parque temático, disponibilidad.',
  ],
  [
    { capitulo: 'Índice' },
    '1. Introducción · página 4',
    '2. Requisitos · página 5',
    '3. Arquitectura del sistema · página 6',
    '4. Módulo de recuento de ejemplares · página 7',
    '5. Población y gestión de especies · página 8',
    '6. Seguridad perimetral y energía · página 9',
    '7. Pruebas y resultados · página 10',
    '8. Conclusiones y trabajo futuro · página 11',
    'Bibliografía · página 12',
  ],
  [
    { capitulo: '1. Introducción' },
    { seccion: '1.1. Contexto' },
    'GenIsla es una empresa de biotecnología que ha recuperado varias especies extinguidas a partir de material genético conservado en ámbar y en restos fósiles. Para darlas a conocer al público, la empresa está construyendo el Parque Isla Nublada, en una isla volcánica a unos doscientos kilómetros de la costa, con quince recintos, un hotel y un centro de visitantes.',
    'Un parque así no puede funcionar con los sistemas de un zoológico corriente. Los animales son grandes, algunos son peligrosos y casi no se sabe nada de su comportamiento. Por eso el parque necesita saber en todo momento dónde está cada ejemplar, que las vallas funcionan y que ningún visitante sale del recorrido previsto.',
    { seccion: '1.2. Objetivos' },
    'El objetivo principal es diseñar e implantar un sistema que controle desde un único centro la seguridad de todo el parque. De él se derivan cuatro objetivos concretos: vigilar el estado de las vallas y las puertas de cada recinto; contar automáticamente los ejemplares de cada especie; guiar los vehículos del recorrido; y avisar al personal ante cualquier incidencia.',
    'El parque abrirá al público la próxima temporada, así que el sistema debe estar terminado y probado antes de esa fecha.',
    { seccion: '1.3. Estructura de la memoria' },
    'El capítulo 2 recoge los requisitos del parque. El capítulo 3 describe la arquitectura del sistema y el 4, el módulo de recuento. El capítulo 5 trata la población animal y el 6, la seguridad perimetral y la energía. El capítulo 7 presenta las pruebas y sus resultados, y el 8, las conclusiones.',
  ],
  [
    { capitulo: '2. Requisitos' },
    { seccion: '2.1. Requisitos funcionales' },
    'Los requisitos se obtuvieron en cuatro entrevistas con el director del parque, el jefe de guardas y la veterinaria jefe. Se resumen en los siguientes:',
    'RF1. Mostrar en el centro de control el estado de cada valla y de cada puerta, con un aviso cuando una valla pierda tensión o una puerta se abra sin orden.',
    'RF2. Contar los ejemplares de cada especie al menos una vez cada cinco minutos y avisar si falta alguno.',
    'RF3. Guiar los vehículos eléctricos del recorrido por su carril y detenerlos si se acercan a un recinto con la valla desactivada.',
    'RF4. Permitir que el personal del centro de control abra y cierre las puertas de los recintos a distancia.',
    { seccion: '2.2. Requisitos no funcionales' },
    'RNF1. El sistema debe estar disponible al menos el 99,5 % del tiempo, porque una parada deja el parque sin vigilancia.',
    'RNF2. Un aviso debe llegar al centro de control en menos de dos segundos.',
    'RNF3. El sistema debe poder mantenerse con el personal técnico del parque, sin depender de empresas externas.',
  ],
  [
    { capitulo: '3. Arquitectura del sistema' },
    { seccion: '3.1. Visión general' },
    'El sistema sigue una arquitectura centralizada. Unos trescientos sensores repartidos por la isla (de movimiento, de tensión en las vallas y de apertura en las puertas) envían sus lecturas por una red de fibra a un servidor central situado en el centro de control. El servidor procesa las lecturas, guarda su historial en una base de datos y muestra el estado del parque en las pantallas del centro de control.',
    { seccion: '3.2. Componentes' },
    'El servidor central ejecuta cuatro servicios: el de vallas y puertas, el de recuento, el de vehículos y el de avisos. Todos comparten la misma base de datos y se comunican mediante mensajes. Las pantallas del centro de control se actualizan cada segundo con el estado que publica cada servicio.',
    'Los sensores de los recintos funcionan con la red eléctrica del parque. Las puertas tienen cerraduras eléctricas que el servidor abre y cierra a distancia.',
    { seccion: '3.3. Desarrollo y mantenimiento' },
    'Todo el sistema lo ha programado un único desarrollador, que también se encargará de mantenerlo después de la apertura. Solo él tiene acceso al código fuente y a las claves de administración del servidor central.',
    'El código está en un único repositorio y se instala a mano en el servidor central. No hay un entorno de pruebas separado: los cambios se prueban directamente en el parque, fuera del horario de visitas.',
  ],
  [
    { capitulo: '4. Módulo de recuento de ejemplares' },
    { seccion: '4.1. Funcionamiento' },
    'Cada recinto tiene sensores de movimiento que detectan a los animales y los identifican por su tamaño y su forma de desplazarse. Cada cinco minutos, el módulo de recuento recorre las lecturas de todos los recintos y cuenta cuántos ejemplares hay de cada especie.',
    'Para no sobrecargar el servidor, el recuento de cada especie se detiene al llegar al número esperado de ejemplares. Si se cuentan todos los ejemplares que el parque espera de una especie, el módulo da el recuento por bueno y pasa a la siguiente.',
    'El número esperado de cada especie lo introduce el personal del parque cuando llega un ejemplar nuevo desde el laboratorio. En la apertura, el parque espera 238 ejemplares de quince especies.',
    { seccion: '4.2. Avisos' },
    'Si el recuento de una especie queda por debajo del número esperado, el módulo envía un aviso al centro de control con el recinto y la especie. El aviso se repite cada cinco minutos hasta que el recuento vuelve a coincidir.',
  ],
  [
    { capitulo: '5. Población y gestión de especies' },
    { seccion: '5.1. Origen de los ejemplares' },
    'Todos los ejemplares nacen en el laboratorio de GenIsla, a partir de huevos incubados en condiciones controladas. Cuando un ejemplar está listo, se traslada a su recinto y se da de alta en el sistema con su especie y su recinto.',
    { seccion: '5.2. Control de la reproducción' },
    'El laboratorio solo produce hembras, de modo que la reproducción de los animales es imposible fuera del laboratorio. Por eso el sistema no necesita contemplar nacimientos dentro del parque, y el número de ejemplares de cada especie solo cambia cuando llega uno nuevo o cuando muere uno.',
    { seccion: '5.3. Censo visual' },
    'Además del recuento automático, los guardas hacen cada mes un censo visual desde los vehículos y desde el aire. En el censo de marzo contaron 246 ejemplares, y en el recinto norte encontraron restos de cáscaras de huevo.',
    'La veterinaria jefe atribuye la diferencia a errores del censo visual, que es menos preciso que el automático, y a cáscaras traídas por aves desde fuera del recinto.',
  ],
  [
    { capitulo: '6. Seguridad perimetral y energía' },
    { seccion: '6.1. Vallas electrificadas' },
    'Cada recinto está rodeado por una valla de entre cinco y diez metros de altura, electrificada a 10 000 voltios. El servicio de vallas mide la tensión de cada tramo cada segundo y avisa al centro de control si un tramo baja de la tensión mínima.',
    { seccion: '6.2. Puertas' },
    'Las puertas de los recintos se abren solo desde el centro de control. Si el servidor central no responde, las cerraduras se quedan en su último estado.',
    { seccion: '6.3. Energía' },
    'Todo el parque recibe la electricidad de una central situada en el norte de la isla. El centro de control tiene un generador auxiliar que arranca solo y mantiene en marcha el servidor central si falla la red. Las vallas tienen su propio generador auxiliar, que no arranca solo.',
    'Si una tormenta provoca un apagón, las vallas se quedan sin corriente hasta que un técnico arranca a mano su generador, en un edificio separado del centro de control. Este caso no se ha probado, porque las tormentas fuertes son raras en la isla.',
  ],
  [
    { capitulo: '7. Pruebas y resultados' },
    { seccion: '7.1. Plan de pruebas' },
    'Las pruebas se hicieron durante las tres semanas anteriores a la visita de los inversores, con el parque cerrado al público y en la estación seca. Se probaron por separado los cuatro servicios y después el sistema completo, con el personal del centro de control.',
    { seccion: '7.2. Disponibilidad' },
    'Durante las pruebas, el sistema alcanzó una disponibilidad del 99,9 %, por encima del 99,5 % que pedía el requisito RNF1. Solo hubo una parada, de unos treinta minutos, mientras el desarrollador instalaba una versión nueva.',
    { seccion: '7.3. Recuento' },
    'El recuento automático dio 238 ejemplares en todas las pruebas, exactamente el número esperado, así que el módulo de recuento no generó ningún aviso.',
    { seccion: '7.4. Tiempo de los avisos' },
    'Los avisos llegaron al centro de control en una media de 1,2 segundos, por debajo de los dos segundos del requisito RNF2.',
  ],
  [
    { capitulo: '8. Conclusiones y trabajo futuro' },
    'El sistema cumple los objetivos del proyecto: controla desde un único centro las vallas, las puertas, el recuento de ejemplares y los vehículos, y las pruebas confirman que cumple los requisitos de disponibilidad y de tiempo de los avisos.',
    'El parque puede abrir con la seguridad garantizada.',
    'Como trabajo futuro se propone añadir a los recintos cámaras que reconozcan cada especie, ampliar el recorrido a la parte sur de la isla y ofrecer a los visitantes una aplicación móvil con información de cada animal.',
  ],
  [
    { capitulo: 'Bibliografía' },
    '[1] GenIsla. Manual de operación del Parque Isla Nublada. Documento interno, 2025.',
    '[2] Asociación de Parques de Fauna. Guía de seguridad en recintos de grandes animales. 2019.',
    '[3] Normas de diseño de vallas electrificadas para instalaciones con animales. Comité técnico de seguridad, 2022.',
    '[4] Documentación del sistema de vehículos guiados del parque. GenIsla, 2025.',
  ],
];

const [ANCHO_PAGINA, ALTO_PAGINA, MARGEN] = [595, 842, 72];
const ANCHO = ANCHO_PAGINA - 2 * MARGEN;

const doc = await PDFDocument.create({ updateMetadata: false }); // the same PDF on every run
const normal = await doc.embedFont(StandardFonts.Helvetica);
const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
const marcadores: Marcador[] = [];

// Gaps between blocks stay well above 1.3 times the line gap, so the extraction splits them into paragraphs.
PAGINAS.forEach((bloques, i) => {
  const pagina = doc.addPage([ANCHO_PAGINA, ALTO_PAGINA]);
  let y = i === 0 ? 640 : 770;
  for (const bloque of bloques) {
    const [texto, fuente, tamano, interlineado, despues, centrado] =
      typeof bloque === 'string'
        ? [bloque, normal, 11, 15, 9, false]
        : 'capitulo' in bloque
          ? [bloque.capitulo, negrita, 17, 22, 14, false]
          : 'seccion' in bloque
            ? [bloque.seccion, negrita, 12, 15, 9, false]
            : [bloque.portada, bloque.negrita ? negrita : normal, bloque.tamano, bloque.tamano * 1.3, 40, true];
    if (typeof bloque !== 'string' && 'capitulo' in bloque) marcadores.push({ titulo: bloque.capitulo, pagina: i + 1 });
    if (typeof bloque !== 'string' && 'seccion' in bloque) y -= 6;
    for (const linea of lineas(texto, fuente, tamano)) {
      const ancho = fuente.widthOfTextAtSize(linea, tamano);
      pagina.drawText(linea, { x: centrado ? (ANCHO_PAGINA - ancho) / 2 : MARGEN, y, size: tamano, font: fuente });
      y -= interlineado;
    }
    y -= despues;
    if (y < MARGEN) throw new Error(`La página ${i + 1} no cabe.`);
  }
});

function lineas(texto: string, fuente: typeof normal, tamano: number): string[] {
  const resultado: string[] = [];
  for (const palabra of texto.split(' ')) {
    const linea = resultado.length ? `${resultado.at(-1)} ${palabra}` : palabra;
    if (resultado.length && fuente.widthOfTextAtSize(linea, tamano) <= ANCHO) resultado[resultado.length - 1] = linea;
    else resultado.push(palabra);
  }
  return resultado;
}

anadirMarcadores(doc, marcadores);
doc.setTitle('Sistema de control y seguridad de un parque temático con animales');
await writeFile(new URL('./memoria.pdf', import.meta.url), await doc.save());
