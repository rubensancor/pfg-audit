# PFG Audit

Herramienta que ayuda al docente a leer la memoria de un PFG y a preparar la defensa con preguntas que comprueben el dominio del estudiante.

## Personas

**Estudiante**:
Autor del PFG que lo defiende ante el tribunal.
_Avoid_: alumno

**Docente**:
Persona que usa la herramienta para preparar una defensa; normalmente, miembro del tribunal.
_Avoid_: profesor, usuario

**Tribunal**:
Conjunto de docentes que juzga la defensa y califica el PFG.
_Avoid_: comisión, jurado

## Trabajo

**PFG**:
Proyecto Fin de Grado: el trabajo que el estudiante presenta para obtener el título.
_Avoid_: TFG, trabajo, proyecto

**Memoria**:
Documento (PDF) en el que el estudiante describe su PFG.
_Avoid_: informe, documento, trabajo

**Defensa**:
Acto en el que el estudiante presenta su PFG y responde a las preguntas del tribunal.
_Avoid_: exposición, presentación

**Dominio**:
Lo que la defensa comprueba: que el estudiante entiende, justifica y sabe defender lo que dice su memoria. No es una estimación de quién la escribió.
_Avoid_: autoría, originalidad

## En la herramienta

**Inicio**:
La vista con todas las memorias cargadas, desde la que el docente abre una o carga otra. Se llega con el icono de la barra; las memorias abiertas siguen en sus pestañas.
_Avoid_: portada, home, lista de memorias

**Bienvenida**:
La ventana que el docente pasa la primera vez, antes de usar la herramienta: qué es la herramienta, el recorrido y Antigravity, que se instala solo, le lleva a iniciar sesión con su cuenta institucional y comprueba que su cuenta tiene licencia. Puede dejar Antigravity para más tarde: el aviso de la barra dice entonces que falta y reabre la bienvenida solo en Antigravity.
_Avoid_: onboarding, configuración, asistente de instalación

**Memoria de ejemplo**:
La memoria de un PFG inventado, sin datos personales, que la herramienta trae con preguntas, una anotación, un hilo y un guion ya hechos. Lo que responde el agente en ella viene escrito de antemano, así que no necesita la sesión de Antigravity ni gasta cuota.
_Avoid_: PFG de prueba, demo, memoria de prueba

**Recorrido**:
La visita guiada, paso a paso, por la memoria de ejemplo, que enseña al docente el flujo principal de la herramienta. Se empieza desde la bienvenida o desde la ayuda, y acaba en el inicio; repetirlo devuelve la memoria de ejemplo a como venía.
_Avoid_: tutorial, tour

**Informe de problemas**:
Lo que el docente manda al responsable cuando algo falla, con el botón «Informar del problema»: la versión, el equipo, el estado de Antigravity y qué falló, nunca nada de las memorias. Va por GitHub, que es público, o por correo o copiado, que llevan además el error completo. No es la memoria.
_Avoid_: reporte, feedback, ticket

## Preparación

**Pregunta**:
Punto concreto de la memoria, con su página y su cita, donde el docente comprobará en la defensa el dominio del estudiante. Lleva su motivo, su porqué, su formulación, su contexto y sus repreguntas.
_Avoid_: hilo, sugerencia, pista, punto débil, cuestión, ítem

**Formulación**:
El texto de la pregunta tal como el docente la hará en la defensa. La herramienta puede proponer un borrador; la versión final es del docente.
_Avoid_: enunciado

**Contexto**:
Lo que el docente dice al estudiante antes de la formulación para situarle: de qué parte de la memoria habla, qué dice y por qué se lo pregunta.
_Avoid_: planteamiento, introducción

**Porqué**:
La frase que explica al docente por qué conviene hacer una pregunta. No se dice al estudiante.

**Motivo**:
El tipo de comprobación que hace una pregunta. Es uno de estos seis:
- **Decisión**: la memoria elige algo frente a otras opciones.
- **Afirmación sin respaldo**: la memoria afirma algo sin evidencia, cita ni prueba.
- **Contradicción**: dos partes de la memoria no casan.
- **Resultado**: una cifra o conclusión que el estudiante debe saber interpretar.
- **Explicación**: algo concreto que el estudiante debería poder contar con sus palabras.
- **Límite**: qué pasa fuera del caso favorable.

**Ámbito**:
El trozo de la memoria al que se ancla una pregunta o un hilo (una anotación, solo a una selección): una página, un párrafo o una selección de texto. Al pedir preguntas en un hilo, también varias páginas seguidas («el capítulo 4»).
_Avoid_: referencia

**Pregunta propuesta**:
Pregunta que sugiere la herramienta cuando el docente se la pide sobre un ámbito. No entra en el guion hasta que el docente lo decide.

**Pregunta propia**:
Pregunta que crea el docente, a partir de un texto de la memoria o de un hilo; si viene de un hilo, guarda una copia de su conversación, que sigue aunque el hilo se borre.

**Estado de la pregunta**:
En el guion (el docente la llevará a la defensa), propuesta (la sugirió la herramienta y el docente aún no ha decidido) o descartada (una propuesta que el docente no quiere; la herramienta no la vuelve a proponer). La pregunta propia nace en el guion y, si el docente ya no la quiere, la borra.
_Avoid_: pendiente, elegida

**Repregunta**:
Lo que el docente prepara para seguir a la respuesta del estudiante y comprobar si la sostiene. La herramienta no las propone.
_Avoid_: follow-up, contrapregunta

**Anotación**:
Texto de la memoria que el docente selecciona al leer para fijarse en él, con un comentario suyo si quiere, sin que sea una pregunta. Siempre se ancla a una selección, nunca a un párrafo ni a una página. Solo la ve el docente, también en el guion de la defensa, sin apunte. Puede abrir un hilo sobre su cita (el comentario no llega al agente) y convertirla después en una pregunta propia, que se lleva ese hilo.
_Avoid_: nota, comentario, resaltado

**Hilo**:
Conversación del docente con el agente sobre un ámbito o, si no lo tiene, sobre la memoria entera. Puede no dar ninguna pregunta o dar varias; cada pregunta viene, como mucho, de un hilo.
_Avoid_: conversación, chat

**Agente**:
El LLM al que el docente le hace las preguntas en un hilo.

## En la defensa

**Modo defensa**:
La vista que acompaña al docente durante la defensa: la memoria, las preguntas del guion y las anotaciones en orden de lectura, sus hilos y sus apuntes.
_Avoid_: modo tribunal

**Guion**:
Las preguntas que el docente llevará a la defensa y sus anotaciones, en orden de lectura. El modo defensa lo muestra; el guion impreso es su versión en papel, para el docente que prefiere llevar así la defensa.
_Avoid_: ficha, batería de preguntas, cuestionario

**Apunte**:
Lo que el docente escribe durante la defensa sobre lo que responde el estudiante: uno por pregunta del guion y uno general para el resto de la defensa.
_Avoid_: anotación, nota (una anotación se escribe al leer; un apunte, en la defensa)
