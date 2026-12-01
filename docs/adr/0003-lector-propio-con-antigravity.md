# Lector propio con Antigravity como único proveedor de modelo

La herramienta es una app web local propia, en TypeScript, con el PDF en el centro, las preguntas en el margen y el chat al lado. Todo lo que hace el modelo pasa por el CLI de Antigravity (`agy`) en modo no interactivo, y cada hilo continúa su propia conversación con `--conversation <id>`. Antigravity es la herramienta de IA que la universidad autoriza para las memorias, con cuentas institucionales y acuerdo de tratamiento de datos.

## Considered Options

- **Trabajar solo dentro de Antigravity** (skills en una carpeta y su chat): descartado, porque el chat de Antigravity no puede poner preguntas en el margen del PDF ni llevar al docente a la página citada, y eso es lo que pide el ADR 0002.
- **Llamar a la API de Gemini o al SDK de Antigravity**: descartado, porque necesitan una clave de API o un proyecto de Vertex que la universidad no proporciona. Si un día los proporciona, solo cambia la capa que invoca al modelo.

## Consequences

Cada docente necesita `agy` instalado y la sesión iniciada con su cuenta institucional; la herramienta lo instala y le lleva a iniciar sesión (ADR 0006). La cuota de Antigravity limita cuántas memorias puede preparar. `agy` no recibe PDF, así que el texto se extrae página a página antes de enviarlo.
