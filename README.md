# PFG Audit

Una herramienta para preparar la defensa de un PFG: lees la memoria, anotas, y un agente te ayuda a preparar las preguntas para el tribunal. Funciona en tu ordenador, en una pestaña del navegador, y las memorias no salen de él más que para hablar con el agente.

No hace falta ser administrador del equipo ni instalar nada más: copias una línea, la pegas y listo.

## Instalar en Windows

1. Abre **PowerShell**: pulsa la tecla Windows, escribe `PowerShell` y pulsa Intro.

   > 📷 **Captura pendiente:** el menú Inicio con «PowerShell» escrito en el buscador.

2. Copia esta línea (con el botón de copiar, a la derecha), pégala en PowerShell con Ctrl+V o con clic derecho y pulsa Intro:

   ```powershell
   irm https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.ps1 | iex
   ```

   > 📷 **Captura pendiente:** PowerShell con la línea pegada y el mensaje final «PFG Audit ya esta instalado…».

Al acabar, PFG Audit se abre en tu navegador y queda un icono «PFG Audit» en el menú Inicio y en el Escritorio.

## Instalar en Mac

1. Abre **Terminal**: pulsa ⌘ y la barra espaciadora, escribe `Terminal` y pulsa Intro.

   > 📷 **Captura pendiente:** Spotlight con «Terminal» escrito.

2. Copia esta línea (con el botón de copiar, a la derecha), pégala en Terminal con ⌘V y pulsa Intro:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.sh | bash
   ```

   > 📷 **Captura pendiente:** Terminal con la línea pegada y el mensaje final «PFG Audit está instalado…».

Al acabar, PFG Audit se abre en tu navegador y queda un icono «PFG Audit» en Aplicaciones y en el Dock.

## Y después

La primera vez se abre la **Bienvenida**. Mientras te cuenta qué es la herramienta, instala sola Antigravity, el programa de Google con el que la herramienta habla con el agente. Luego te lleva a iniciar sesión con tu cuenta de Deusto y comprueba que tu cuenta tiene licencia. Si prefieres, puedes dejar Antigravity para más tarde: un aviso en la barra de arriba te lo recordará y te dejará retomarlo.

Desde la Bienvenida puedes hacer el **Recorrido**: una visita guiada sobre una memoria de ejemplo, un PFG inventado, que te enseña cómo se trabaja con la herramienta. No necesita Antigravity, así que puedes hacerlo mientras se instala. Lo puedes repetir cuando quieras desde la ayuda.

Para volver a abrir la herramienta, pulsa el icono «PFG Audit». Se cierra sola unos minutos después de cerrar la última pestaña, salvo que el agente esté respondiendo.

**Actualizar o reinstalar:** pega la misma línea otra vez. Tus memorias y anotaciones no se tocan.

## Desinstalar

Cierra las pestañas de PFG Audit y borra:

| | Windows | Mac |
|---|---|---|
| El programa | la carpeta `%LOCALAPPDATA%\Programs\PFG Audit` | `PFG Audit` en la carpeta Aplicaciones de tu usuario (`~/Applications`) |
| Los iconos | `PFG Audit` del Escritorio y del menú Inicio (`%APPDATA%\Microsoft\Windows\Start Menu\Programs`) | arrastra «PFG Audit» fuera del Dock |
| Tus datos | la carpeta `%LOCALAPPDATA%\PFG Audit` | la carpeta `~/Library/Application Support/PFG Audit` |

En Windows, puedes pegar una de esas rutas en la barra de direcciones del Explorador de archivos para llegar a ella. En Mac, en el Finder, usa **Ir › Ir a la carpeta…** (⇧⌘G).

⚠️ Borrar **tus datos** borra las memorias que hayas cargado, tus anotaciones, preguntas y guiones. No se pueden recuperar.

Antigravity es un programa de Google aparte: desinstalar PFG Audit no lo quita. Si no lo usas para nada más, puedes desinstalarlo siguiendo sus instrucciones.

## Contacto

Si algo no funciona, escribe a Rubén Sánchez: [ruben.sanchez@deusto.es](mailto:ruben.sanchez@deusto.es).

## Licencia

[MIT](LICENSE).
