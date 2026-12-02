<p align="center"><img src="docs/img/logo.svg" width="96" alt=""></p>

# PFG Audit

Una herramienta para preparar la defensa de un PFG: lees la memoria, anotas, y un agente te ayuda a preparar las preguntas para el tribunal. Funciona en una pestaña del navegador, y las memorias no salen de tu ordenador más que para hablar con el agente.

![La memoria de ejemplo abierta: una anotación con su comentario y las preguntas al margen](docs/img/memoria.png)

## Instalar en Windows

Pega esta línea en **PowerShell** y pulsa Intro:

```powershell
irm https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.ps1 | iex
```

Al acabar, PFG Audit se abre en tu navegador y queda un icono «PFG Audit» en el menú Inicio y en el Escritorio.

## Instalar en Mac

Pega esta línea en **Terminal** y pulsa Intro:

```bash
curl -fsSL https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.sh | bash
```

Al acabar, PFG Audit se abre en tu navegador y queda un icono «PFG Audit» en Aplicaciones y en el Dock.

**Actualizar o reinstalar:** pega la misma línea otra vez. Tus memorias y anotaciones no se tocan.

## Requisitos

PFG Audit habla con el agente a través de **Antigravity**, el programa de Google, con tu cuenta de Deusto. Tu cuenta tiene que tener licencia de Antigravity.

No hace falta instalarlo antes: la primera vez que abres PFG Audit, la Bienvenida lo instala, te lleva a iniciar sesión y comprueba tu licencia.

## Desinstalar

Cierra las pestañas de PFG Audit y borra:

| | Windows | Mac |
|---|---|---|
| El programa | la carpeta `%LOCALAPPDATA%\Programs\PFG Audit` | `PFG Audit` en la carpeta Aplicaciones de tu usuario (`~/Applications`) |
| Los iconos | `PFG Audit` del Escritorio y del menú Inicio (`%APPDATA%\Microsoft\Windows\Start Menu\Programs`) | arrastra «PFG Audit» fuera del Dock |
| Tus datos | la carpeta `%LOCALAPPDATA%\PFG Audit` | la carpeta `~/Library/Application Support/PFG Audit` |

⚠️ Borrar **tus datos** borra las memorias que hayas cargado, tus anotaciones, preguntas y guiones. No se pueden recuperar.

Antigravity es un programa de Google aparte: desinstalar PFG Audit no lo quita. Si no lo usas para nada más, puedes desinstalarlo siguiendo sus instrucciones.

## Contacto

Si algo no funciona, usa «Informar de un error» en la ayuda (el botón «?»), o escribe a Rubén Sánchez: [ruben.sanchez@deusto.es](mailto:ruben.sanchez@deusto.es).

## Licencia

[MIT](LICENSE).
