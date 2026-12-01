# Se instala con una línea y trae Antigravity

La herramienta se distribuye como un ejecutable por sistema (Windows x64 y Mac), que se instala en la carpeta del usuario pegando una sola línea en PowerShell o en Terminal. Es la misma vía que usa Antigravity para `agy`. La mayoría de los docentes tiene un Windows gestionado por el servicio de informática, sin permisos de administrador, y no hay certificado para firmar en Windows ni cuenta de desarrollador de Apple. Lo que se descarga así no lleva la marca de «descargado de internet», de modo que ni SmartScreen ni Gatekeeper lo bloquean. Después, la propia herramienta instala `agy` con su instalador oficial y lleva al docente a iniciar sesión, sin terminal.

## Considered Options

- **Un instalador firmado** (`.msi` o `.pkg`): descartado mientras no haya certificado ni cuenta de desarrollador. Es la mejora natural si un día los hay.
- **Un `.exe` o un `.app` sin firmar para descargar**: descartado. En Windows hay que pulsar «Ejecutar de todas formas», un botón que los equipos gestionados suelen desactivar. En Mac hay que pasar por Ajustes › Privacidad, cosa más difícil para un docente que pegar una línea.
- **Una ventana propia con Electron**: descartado. Añade unos 150 MB y complica la firma y las actualizaciones, y la interfaz ya es web: se abre en una pestaña del navegador.
- **Un servidor central de la universidad**: descartado. Cada docente usa Antigravity con su propia cuenta, y las memorias se quedan en su equipo (ADR 0003).

## Consequences

- El repositorio es público, con licencia MIT, porque la línea no puede descargar de un repositorio privado sin un token. Quedan a la vista los prompts y los issues, así que los informes de problemas que llegan como issues no llevan el texto ni el nombre de ninguna memoria.
- Cada docente tiene la última versión de `agy`, porque el instalador oficial no permite elegir otra. Cuando el changelog de `agy` anuncia cambios en el modo no interactivo, en los errores o en la sesión, el test de contrato se pasa a mano.
- Las versiones salen al crear una etiqueta, con su sección del changelog, y la herramienta avisa al docente para que actualice con un botón.
